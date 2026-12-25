// revisor-seguranca: roda antes de cada commit e bloqueia segredos no que está sendo adicionado.
// Sem dependências. Para um falso alarme, acrescente "revisor:permitir" na linha.
import { execFileSync } from 'node:child_process';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 200e6 });
const curto = (v) => `${v.slice(0, 4)}…`;

const ARQUIVOS = [
  [/(^|\/)\.env(\.[^/]+)?$/, 'arquivo de ambiente (.env)', (n) => !/\.(example|exemplo|sample|template)$/.test(n)],
  [/\.(pem|key|p12|pfx)$|(^|\/)id_(rsa|ed25519|ecdsa)$/, 'chave privada'],
  [/(^|\/)(credentials|service-?account|client_secret)[^/]*\.json$/i, 'arquivo de credenciais']
];
const PADROES = [
  [/\b(sk|rk)_live_[0-9a-zA-Z]{16,}/g, 'chave secreta do Stripe'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/g, 'chave da Anthropic'],
  [/\bsk-(proj-)?[A-Za-z0-9_-]{32,}/g, 'chave da OpenAI'],
  [/\bsb_secret_[A-Za-z0-9_-]{10,}/g, 'chave secreta do Supabase'],
  [/\bAKIA[0-9A-Z]{16}\b/g, 'chave da AWS'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, 'chave do Google'],
  [/\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/g, 'token do GitHub'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/g, 'token do Slack'],
  [/-----BEGIN ([A-Z]+ )?PRIVATE KEY-----/g, 'chave privada'],
  [/\bpostgres(?:ql)?:\/\/[^:\s/]+:([^@\s]{6,})@(?!(127\.0\.0\.1|localhost)[:/])/g, 'senha de banco num endereço'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, 'chave de administrador do Supabase (service_role)',
    (v) => { try { return JSON.parse(Buffer.from(v.split('.')[1], 'base64url')).role === 'service_role'; } catch { return false; } }]
];

const achados = [];
const nomes = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean);
for (const nome of nomes) {
  for (const [regra, tipo, filtro] of ARQUIVOS) if (regra.test(nome) && (!filtro || filtro(nome))) achados.push(`${nome}: ${tipo}`);
}
let arquivo = '';
let linha = 0;
for (const l of git('diff', '--cached', '-U0', '--no-color', '--no-ext-diff', '--diff-filter=ACMR').split('\n')) {
  if (l.startsWith('+++ ')) arquivo = l.slice(6);
  else if (l.startsWith('@@')) linha = Number(l.match(/\+(\d+)/)?.[1] ?? 0) - 1;
  else if (l.startsWith('+')) {
    linha++;
    if (l.includes('revisor:permitir')) continue;
    for (const [regra, tipo, filtro] of PADROES) {
      for (const m of l.matchAll(regra)) if (!filtro || filtro(m[0])) achados.push(`${arquivo}:${linha}: ${tipo} (${curto(m[1] && tipo.startsWith('senha') ? m[1] : m[0])})`);
    }
  }
}

if (achados.length) {
  console.error('\nCommit bloqueado: possível segredo no que está sendo adicionado.\n');
  for (const a of achados) console.error(`  ${a}`);
  console.error('\nTire o segredo do código (use o .env) e, se ele já foi publicado, cancele e troque a chave.');
  console.error('Falso alarme? Acrescente "revisor:permitir" na linha. Pular a verificação: git commit --no-verify (não recomendado).\n');
  process.exit(1);
}
