// Executa provas escritas como dados (não como código): uma lista de pedidos e
// o que precisa aparecer na resposta para a falha ser considerada real.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const METODOS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const QUEM = ['visitante', 'clienteA', 'clienteB'];

// Relatório e resultado podem ser compartilhados: segredo nunca aparece inteiro.
const curto = (v) => `${v.slice(0, 4)}…`;
export const mascarar = (texto) =>
  String(texto)
    .replace(/\b(?:sk|pk|rk|sb_secret|ghp|gho|xox[abp])[-_][\w-]{12,}/g, curto)
    .replace(/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]+/g, curto)
    .replace(/\$2[aby]\$\d\d\$[./\w]{53}/g, curto)
    .replace(/\b[0-9a-f]{32,}\b/gi, curto)
    .replace(
      /((?:senha|password|passwd|segredo|secret|token|api_?key|chave)\w*["']?\s*[:=]\s*["'`])([^"'`\s]{4,})(?=["'`])/gi,
      (_, antes, valor) => antes + curto(valor)
    );

const pegar = (dados, caminho) =>
  caminho.split('.').filter(Boolean).reduce((v, k) => v?.[k], dados);

function preencher(valor, vars) {
  if (Array.isArray(valor)) return valor.map((v) => preencher(v, vars));
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, preencher(v, vars)]));
  }
  if (typeof valor !== 'string') return valor;
  const buscar = (nome) => {
    if (!(nome in vars)) throw new Error(`A prova usa {{${nome}}}, que não existe.`);
    return vars[nome];
  };
  const inteiro = valor.match(/^\{\{([\w.]+)\}\}$/);
  if (inteiro) return buscar(inteiro[1]);
  return valor.replace(/\{\{([\w.]+)(\|url)?\}\}/g, (_, nome, url) =>
    url ? encodeURIComponent(buscar(nome)) : buscar(nome)
  );
}

async function pedir(passo, amb, vars) {
  const p = preencher(passo, vars);
  const quem = p.quem || 'visitante';
  const metodo = p.metodo || 'GET';
  if (!QUEM.includes(quem)) throw new Error(`"quem" inválido: ${quem}`);
  if (!METODOS.includes(metodo)) throw new Error(`"metodo" inválido: ${metodo}`);
  if (!['app', 'banco'].includes(p.alvo)) throw new Error('"alvo" precisa ser app ou banco');
  const base = p.alvo === 'app' ? amb.app : `${amb.banco}/rest/v1`;
  // A prova só alcança o ambiente de teste, nunca um endereço de fora.
  const url = new URL(base + (p.rota.startsWith('/') ? p.rota : `/${p.rota}`));
  if (url.origin !== new URL(base).origin) throw new Error(`Rota inválida: ${p.rota}`);

  const cabecalhos = {};
  if (p.alvo === 'banco') cabecalhos.apikey = amb.chave;
  if (quem !== 'visitante') cabecalhos.Authorization = `Bearer ${vars[`${quem}.token`]}`;
  // No app, a pessoa entra pelo cookie de sessão do Supabase, como no navegador.
  const cookies = [];
  if (p.alvo === 'app' && quem !== 'visitante') {
    const ref = new URL(amb.banco).hostname.split('.')[0];
    cookies.push(`sb-${ref}-auth-token=base64-${Buffer.from(vars[`${quem}.sessao`]).toString('base64url')}`);
  }
  if (p.cabecalhos?.Cookie) cookies.push(p.cabecalhos.Cookie);
  let corpo;
  let metodoFinal = metodo;
  if (p.acao) {
    // Ação interna do Next.js, chamada como o navegador chama.
    const id = amb.acoes?.[p.acao];
    if (!id) {
      const nomes = Object.keys(amb.acoes || {});
      throw new Error(`Ação "${p.acao}" não encontrada. ${nomes.length ? `Disponíveis: ${nomes.join(', ')}` : 'O app não tem ações registradas.'}`);
    }
    metodoFinal = 'POST';
    cabecalhos.Origin = amb.app;
    cabecalhos.Accept = 'text/x-component';
    if (p.formulario) {
      corpo = new FormData();
      corpo.append(`$ACTION_ID_${id}`, '');
      for (const [k, v] of Object.entries(p.formulario)) [].concat(v).forEach((x) => corpo.append(k, String(x)));
    } else {
      cabecalhos['Next-Action'] = id;
      cabecalhos['Content-Type'] = 'text/plain;charset=UTF-8';
      corpo = JSON.stringify(p.argumentos ?? []);
    }
  } else if (p.json !== undefined) [corpo, cabecalhos['Content-Type']] = [JSON.stringify(p.json), 'application/json'];
  else if (p.formulario) corpo = new URLSearchParams(p.formulario);
  else if (p.base64) corpo = Buffer.from(p.base64, 'base64');
  else if (p.texto !== undefined) corpo = p.texto;

  if (p.assinar) {
    cabecalhos[p.assinar.cabecalho] = crypto.createHmac('sha256', p.assinar.segredo).update(corpo ?? '').digest('hex');
  }

  const respostas = [];
  for (let i = 0; i < Math.min(p.repetir || 1, 100); i++) {
    const r = await fetch(url, {
      method: metodoFinal,
      headers: { ...cabecalhos, ...p.cabecalhos, ...(cookies.length ? { Cookie: cookies.join('; ') } : {}) },
      body: corpo,
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000)
    });
    const texto = await r.text();
    let json = null;
    try {
      json = JSON.parse(texto);
    } catch {}
    // Resposta de ação do Next.js: a linha "1:" traz o valor que a ação devolveu.
    const linhaAcao = json === null && /^0:/.test(texto) && texto.match(/^1:(.*)$/m);
    if (linhaAcao) try { json = JSON.parse(linhaAcao[1]); } catch {}
    respostas.push({ status: r.status, texto, json, headers: r.headers });
  }
  const r = respostas.at(-1);
  const vazios = [];
  for (const [nome, origem] of Object.entries(p.guardar || {})) {
    vars[nome] =
      origem === 'cookie'
        ? r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
        : origem === 'texto'
          ? r.texto
          : origem.startsWith('cabecalho:')
            ? r.headers.get(origem.slice(10)) ?? ''
            : origem.startsWith('regex:')
              ? (r.texto.match(new RegExp(origem.slice(6)))?.[1] ?? r.texto.match(new RegExp(origem.slice(6)))?.[0] ?? '')
          : pegar(r.json, origem.replace(/^json\.?/, ''));
    if (vars[nome] === undefined || vars[nome] === null || vars[nome] === '') {
      vars[nome] = '';
      vazios.push(nome);
    }
  }
  return { ...r, vazios, todos: respostas.map((x) => x.status), pedido: p.acao ? `ação ${p.acao}` : `${metodo} ${p.rota}`, quem, alvo: p.alvo };
}

