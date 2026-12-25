// Uso: node revisor.mjs <comando> <pasta do projeto>
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { desligar, subir } from './ambiente.mjs';
import { PASTA_TRABALHO } from './dados.mjs';
import { executar, olharArquivos } from './provas.mjs';
import { verificarBibliotecas } from './bibliotecas.mjs';
import { ITENS_EXTRAS, verificarExtras } from './extras.mjs';
import { instalarIsca, removerIsca } from './isca.mjs';
import { criarPaginas, removerPaginas } from './paginas.mjs';
import { prevenir } from './prevenir.mjs';
import { relatorio } from './relatorio.mjs';
import { ESTADOS_DA_IA, ITENS } from './roteiro.mjs';

const AJUDA = `Uso: node revisor.mjs <comando> <pasta do projeto>

  preparar    copia o projeto para uma área de trabalho
  provar      testa as falhas do achados.json na cópia original
  confirmar   repete os testes na cópia corrigida
  prevenir    coloca as regras de segurança para a IA na cópia corrigida
  isca        coloca a isca na cópia corrigida (--central <endereço>; --remover tira)
  paginas     cria páginas falsas na cópia corrigida, para apps Next.js (--central <endereço>; --remover tira)
  vigiar      instala no Git do projeto a verificação de segredos antes do commit (--sim instala, --remover tira)
  decidir     registra a resposta do dono: decidir <pasta> <achado> <número da opção>
  relatorio   refaz o relatório com os resultados já salvos
  recomecar   apaga a área de trabalho deste projeto
  aplicar     mostra o que vai mudar no projeto (com --sim, aplica)
  concluir    mantém a correção aplicada e prepara as cópias para um novo ciclo
  desfazer    devolve o projeto como estava antes de aplicar
  desligar    desliga o ambiente de testes`;

const FORA = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.temp', '.branches']);
const segredo = (nome) => /^\.env(\.|$)/.test(nome) && !/\.(example|exemplo|sample)$/.test(nome);
const ler = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const marca = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const gravar = (f, d) => fs.writeFileSync(f, `${JSON.stringify(d, null, 2)}\n`);

