// Sobe uma cópia do app num ambiente descartável: banco com dados do próprio
// projeto, dois clientes falsos e, com o app ligado, nenhum acesso à internet.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const AQUI = path.join(import.meta.dirname, 'ambiente');
const ID = 'revisor-seguranca';
const REDE = `${ID}-sem-internet`;
const BANCO = `supabase_db_${ID}`;
const PORTAO = `supabase_kong_${ID}`;
const API = 'http://127.0.0.1:56321';
export const APP = 'http://127.0.0.1:56400';

const docker = (args, opcoes = {}) =>
  execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...opcoes });
const tentar = (args) => spawnSync('docker', args, { encoding: 'utf8' });
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function supabase(...args) {
  const r = spawnSync(`npx --yes supabase@3.8.0 ${args.join(' ')} --workdir "${AQUI}"`, {
    shell: true,
    encoding: 'utf8'
  });
  if (r.status !== 0) throw new Error(`Supabase não ligou:\n${r.stderr || r.stdout}`);
  return r.stdout;
}

function ligarBase() {
  if (!docker(['ps', '-q', '-f', `name=^${BANCO}$`]).trim()) {
    console.log('Ligando o banco de testes...');
    supabase('start');
  }
  if (tentar(['network', 'inspect', REDE]).status !== 0) {
    docker(['network', 'create', '--internal', REDE]);
  }
  for (const c of [BANCO, PORTAO]) tentar(['network', 'connect', REDE, c]);
  // Guarda o que já existe no banco recém-ligado, para apagar depois só o que o projeto criou.
  docker(['exec', '-i', BANCO, 'psql', '-U', 'postgres', '-qAt'], { input: `
    create schema if not exists revisor_base;
    create table if not exists revisor_base.esquemas as select nspname from pg_namespace;
    create table if not exists revisor_base.papeis as select rolname from pg_roles;
    create table if not exists revisor_base.extensoes as select extname from pg_extension;` });
  return JSON.parse(supabase('status', '-o', 'json').match(/\{[\s\S]*\}/)[0]).PUBLISHABLE_KEY;
}

const trocar = (texto, valores) =>
  String(texto).replace(/\{\{([\w.]+)\}\}/g, (tudo, nome) => {
    if (!(nome in valores)) throw new Error(`Variável de ambiente desconhecida: ${tudo}`);
    return valores[nome];
  });

function lerMigracoes(pasta) {
  const dir = path.join(pasta, 'supabase', 'migrations');
  const migracoes = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => path.join(dir, f))
    : [];
  const semente = path.join(pasta, 'supabase', 'seed.sql');
  if (fs.existsSync(semente)) migracoes.push(semente);
  return migracoes.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
}

export function desligar({ tudo = false } = {}) {
  tentar(['rm', '-f', `${ID}-app`, `${ID}-porteiro`]);
  if (tudo) {
    for (const c of [BANCO, PORTAO]) tentar(['network', 'disconnect', '-f', REDE, c]);
    supabase('stop', '--no-backup');
    tentar(['network', 'rm', REDE]);
  }
}

// Ações internas do Next.js (Server Actions): o build registra, para cada uma, o
// arquivo e o nome da função. Assim a prova pode chamar "arquivo#função".
function lerAcoes() {
  const r = tentar(['run', '--rm', '--network', 'none', '--entrypoint', 'cat', `${ID}-app`,
    '/app/.next/server/server-reference-manifest.json']);
  if (r.status !== 0) return {};
  const lista = JSON.parse(r.stdout);
  const mapa = {};
  for (const grupo of [lista.node, lista.edge]) {
    for (const [id, info] of Object.entries(grupo || {})) {
      if (info.filename && info.exportedName) mapa[`${info.filename.replace(/^\.\//, '')}#${info.exportedName}`] = id;
    }
  }
  return mapa;
}

