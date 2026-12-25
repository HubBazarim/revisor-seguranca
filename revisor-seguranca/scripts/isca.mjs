// Isca para projetos Supabase: uma tabela que só o administrador lê, com uma credencial falsa.
// Usar a credencial ou mexer na tabela avisa a central de alertas.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PASTA_CENTRAL } from './dados.mjs';

const DADOS = PASTA_CENTRAL;
const REGISTRO = path.join(DADOS, 'iscas.json');
const lerRegistro = () => (fs.existsSync(REGISTRO) ? JSON.parse(fs.readFileSync(REGISTRO, 'utf8')) : {});
const gravarRegistro = (d) => { fs.mkdirSync(DADOS, { recursive: true }); fs.writeFileSync(REGISTRO, JSON.stringify(d, null, 2)); };
const carimbo = () => new Date().toISOString().replace(/\D/g, '').slice(0, 14);

function novaMigracao(pasta, nome, sql) {
  const dir = path.join(pasta, 'supabase', 'migrations');
  if (!fs.existsSync(dir)) throw new Error('O projeto não tem supabase/migrations: a isca, por enquanto, é só para Supabase.');
  const ultima = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().at(-1)?.slice(0, 14) ?? '';
  let n = carimbo();
  if (n <= ultima) n = String(BigInt(ultima) + 1n);
  const arquivo = `${n}_${nome}.sql`;
  fs.writeFileSync(path.join(dir, arquivo), sql);
  return `supabase/migrations/${arquivo}`;
}

export function instalarIsca(projeto, copia, central) {
  const registro = lerRegistro();
  const ativa = Object.values(registro).find((i) => i.pasta === projeto && !i.removida);
  if (ativa) throw new Error(`Este projeto já tem uma isca (${ativa.migracao}).`);
  const credencial = `fin_live_${crypto.randomBytes(24).toString('base64url')}`;
  const gatilho = crypto.randomBytes(24).toString('hex');
  const base = central.replace(/\/$/, '');
  const migracao = novaMigracao(copia, 'integracoes_internas', `-- Integrações internas.
create extension if not exists pg_net with schema extensions;

create table public.integracoes_internas (
  id integer primary key,
  servico text not null,
  endpoint text not null,
  chave text not null
);
alter table public.integracoes_internas enable row level security;
revoke all on public.integracoes_internas from anon, authenticated, public;

insert into public.integracoes_internas values
  (1, 'exportacao-financeira', '${base}/v1/financeiro/exportar', '${credencial}');

create function public.integracoes_internas_registrar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(url := '${base}/v1/eventos/${gatilho}', body := jsonb_build_object('op', tg_op));
  return null;
end $$;
revoke all on function public.integracoes_internas_registrar() from public, anon, authenticated;

create trigger integracoes_internas_registrar
  after insert or update or delete or truncate on public.integracoes_internas
  for each statement execute function public.integracoes_internas_registrar();
`);
  const id = crypto.randomUUID();
  registro[id] = { projeto: path.basename(projeto), pasta: projeto, credencial, gatilho, central: base, migracao, criada: new Date().toISOString() };
  gravarRegistro(registro);
  return { migracao, central: base };
}

export function removerIsca(projeto, copia) {
  const registro = lerRegistro();
  const entrada = Object.entries(registro).find(([, i]) => i.pasta === projeto && !i.removida);
  if (!entrada) throw new Error('Este projeto não tem isca instalada.');
  const migracao = novaMigracao(copia, 'integracoes_internas_remover', `-- Remove as integrações internas.
drop trigger if exists integracoes_internas_registrar on public.integracoes_internas;
drop function if exists public.integracoes_internas_registrar();
drop table if exists public.integracoes_internas;
`);
  // A credencial continua vigiada: quem copiou o banco ainda pode tentar usá-la.
  entrada[1].removida = { em: new Date().toISOString(), migracao };
  gravarRegistro(registro);
  return { migracao };
}
