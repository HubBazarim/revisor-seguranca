// Páginas falsas para apps Next.js (App Router): endereços que robôs e invasores procuram.
// Quem acessa recebe "não encontrado"; o app avisa a central em segundo plano.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PASTA_CENTRAL } from './dados.mjs';

const MARCA = 'revisor-seguranca: página falsa';
const NOMES = ['wp-login.php', 'wp-admin', 'xmlrpc.php', 'phpmyadmin', 'administrator', 'config.php', 'backup.zip', 'server-status'];
const REGISTRO = path.join(PASTA_CENTRAL, 'iscas.json');
const lerRegistro = () => (fs.existsSync(REGISTRO) ? JSON.parse(fs.readFileSync(REGISTRO, 'utf8')) : {});
const gravarRegistro = (d) => { fs.mkdirSync(path.dirname(REGISTRO), { recursive: true }); fs.writeFileSync(REGISTRO, JSON.stringify(d, null, 2)); };

function pastaDeRotas(projeto) {
  for (const p of ['src/app', 'app']) {
    const dir = path.join(projeto, p);
    if (fs.existsSync(dir) && fs.readdirSync(dir).some((f) => /^layout\.(t|j)sx?$/.test(f))) return dir;
  }
  throw new Error('Não achei um app Next.js com App Router (src/app ou app com layout). Por enquanto as páginas falsas são só para Next.js.');
}

// Primeiro segmento de cada rota que já existe, ignorando grupos "(x)", pastas privadas "_x" e slots "@x".
function rotasExistentes(dir) {
  const usados = new Set();
  const andar = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('_') || e.name.startsWith('@')) continue;
      if (/^\(.+\)$/.test(e.name)) andar(path.join(d, e.name));
      else usados.add(e.name);
    }
  };
  andar(dir);
  return usados;
}

const responderTs = (ts) => `// ${MARCA}. Avisa a central de alertas e responde "não encontrado".
// O endereço da central fica em REVISOR_CENTRAL_URL (só no servidor). Sem ele, a página só responde 404.
const central = process.env.REVISOR_CENTRAL_URL;

export async function responder(request${ts ? ': Request' : ''}) {
  if (central) {
    try {
      await fetch(central, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caminho: new URL(request.url).pathname.slice(0, 120),
          agente: (request.headers.get("user-agent") ?? "").slice(0, 160),
          origem: (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 60),
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(1500),
      });
    } catch {
      // A central fora do ar não pode afetar o site.
    }
  }
  return new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
`;
const rota = `// ${MARCA}.
import { responder } from "../_paginas-falsas/responder";

export const dynamic = "force-dynamic";
export const GET = responder;
export const POST = responder;
export const HEAD = responder;
`;

export function criarPaginas(projeto, copia, central) {
  const registro = lerRegistro();
  if (Object.values(registro).some((i) => i.tipo === 'paginas' && i.pasta === projeto && !i.removida)) {
    throw new Error('Este projeto já tem páginas falsas.');
  }
  const dir = pastaDeRotas(copia);
  const ts = fs.existsSync(path.join(copia, 'tsconfig.json'));
  const ext = ts ? 'ts' : 'js';
  const usados = rotasExistentes(dir);
  const criadas = NOMES.filter((n) => !usados.has(n));
  const puladas = NOMES.filter((n) => usados.has(n));
  fs.mkdirSync(path.join(dir, '_paginas-falsas'), { recursive: true });
  fs.writeFileSync(path.join(dir, '_paginas-falsas', `responder.${ext}`), responderTs(ts));
  for (const n of criadas) {
    fs.mkdirSync(path.join(dir, n), { recursive: true });
    fs.writeFileSync(path.join(dir, n, `route.${ext}`), rota);
  }
  const exemplo = path.join(copia, '.env.example');
  const linha = '\n# Central de alertas das páginas falsas (só no servidor; peça o valor a quem instalou).\nREVISOR_CENTRAL_URL=\n';
  if (!fs.existsSync(exemplo) || !fs.readFileSync(exemplo, 'utf8').includes('REVISOR_CENTRAL_URL=')) fs.appendFileSync(exemplo, linha);
  const sondagem = crypto.randomBytes(24).toString('base64url');
  const base = central.replace(/\/$/, '');
  registro[crypto.randomUUID()] = { tipo: 'paginas', projeto: path.basename(projeto), pasta: projeto, sondagem, central: base,
    caminhos: criadas, criada: new Date().toISOString() };
  gravarRegistro(registro);
  return { criadas, puladas, variavel: `REVISOR_CENTRAL_URL=${base}/v1/sondagem/${sondagem}`, pasta: path.relative(copia, dir).replaceAll('\\', '/') };
}

export function removerPaginas(projeto, copia) {
  const registro = lerRegistro();
  const entrada = Object.values(registro).find((i) => i.tipo === 'paginas' && i.pasta === projeto && !i.removida);
  if (!entrada) throw new Error('Este projeto não tem páginas falsas.');
  const dir = pastaDeRotas(copia);
  const apagadas = [];
  for (const n of [...NOMES, '_paginas-falsas']) {
    const pasta = path.join(dir, n);
    if (!fs.existsSync(pasta)) continue;
    for (const f of fs.readdirSync(pasta)) {
      const arq = path.join(pasta, f);
      if (fs.readFileSync(arq, 'utf8').includes(MARCA)) { fs.rmSync(arq); apagadas.push(`${n}/${f}`); }
    }
    if (!fs.readdirSync(pasta).length) fs.rmdirSync(pasta);
  }
  const exemplo = path.join(copia, '.env.example');
  if (fs.existsSync(exemplo)) {
    fs.writeFileSync(exemplo, fs.readFileSync(exemplo, 'utf8').replace(/\n# Central de alertas das páginas falsas[^\n]*\nREVISOR_CENTRAL_URL=\n/, ''));
    if (!fs.readFileSync(exemplo, 'utf8').trim()) fs.rmSync(exemplo);
  }
  entrada.removida = { em: new Date().toISOString() };
  gravarRegistro(registro);
  return apagadas;
}