// Num repositório Git, só vai o que o Git enxerga: o que o .gitignore esconde
// (como .env.local e pastas privadas) fica fora da cópia.
function arquivosDoGit(de) {
  if (!fs.existsSync(path.join(de, '.git'))) return null;
  const r = spawnSync('git', ['-C', de, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { encoding: 'utf8', maxBuffer: 200e6 });
  return r.status === 0 ? r.stdout.split('\0').filter(Boolean) : null;
}

function copiar(de, para) {
  const lista = arquivosDoGit(de);
  if (lista) {
    let copiados = 0;
    for (const rel of lista) {
      const origem = path.join(de, rel);
      const partes = rel.split('/');
      if (partes.some((p) => FORA.has(p)) || segredo(partes.at(-1))) continue;
      if (!fs.existsSync(origem) || fs.lstatSync(origem).isSymbolicLink()) continue;
      fs.mkdirSync(path.dirname(path.join(para, rel)), { recursive: true });
      fs.copyFileSync(origem, path.join(para, rel));
      copiados++;
    }
    console.log(`Copiados ${copiados} arquivos que o Git enxerga; o que o .gitignore esconde ficou de fora.`);
    return;
  }
  fs.cpSync(de, para, {
    recursive: true,
    filter: (o) =>
      o === de ||
      !(FORA.has(path.basename(o)) || segredo(path.basename(o)) || fs.lstatSync(o).isSymbolicLink())
  });
}

function impressoes(pasta) {
  const mapa = {};
  for (const e of fs.readdirSync(pasta, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const p = path.join(e.parentPath, e.name);
    mapa[path.relative(pasta, p).replaceAll('\\', '/')] = crypto
      .createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  }
  return mapa;
}

function mudancas(area) {
  const a = impressoes(area.antes);
  const d = impressoes(area.depois);
  return [...new Set([...Object.keys(a), ...Object.keys(d)])]
    .filter((f) => a[f] !== d[f])
    .sort()
    .map((arquivo) => ({ arquivo, tipo: !a[arquivo] ? 'novo' : !d[arquivo] ? 'removido' : 'alterado', de: a[arquivo] }));
}

// Migração já aplicada não roda de novo: editar a antiga deixaria o banco
// publicado aberto e o relatório dizendo que está corrigido.
function exigirMigracaoNova(lista) {
  const antigas = lista.filter((m) => m.tipo !== 'novo' && /^supabase\/migrations\//.test(m.arquivo));
  if (antigas.length) {
    throw new Error(`Não altere uma migração que já existe (${antigas.map((m) => m.arquivo).join(', ')}). Crie um arquivo novo em supabase/migrations.`);
  }
}

function abrirArea(projeto) {
  const curta = crypto.createHash('sha256').update(projeto).digest('hex').slice(0, 8);
  const raiz = path.join(PASTA_TRABALHO, `${path.basename(projeto)}-${curta}`);
  const em = (n) => path.join(raiz, n);
  return {
    raiz, antes: em('antes'), depois: em('depois'), backup: em('copia-de-seguranca'),
    achados: em('achados.json'), resultado: em('resultado.json'), relatorio: em('relatorio.html'),
    decisoes: em('decisoes.json')
  };
}

function lerAchados(area) {
  if (!fs.existsSync(area.achados)) throw new Error(`Falta o arquivo ${area.achados} (o formato está em references/instrucoes.md da skill).`);
  const d = ler(area.achados);
  const ids = new Set();
  for (const a of d.achados || []) {
    for (const campo of ['id', 'titulo', 'impacto', 'correcao', 'gravidade']) {
      if (!a[campo]) throw new Error(`O achado ${a.id || '?'} está sem "${campo}".`);
    }
    if (ids.has(a.id)) throw new Error(`Há dois achados com o id ${a.id}.`);
    ids.add(a.id);
    if (a.decisao && (typeof a.decisao.pergunta !== 'string' || !Array.isArray(a.decisao.opcoes) || a.decisao.opcoes.length < 2)) {
      throw new Error(`O achado ${a.id} tem "decisao" sem "pergunta" ou com menos de duas "opcoes".`);
    }
    if (Boolean(a.prova) === Boolean(a.arquivos)) {
      throw new Error(`O achado ${a.id} precisa de "prova" ou de "arquivos", e só um deles.`);
    }
  }
  if (!ids.size) throw new Error('O achados.json não tem achados.');
  if (!d.usoNormal?.length) throw new Error('Faltam testes em "usoNormal": sem eles não dá para saber se a correção quebrou o app.');
  const validos = new Set([...ITENS, ...ITENS_EXTRAS].map(([id]) => id));
  for (const r of d.roteiro || []) {
    if (!validos.has(String(r.item))) throw new Error(`O roteiro cita o item ${r.item}, que não existe.`);
    if (r.estado && !ESTADOS_DA_IA.includes(r.estado)) {
      throw new Error(`Item ${r.item}: "${r.estado}" não é aceito. Use ${ESTADOS_DA_IA.join(', ')}; "comprovado" só vem de um achado testado.`);
    }
    for (const id of r.achados || []) if (!ids.has(id)) throw new Error(`Item ${r.item} cita o achado ${id}, que não existe.`);
  }
  return d;
}

// Respostas do dono às decisões de regra do negócio. A IA nunca escreve aqui sozinha.
const lerDecisoes = (area) => (fs.existsSync(area.decisoes) ? ler(area.decisoes) : {});
function semResposta(dados, area) {
  const respostas = lerDecisoes(area);
  return dados.achados.filter((a) => a.decisao && !respostas[a.id]);
}

async function testar(area, fase, dados, filtro = {}, projeto = null) {
  const pasta = area[fase];
  const ambiente = await subir(pasta, dados.ambiente?.[fase] || dados.ambiente || {});
  const r = { achados: {}, uso: {}, impressao: impressoes(pasta) };
  const frase = {
    antes: { sim: 'falha comprovada', nao: 'não apareceu', inconclusivo: 'inconclusivo' },
    depois: { sim: 'AINDA ABERTA', nao: 'não acontece mais', inconclusivo: 'inconclusivo' }
  }[fase];
  try {
    for (const u of dados.usoNormal) {
      if (filtro.uso && !filtro.uso(u.nome)) continue;
      r.uso[u.nome] = await executar({ passos: u.passos, regras: u.esperado }, ambiente);
      const res = r.uso[u.nome];
      console.log(`uso  ${res.resultado === 'sim' ? 'funciona' : 'NÃO FUNCIONA'}: ${u.nome}${res.motivo ? ` (${res.motivo})` : ''}`);
    }
    for (const a of dados.achados) {
      if (filtro.achado && !filtro.achado(a.id)) continue;
      let res = a.arquivos
        ? olharArquivos(a.arquivos, pasta)
        : await executar({ passos: a.prova.passos, regras: a.prova.falhaQuando }, ambiente);
      // Uma proteção só conta se o mesmo pedido, feito por quem pode, funcionar.
      if (a.defesa && fase === 'antes' && res.resultado === 'nao') {
        const contra = a.contraprova
          ? await executar({ passos: a.contraprova, regras: a.prova.falhaQuando }, ambiente)
          : null;
        if (!a.contraprova && typeof a.semContraprova === 'string' && a.semContraprova.length >= 10) {
          res = { ...res, motivo: `Sem contraprova: ${a.semContraprova}` };
        } else if (contra?.resultado !== 'sim') {
          res = { ...res, resultado: 'inconclusivo', motivo: contra
            ? 'A contraprova não funcionou: este teste não detectaria a falha.'
            : 'Falta a contraprova: sem ela não dá para saber se o teste detectaria a falha.' };
        }
      }
      r.achados[a.id] = res;
      const texto = a.arquivos && fase === 'antes'
        ? { sim: 'visível no código', nao: 'não está no código' }[res.resultado]
        : a.defesa
          ? (fase === 'antes'
            ? { sim: 'FALHA comprovada', nao: 'protegido', inconclusivo: 'inconclusivo' }
            : { sim: 'PROTEÇÃO QUEBRADA pela correção', nao: 'continua protegido', inconclusivo: 'inconclusivo' })[res.resultado]
          : frase[res.resultado];
      console.log(`${String(a.id).padEnd(4)} ${texto}: ${a.titulo}${res.motivo ? ` (${res.motivo})` : ''}`);
    }
  } finally {
    desligar();
  }
  r.bibliotecas = verificarBibliotecas(pasta);
  r.extras = verificarExtras(pasta, projeto ?? pasta);
  const vistos = r.extras.itens.filter((e) => e.estado === 'visível no código');
  console.log(`itens 29 a 40: ${vistos.length ? vistos.map((e) => e.id).join(', ') + ' com sinal no código' : 'nenhum sinal no código'}; ${r.extras.itens.filter((e) => e.tipo === 'perguntar').length} perguntas para o dono`);
  const b = r.bibliotecas;
  console.log(b.erro ? `bibliotecas: ${b.erro}` : b.semBibliotecas ? 'bibliotecas: nenhuma para consultar'
    : `bibliotecas: ${b.total} consultada(s), ${b.falhas.length} com falha conhecida${b.gerado ? ' (lockfile gerado só para a consulta)' : ''}`);
  return r;
}

const comandos = {
  preparar(projeto, area) {
    if (fs.existsSync(area.raiz)) throw new Error(`Este projeto já está em revisão em ${area.raiz}. Para começar do zero: recomecar`);
    fs.mkdirSync(area.raiz, { recursive: true });
    copiar(projeto, area.antes);
    copiar(area.antes, area.depois);
    console.log(`Cópias prontas.\n  original:  ${area.antes}\n  a corrigir: ${area.depois}\n  escreva os achados em: ${area.achados}`);
  },

  prevenir(projeto, area) {
    if (!fs.existsSync(area.depois)) throw new Error('Rode "preparar" antes.');
    const feitos = prevenir(area.depois);
    if (!feitos.length) return console.log('As regras já estão na cópia corrigida.');
    for (const [tipo, arquivo] of feitos) console.log(`  ${tipo.padEnd(9)} ${arquivo}`);
    console.log('Regras colocadas na cópia corrigida. Depois: confirmar e aplicar.');
  },

  isca(projeto, area, opcoes) {
    if (!fs.existsSync(area.depois)) throw new Error('Rode "preparar" antes.');
    if (opcoes.includes('--remover')) {
      const { migracao } = removerIsca(projeto, area.depois);
      return console.log(`Remoção colocada na cópia corrigida: ${migracao}\nA credencial falsa continua vigiada. Depois: confirmar e aplicar.`);
    }
    const i = opcoes.indexOf('--central');
    const central = i >= 0 ? opcoes[i + 1] : 'http://host.docker.internal:56500';
    if (!/^https?:\/\/[^\s'"]+$/.test(central || '')) throw new Error('Endereço da central inválido.');
    const r = instalarIsca(projeto, area.depois, central);
    console.log(`Isca colocada na cópia corrigida: ${r.migracao}\nAvisos vão para: ${r.central}${central.includes('host.docker.internal') ? ' (só serve no laboratório)' : ''}\nDepois: confirmar e aplicar.`);
  },

  paginas(projeto, area, opcoes) {
    if (!fs.existsSync(area.depois)) throw new Error('Rode "preparar" antes.');
    if (opcoes.includes('--remover')) {
      const apagadas = removerPaginas(projeto, area.depois);
      return console.log(`Removidas da cópia corrigida: ${apagadas.length} arquivo(s). Depois: confirmar e aplicar; tire REVISOR_CENTRAL_URL da hospedagem.`);
    }
    const i = opcoes.indexOf('--central');
    const central = i >= 0 ? opcoes[i + 1] : 'http://127.0.0.1:56500';
    if (!/^https?:\/\/[^\s'"]+$/.test(central || '')) throw new Error('Endereço da central inválido.');
    const r = criarPaginas(projeto, area.depois, central);
    console.log(`Páginas falsas em ${r.pasta}: ${r.criadas.map((c) => '/' + c).join(', ')}`);
    if (r.puladas.length) console.log(`Puladas porque o app já usa: ${r.puladas.map((c) => '/' + c).join(', ')}`);
    console.log(`Coloque no ambiente do servidor (é um segredo, não vai para o Git):\n  ${r.variavel}\nDepois: confirmar e aplicar.`);
  },

  vigiar(projeto, area, [opcao]) {
    const g = (...a) => spawnSync('git', ['-C', projeto, ...a], { encoding: 'utf8' });
    const dir = g('rev-parse', '--git-dir');
    if (dir.status !== 0) throw new Error('A pasta não é um repositório Git.');
    if (g('config', 'core.hooksPath').stdout.trim()) {
      throw new Error('O projeto usa uma pasta própria de hooks (core.hooksPath, por exemplo do Husky). Acrescente lá: node <caminho>/vigia-segredos.mjs. Nada foi alterado.');
    }
    const hooks = path.resolve(projeto, dir.stdout.trim(), 'hooks');
    const gancho = path.join(hooks, 'pre-commit');
    const script = path.join(hooks, 'vigia-segredos.mjs');
    const nosso = fs.existsSync(gancho) && fs.readFileSync(gancho, 'utf8').includes('revisor-seguranca');
    if (opcao === '--remover') {
      if (!nosso) throw new Error('A verificação não está instalada neste projeto.');
      fs.rmSync(gancho);
      fs.rmSync(script, { force: true });
      return console.log('Verificação de segredos removida.');
    }
    if (fs.existsSync(gancho) && !nosso) {
      throw new Error(`Já existe um hook pre-commit em ${gancho}. Para não apagá-lo, acrescente nele: node "$(dirname "$0")/vigia-segredos.mjs". Nada foi alterado.`);
    }
    console.log(`Vai criar (só neste computador, fora do código do projeto):\n  ${gancho}\n  ${script}`);
    if (opcao !== '--sim') return console.log('Nada foi alterado ainda. Para instalar, repita com --sim');
    fs.mkdirSync(hooks, { recursive: true });
    fs.copyFileSync(path.join(import.meta.dirname, 'modelos', 'vigia-segredos.mjs'), script);
    fs.writeFileSync(gancho, `#!/bin/sh
# revisor-seguranca: bloqueia commit com segredo
if command -v node >/dev/null 2>&1; then
  exec node "$(dirname "$0")/vigia-segredos.mjs"
fi
echo "Aviso: Node não encontrado; a verificação de segredos não rodou." >&2
exit 0
`, { mode: 0o755 });
    console.log('Instalado. Para tirar: vigiar <pasta> --remover');
  },

  decidir(projeto, area, [id, escolha]) {
    const dados = lerAchados(area);
    const a = dados.achados.find((x) => x.id === id);
    if (!a?.decisao) throw new Error(`O achado ${id} não tem decisão para tomar.`);
    const n = Number(escolha);
    const opcao = Number.isInteger(n) && n >= 1 && n <= a.decisao.opcoes.length ? a.decisao.opcoes[n - 1] : null;
    if (!opcao) {
      throw new Error(`Escolha um número de 1 a ${a.decisao.opcoes.length}:\n${a.decisao.opcoes.map((o, i) => `  ${i + 1}. ${o}`).join('\n')}`);
    }
    const respostas = lerDecisoes(area);
    respostas[id] = { pergunta: a.decisao.pergunta, resposta: opcao, quando: new Date().toISOString() };
    gravar(area.decisoes, respostas);
    console.log(`Registrado para ${id}: ${opcao}`);
  },

  relatorio(projeto, area) {
    if (!fs.existsSync(area.resultado)) throw new Error('Ainda não há resultados. Rode "provar".');
    const { antes, depois, mudancas: lista } = ler(area.resultado);
    // As verificações dos itens 29 a 40 só leem arquivos: refazê-las é barato e mantém o relatório atual.
    (depois || antes).extras = verificarExtras(depois ? area.depois : area.antes, projeto);
    const diff = depois ? spawnSync('git', ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', 'antes', 'depois'],
      { cwd: area.raiz, encoding: 'utf8', maxBuffer: 50e6 }).stdout : '';
    fs.writeFileSync(area.relatorio, relatorio({ projeto, dados: lerAchados(area), antes, depois, mudancas: lista, diff, decisoes: lerDecisoes(area) }));
    console.log(`Relatório: ${area.relatorio}`);
  },

  recomecar(projeto, area) {
    if (fs.existsSync(area.backup)) throw new Error('Há uma correção aplicada, e apagar a área impediria desfazer. Nada foi apagado.');
    fs.rmSync(area.raiz, { recursive: true, force: true });
    console.log('Área de trabalho apagada. O projeto não foi tocado.');
  },

  async provar(projeto, area) {
    const dados = lerAchados(area);
    const provas = marca(area.achados);
    const antes = await testar(area, 'antes', dados, {}, projeto);
    gravar(area.resultado, { projeto, provas, antes });
    fs.writeFileSync(area.relatorio, relatorio({ projeto, dados, antes, decisoes: lerDecisoes(area) }));
    console.log(`Relatório: ${area.relatorio}`);
  },

  async confirmar(projeto, area) {
    const dados = lerAchados(area);
    if (!fs.existsSync(area.resultado)) throw new Error('Rode "provar" antes.');
    const faltam = semResposta(dados, area);
    if (faltam.length) {
      console.log(`Decisões ainda sem resposta (deixe o comportamento delas como está): ${faltam.map((a) => a.id).join(', ')}`);
    }
    const lista = mudancas(area);
    exigirMigracaoNova(lista);
    const { antes, provas } = ler(area.resultado);
    if (provas !== marca(area.achados)) {
      throw new Error('O achados.json mudou depois do "provar". Rode "provar" de novo: toda prova precisa funcionar antes na cópia original.');
    }
    // Só vale repetir o que funcionou de verdade na cópia original.
    const depois = await testar(area, 'depois', dados, {
      uso: (n) => antes.uso[n]?.resultado === 'sim',
      // Repete as falhas comprovadas e também as proteções: uma correção não pode abrir outra porta.
      achado: (id) => antes.achados[id]?.resultado === 'sim'
        || (dados.achados.find((a) => a.id === id)?.defesa && antes.achados[id]?.resultado === 'nao')
    }, projeto);
    depois.quando = new Date().toISOString();
    gravar(area.resultado, { projeto, provas, antes, depois, mudancas: lista });
    const diff = spawnSync('git', ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', 'antes', 'depois'],
      { cwd: area.raiz, encoding: 'utf8', maxBuffer: 50e6 }).stdout;
    fs.writeFileSync(area.relatorio, relatorio({ projeto, dados, antes, depois, mudancas: lista, diff, decisoes: lerDecisoes(area) }));
    console.log(`Relatório: ${area.relatorio}`);
  },

  aplicar(projeto, area, sim) {
    const { depois } = fs.existsSync(area.resultado) ? ler(area.resultado) : {};
    if (!depois) throw new Error('Rode "confirmar" antes de aplicar.');
    if (JSON.stringify(impressoes(area.depois)) !== JSON.stringify(depois.impressao)) {
      throw new Error('A cópia corrigida mudou depois do teste. Rode "confirmar" de novo.');
    }
    const respostas = lerDecisoes(area);
    const dados = lerAchados(area);
    // Decisão sem resposta só bloqueia se a correção mudou justamente aquele comportamento.
    const mexidas = semResposta(dados, area).filter((a) => depois.achados[a.id]?.resultado === 'nao');
    if (mexidas.length) {
      throw new Error(`A correção mudou ${mexidas.map((a) => a.id).join(', ')} sem a decisão do dono. Pergunte, registre com "decidir" e confirme de novo. Nada foi aplicado.`);
    }
    const pendentes = semResposta(dados, area);
    if (pendentes.length) console.log(`Atenção: ficam para o dono decidir depois: ${pendentes.map((a) => a.id).join(', ')}.`);
    const tardias = dados.achados.filter((a) => a.decisao && respostas[a.id] && respostas[a.id].quando > (depois.quando ?? ''));
    if (tardias.length) {
      throw new Error(`A decisão sobre ${tardias.map((a) => a.id).join(', ')} veio depois do teste. Ajuste a correção se preciso e rode "confirmar" de novo. Nada foi aplicado.`);
    }
    const dadosAtuais = lerAchados(area);
    const quebradas = dadosAtuais.achados.filter((a) => a.defesa && depois.achados[a.id]?.resultado === 'sim').map((a) => a.id);
    if (quebradas.length) throw new Error(`A correção quebrou proteções que funcionavam: ${quebradas.join(', ')}. Nada foi aplicado.`);
    const quebrado = Object.entries(depois.uso).filter(([, r]) => r.resultado !== 'sim').map(([n]) => n);
    if (quebrado.length) throw new Error(`A correção quebrou: ${quebrado.join('; ')}. Nada foi aplicado.`);
    const lista = mudancas(area);
    const atual = (f) => {
      const p = path.join(projeto, f);
      return fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : undefined;
    };
    const mexidos = lista.filter((m) => atual(m.arquivo) !== m.de).map((m) => m.arquivo);
    if (mexidos.length) throw new Error(`O projeto mudou desde a cópia: ${mexidos.join(', ')}. Nada foi aplicado.`);
    for (const m of lista) console.log(`  ${m.tipo.padEnd(9)} ${m.arquivo}`);
    const abertas = Object.entries(depois.achados).filter(([, r]) => r.resultado !== 'nao').map(([id]) => id);
    if (abertas.length) console.log(`Atenção: sem correção confirmada: ${abertas.join(', ')}.`);
    if (!sim) return console.log('Nada foi alterado ainda. Para aplicar, repita com --sim');
    if (fs.existsSync(area.backup)) throw new Error('Já existe uma correção aplicada. Desfaça antes de aplicar outra.');
    for (const m of lista) {
      if (m.tipo === 'novo') continue;
      const destino = path.join(area.backup, 'arquivos', m.arquivo);
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.copyFileSync(path.join(projeto, m.arquivo), destino);
    }
    fs.mkdirSync(area.backup, { recursive: true });
    gravar(path.join(area.backup, 'lista.json'), lista.map((m) => ({ ...m, para: depois.impressao[m.arquivo] })));
    const feitos = [];
    try {
      for (const m of lista) {
        const destino = path.join(projeto, m.arquivo);
        if (m.tipo === 'removido') fs.rmSync(destino);
        else {
          fs.mkdirSync(path.dirname(destino), { recursive: true });
          fs.copyFileSync(path.join(area.depois, m.arquivo), destino);
        }
        feitos.push(m);
      }
    } catch (e) {
      // Se uma gravação falhar no meio (permissão, antivírus), volta tudo como estava.
      for (const m of feitos.reverse()) {
        const destino = path.join(projeto, m.arquivo);
        if (m.tipo === 'novo') fs.rmSync(destino, { force: true });
        else fs.copyFileSync(path.join(area.backup, 'arquivos', m.arquivo), destino);
      }
      fs.rmSync(area.backup, { recursive: true, force: true });
      throw new Error(`Não consegui gravar ${path.join(projeto, lista[feitos.length]?.arquivo ?? '')} (${e.code || e.message}). Nada foi alterado no projeto.`);
    }
    console.log('Aplicado. Para voltar atrás: desfazer');
  },

  concluir(projeto, area) {
    if (!fs.existsSync(path.join(area.backup, 'lista.json'))) throw new Error('Não há correção aplicada para concluir.');
    fs.rmSync(area.backup, { recursive: true });
    fs.rmSync(area.antes, { recursive: true, force: true });
    fs.rmSync(area.depois, { recursive: true, force: true });
    fs.rmSync(area.resultado, { force: true });
    copiar(projeto, area.antes);
    copiar(area.antes, area.depois);
    console.log('Correção mantida (não dá mais para desfazer por aqui). As cópias foram atualizadas: o próximo passo é "provar".');
  },

  desfazer(projeto, area) {
    const arquivoLista = path.join(area.backup, 'lista.json');
    if (!fs.existsSync(arquivoLista)) throw new Error('Não há correção aplicada para desfazer.');
    const lista = ler(arquivoLista);
    const atual = (p) => (fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : undefined);
    const mexidos = lista.filter((m) => atual(path.join(projeto, m.arquivo)) !== m.para).map((m) => m.arquivo);
    if (mexidos.length) throw new Error(`Estes arquivos mudaram depois da correção: ${mexidos.join(', ')}. Nada foi desfeito.`);
    for (const m of lista) {
      const destino = path.join(projeto, m.arquivo);
      if (m.tipo === 'novo') fs.rmSync(destino);
      else {
        fs.mkdirSync(path.dirname(destino), { recursive: true });
        fs.copyFileSync(path.join(area.backup, 'arquivos', m.arquivo), destino);
      }
    }
    fs.rmSync(area.backup, { recursive: true });
    console.log('Projeto devolvido como estava.');
  }
};

const [comando, pasta, ...resto] = process.argv.slice(2);
try {
  if (comando === 'desligar') {
    desligar({ tudo: true });
    console.log('Ambiente de testes desligado.');
  } else if (Object.hasOwn(comandos, comando) && pasta) {
    const projeto = path.resolve(pasta);
    if (!fs.existsSync(projeto)) throw new Error(`Não achei a pasta ${projeto}`);
    await comandos[comando](projeto, abrirArea(projeto), ['decidir', 'vigiar', 'isca', 'paginas'].includes(comando) ? resto : resto[0] === '--sim');
  } else {
    console.log(AJUDA);
    process.exitCode = 1;
  }
} catch (e) {
  console.error(`Erro: ${e.message}`);
  process.exitCode = 1;
}