export async function subir(pasta, { porta, variaveis = {}, sqlDepois }) {
  const chave = ligarBase();
  desligar();
  let acoes = {};
  const migracoes = lerMigracoes(pasta);
  const valores = {
    'banco.host': BANCO,
    'banco.porta': '5432',
    'banco.usuario': 'postgres',
    'banco.senha': 'postgres',
    'banco.nome': 'postgres',
    'supabase.url': API,
    'supabase.interna': `http://${PORTAO}:8000`,
    'supabase.chave': chave,
    'app.url': APP
  };
  // Primeiro os valores sorteados; depois os que podem citá-los como {{env.NOME}}.
  const env = {};
  for (const [nome, valor] of Object.entries(variaveis)) {
    if (!/^[A-Za-z_]\w*$/.test(nome)) throw new Error(`Nome de variável inválido: ${nome}`);
    // Fixo para cada cópia: assim o Docker reaproveita o build entre um teste e outro.
    if (valor === '{{sorteado}}') env[nome] = crypto.createHash('sha256').update(`${pasta}|${nome}`).digest('hex').slice(0, 48);
  }
  const comEnv = () => ({ ...valores, ...Object.fromEntries(Object.entries(env).map(([k, v]) => [`env.${k}`, v])) });
  for (const [nome, valor] of Object.entries(variaveis)) {
    if (!(nome in env)) env[nome] = trocar(valor, comEnv());
  }
  const depoisDasMigracoes = [].concat(sqlDepois || []).map((s) => trocar(s, comEnv())).join('\n');

  if (porta) {
    const contexto = fs.mkdtempSync(path.join(path.dirname(pasta), 'imagem-'));
    try {
      fs.cpSync(pasta, path.join(contexto, 'app'), { recursive: true });
      const interno = { REVISOR_PORTA: String(porta), REVISOR_API: PORTAO, REVISOR_BANCO: BANCO, REVISOR_PORTEIRO: `${ID}-porteiro` };
      const linhas = Object.entries({ ...env, ...interno }).map(([k, v]) => `export ${k}='${v.replaceAll("'", `'\\''`)}'`);
      fs.writeFileSync(path.join(contexto, 'variaveis.sh'), `${linhas.join('\n')}\n`);
      fs.copyFileSync(path.join(AQUI, 'encaminhar.mjs'), path.join(contexto, 'encaminhar.mjs'));
      const r = tentar(['build', '-q', '-f', path.join(AQUI, 'Dockerfile'), '-t', `${ID}-app`, contexto]);
      if (r.status !== 0) throw new Error(`O app não montou:\n${r.stderr.slice(-3000)}`);
    } finally {
      fs.rmSync(contexto, { recursive: true, force: true });
    }
    acoes = lerAcoes();
  }

  const sql = (texto, usuario = 'postgres') =>
    docker(['exec', '-i', BANCO, 'psql', '-U', usuario, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'], { input: texto });

  function limparBanco() {
    // Remove o que as migrações criaram em auth.users antes de recomeçar.
    sql(`
      do $$ declare t record; begin
        for t in select tgname from pg_trigger
          where tgrelid = 'auth.users'::regclass and not tgisinternal
        loop execute format('drop trigger %I on auth.users', t.tgname); end loop;
      end $$;
      do $$ declare s text; r text; begin
        for s in select extname from pg_extension where extname not in (select extname from revisor_base.extensoes)
        loop execute format('drop extension %I cascade', s); end loop;
        for s in select nspname from pg_namespace
          where nspname not in (select nspname from revisor_base.esquemas)
            and nspname not in ('revisor_base', 'public') and nspname not like 'pg\\_%'
        loop execute format('drop schema %I cascade', s); end loop;
      end $$;
      drop schema if exists public cascade;
      -- Contas só saem depois das tabelas que apontam para elas.
      delete from auth.users;
      do $$ declare r text; begin
        for r in select rolname from pg_roles where rolname not in (select rolname from revisor_base.papeis)
        loop execute format('drop owned by %I cascade', r); execute format('drop role %I', r); end loop;
      end $$;
      create schema public;
      grant usage on schema public to anon, authenticated, service_role;
      -- Projetos Supabase antigos liberam toda tabela nova por padrão. O teste usa
      -- esse caso, o pior, para não esconder uma tabela que está aberta no ar.
      alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
      alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated, service_role;
      alter schema public owner to postgres;`, 'supabase_admin');
    sql(`${migracoes}\n${depoisDasMigracoes}\nnotify pgrst, 'reload schema';`);
  }

  async function cadastrar(nome) {
    const email = `${nome.toLowerCase()}@teste.invalid`;
    const senha = crypto.randomUUID();
    const r = await fetch(`${API}/auth/v1/signup`, {
      method: 'POST',
      headers: { apikey: chave, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: senha, data: { nome } })
    });
    const d = await r.json();
    if (!d.access_token) throw new Error(`Não consegui criar o ${nome}: ${JSON.stringify(d)}`);
    return {
      [`${nome}.id`]: d.user.id, [`${nome}.token`]: d.access_token, [`${nome}.email`]: email,
      [`${nome}.sessao`]: JSON.stringify(d)
    };
  }

  // Cada prova começa com banco, contadores e usuários novos.
  async function recomecar() {
    tentar(['rm', '-f', `${ID}-app`]);
    limparBanco();
    if (porta) {
      docker([
        'run', '-d', '--name', `${ID}-app`, '--network', REDE, '--cap-drop', 'ALL',
        '--security-opt', 'no-new-privileges', '--memory', '1g', '--pids-limit', '200', `${ID}-app`
      ]);
      if (!docker(['ps', '-q', '-f', `name=^${ID}-porteiro$`]).trim()) {
        docker(['create', '--name', `${ID}-porteiro`, '-p', '127.0.0.1:56400:8080', '--cap-drop', 'ALL',
          '-e', `DESTINO=${ID}-app`, '-e', 'PORTA=8081', '-e', 'CENTRAL=host.docker.internal', 'node:24-alpine', 'node', '/porteiro.mjs']);
        docker(['cp', path.join(AQUI, 'porteiro.mjs'), `${ID}-porteiro:/porteiro.mjs`]);
        docker(['network', 'connect', REDE, `${ID}-porteiro`]);
        docker(['start', `${ID}-porteiro`]);
      }
      let pronto = false;
      for (let i = 0; i < 100 && !pronto; i++) {
        pronto = await fetch(APP).then((r) => r.status !== 599, () => false);
        if (!pronto) await esperar(200);
      }
      if (!pronto) throw new Error(`O app não respondeu:\n${tentar(['logs', '--tail', '30', `${ID}-app`]).stderr}`);
    } else {
      await esperar(400);
    }
    return {
      app: APP,
      banco: API,
      chave,
      acoes,
      variaveis: { ...(await cadastrar('clienteA')), ...(await cadastrar('clienteB')),
        ...Object.fromEntries(Object.entries(env).map(([k, v]) => [`env.${k}`, v])) }
    };
  }

  return { recomecar };
}