function conferir(regra, respostas, vars) {
  const { passo, ...c } = preencher(regra, vars);
  const r = respostas[(passo ?? respostas.length) - 1];
  if (!r) throw new Error(`A regra cita o passo ${passo}, que não existe.`);
  const testes = [];
  if (c.status !== undefined) testes.push([].concat(c.status).includes(r.status));
  if (c.contem !== undefined) testes.push(r.texto.includes(c.contem));
  if (c.naoContem !== undefined) testes.push(!r.texto.includes(c.naoContem));
  if (c.nuncaStatus !== undefined) testes.push(!r.todos.includes(c.nuncaStatus));
  for (const [k, v] of Object.entries(c.json || {})) testes.push(String(pegar(r.json, k)) === String(v));
  for (const [k, v] of Object.entries(c.jsonExiste || {})) {
    testes.push((pegar(r.json, k) !== undefined && pegar(r.json, k) !== null) === v);
  }
  for (const [k, v] of Object.entries(c.cabecalho || {})) testes.push(r.headers.get(k) === v);
  for (const [k, v] of Object.entries(c.cabecalhoContem || {})) testes.push((r.headers.get(k) ?? '').includes(v));
  if (!testes.length) throw new Error('Há uma regra vazia: ela aceitaria qualquer resposta.');
  return testes.every(Boolean);
}

const resumo = (r) => ({
  quem: r.quem,
  pedido: r.pedido,
  alvo: r.alvo,
  status: r.todos.length > 1 ? `${r.todos.length} vezes: ${[...new Set(r.todos)].join(', ')}` : r.status,
  resposta: mascarar(r.texto).slice(0, 400)
});

/** Devolve { resultado: 'sim' | 'nao' | 'inconclusivo', passos, motivo? } */
export async function executar({ passos, regras }, ambiente) {
  const feitos = [];
  try {
    if (!passos?.length || !regras?.length) throw new Error('Faltam passos ou regras.');
    const amb = await ambiente.recomecar();
    const vars = { ...amb.variaveis };
    for (const p of passos) feitos.push(await pedir(p, amb, vars));
    const sim = regras.every((r) => conferir(r, feitos, vars));
    // Erro interno não é defesa: o app pode só ter quebrado.
    const quebrou = feitos.find((r) => r.todos.some((s) => s >= 500));
    if (!sim && quebrou) {
      return { resultado: 'inconclusivo', motivo: `O app deu erro ${quebrou.status} em ${quebrou.pedido}.`, passos: feitos.map(resumo) };
    }
    // Sem login ou sem o registro que a prova ia atacar, o ataque nem aconteceu.
    const usado = (nome, i) => JSON.stringify([passos.slice(i + 1), regras]).includes(`{{${nome}`);
    const semPreparo = feitos.find((r, i) => {
      r.vazios = r.vazios.filter((n) => usado(n, i));
      return r.vazios.length;
    });
    if (!sim && semPreparo) {
      return { resultado: 'inconclusivo', motivo: `A preparação falhou: ${semPreparo.pedido} não devolveu "${semPreparo.vazios.join(', ')}".`, passos: feitos.map(resumo) };
    }
    return { resultado: sim ? 'sim' : 'nao', passos: feitos.map(resumo) };
  } catch (e) {
    return { resultado: 'inconclusivo', motivo: e.message, passos: feitos.map(resumo) };
  }
}

/** Falhas que estão à vista no arquivo. */
export function olharArquivos(regras, pasta) {
  const raiz = path.resolve(pasta);
  const passos = regras.map(({ arquivo, contem }) => {
    const alvo = path.resolve(raiz, arquivo);
    if (!alvo.startsWith(raiz + path.sep)) throw new Error(`Arquivo fora do projeto: ${arquivo}`);
    const existe = fs.existsSync(alvo);
    const achou = existe && (contem === undefined || fs.readFileSync(alvo, 'utf8').includes(contem));
    return { quem: 'arquivo', pedido: arquivo, status: achou ? 'presente' : 'ausente', resposta: '', achou };
  });
  return { resultado: passos.some((p) => p.achou) ? 'sim' : 'nao', passos };
}
