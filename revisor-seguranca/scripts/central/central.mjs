// Central de alertas: recebe o aviso quando a isca é tocada e mostra o painel de socorro.
// Uso: node central.mjs   (opcional: CENTRAL_BANCO_TESTE=<contêiner do banco de teste> liga os botões de conter)
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { sqlConter, sqlRestaurar } from '../contencao.mjs';
import { PASTA_CENTRAL } from '../dados.mjs';

const PORTA = Number(process.env.CENTRAL_PORTA || 56500);
const DADOS = PASTA_CENTRAL;
const BANCO_TESTE = process.env.CENTRAL_BANCO_TESTE || '';
const TOKEN_PAINEL = crypto.randomBytes(24).toString('hex');
fs.mkdirSync(DADOS, { recursive: true });

const arquivo = (n) => path.join(DADOS, n);
const ler = (n, padrao) => (fs.existsSync(arquivo(n)) ? JSON.parse(fs.readFileSync(arquivo(n), 'utf8')) : padrao);
const gravar = (n, d) => fs.writeFileSync(arquivo(n), JSON.stringify(d, null, 2));
const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Endereço de IP fica guardado por 30 dias; o alerta continua, sem ele.
function limpar(alertas) {
  const limite = Date.now() - 30 * 24 * 3600 * 1000;
  for (const a of alertas) if (a.origem && Date.parse(a.quando) < limite) a.origem = '(apagado após 30 dias)';
  return alertas;
}

const PASSOS = [
  ['confirmar', 'Confirme que não foi você, alguém da equipe ou uma IA testando', 'Se foi, marque como falso alarme.'],
  ['registros', 'Salve os registros do banco agora', 'No painel do Supabase: Logs, API e Postgres. No plano gratuito eles duram só 1 dia: exporte ou tire print do período do alerta.'],
  ['conter', 'Corte o acesso público ao banco', 'O app fica fora do ar enquanto isso. Cole o SQL abaixo no editor SQL do Supabase. Ele guarda as permissões atuais para restaurar depois. Não impede quem tem a chave secreta: por isso o passo seguinte.'],
  ['chaves', 'Troque as chaves', 'Crie uma chave secreta nova, troque no servidor e apague a antiga (Supabase: Settings > API Keys). Se usava a service_role antiga, revogue também o segredo JWT antigo. Troque também senhas de banco e chaves de outros serviços que estavam no mesmo lugar.'],
  ['corrigir', 'Ache e feche a porta de entrada', 'Rode a revisão de segurança no projeto e corrija o que aparecer antes de reabrir.'],
  ['estrago', 'Meça o que foi acessado', 'Veja nos registros quais tabelas e quais dados pessoais (nome, CPF, telefone, pagamento) podem ter saído.'],
  ['comunicar', 'Avalie quem precisa ser avisado', 'Com dado pessoal e risco relevante, a LGPD manda comunicar a ANPD e as pessoas afetadas em 3 dias úteis (em dobro para pequeno porte). Converse com quem cuida da parte jurídica.'],
  ['restaurar', 'Reabra o acesso', 'Depois de corrigir e trocar as chaves, cole o SQL abaixo no editor do Supabase: ele devolve as permissões exatamente como estavam.']
];

function registrar(tipo, isca, req, simulacao = false) {
  const alertas = limpar(ler('alertas.json', []));
  const a = {
    id: crypto.randomUUID(),
    quando: new Date().toISOString(),
    projeto: isca.projeto,
    tipo,
    gravidade: 'grave',
    descricao: tipo === 'credencial'
      ? 'Alguém usou a credencial falsa guardada numa tabela que só o administrador consegue ler.'
      : 'Alguém alterou ou apagou a tabela isca dentro do banco.',
    origem: String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').slice(0, 60),
    agente: String(req.headers['user-agent'] || '').slice(0, 120),
    simulacao,
    falsoAlarme: false,
    passos: {}
  };
  alertas.unshift(a);
  gravar('alertas.json', alertas.slice(0, 500));
  console.log(`ALERTA ${simulacao ? '(simulação) ' : ''}${tipo}: ${isca.projeto}`);
  return a;
}

// Sondagens: alguém procurou uma página falsa. Robôs fazem isso o tempo todo, então vira resumo.
function registrarSondagem(isca, corpo, req) {
  let d = {};
  try { d = JSON.parse(corpo); } catch {}
  const lista = limpar(ler('sondagens.json', []));
  lista.unshift({
    quando: new Date().toISOString(),
    projeto: isca.projeto,
    caminho: String(d.caminho || '').slice(0, 120),
    agente: String(d.agente || '').slice(0, 160),
    origem: String(d.origem || '').slice(0, 60) || '(não informada)'
  });
  gravar('sondagens.json', lista.slice(0, 2000));
}

function resumoSondagens() {
  const limite = Date.now() - 7 * 24 * 3600 * 1000;
  const recentes = ler('sondagens.json', []).filter((s) => Date.parse(s.quando) >= limite);
  const conta = (campo) => Object.entries(recentes.reduce((m, s) => ({ ...m, [s[campo]]: (m[s[campo]] || 0) + 1 }), {}))
    .sort((a, b) => b[1] - a[1]).slice(0, 8);
  return { total: recentes.length, caminhos: conta('caminho'), origens: conta('origem') };
}

function iscaDoPedido(texto) {
  for (const [id, i] of Object.entries(ler('iscas.json', {}))) {
    if (i.tipo === 'paginas') continue;
    if (texto.includes(i.credencial)) return ['credencial', { id, ...i }];
    if (texto.includes(i.gatilho)) return ['alteracao', { id, ...i }];
  }
  return [null, null];
}

function rodarNoTeste(sql) {
  if (!BANCO_TESTE) throw new Error('Só funciona no banco de teste.');
  execFileSync('docker', ['exec', '-i', BANCO_TESTE, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'],
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
}

function painel(aviso = '') {
  const alertas = limpar(ler('alertas.json', []));
  const iscas = ler('iscas.json', {});
  const form = (acao, texto, campos = {}, classe = '') => `<form method="post" action="${acao}"><input type="hidden" name="t" value="${TOKEN_PAINEL}">${Object.entries(campos).map(([k, v]) => `<input type="hidden" name="${h(k)}" value="${h(v)}">`).join('')}<button class="${classe}">${h(texto)}</button></form>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'self'">
<title>Central de alertas</title><style>
:root{--tinta:#1b2430;--suave:#566273;--fundo:#f5f6f8;--papel:#fff;--linha:#d8dde4;--ruim:#a52a1a;--bom:#1c6b43;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--tinta:#e6eaf0;--suave:#a4afbd;--fundo:#14181e;--papel:#1c222a;--linha:#343d49;--ruim:#ff9b8a;--bom:#7fd6a6;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--fundo);color:var(--tinta);font:16px/1.5 system-ui,sans-serif}main{max-width:900px;margin:0 auto;padding:28px 16px 60px}
h1{font-size:1.6rem;margin:0}h2{font-size:1.15rem;margin:32px 0 10px}article{background:var(--papel);border:1px solid var(--linha);border-radius:6px;padding:16px;margin-bottom:12px}
.grave{color:var(--ruim);font-weight:700}.ok{color:var(--bom)}.suave{color:var(--suave)}button{font:inherit;font-weight:600;padding:7px 12px;border:1px solid var(--tinta);border-radius:4px;background:var(--papel);color:var(--tinta);cursor:pointer}
button.forte{background:var(--ruim);border-color:var(--ruim);color:#fff}form{display:inline}ol{padding-left:22px}li{margin-bottom:10px}.linha{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
details{margin-top:6px}pre{white-space:pre-wrap;font:12px/1.4 ui-monospace,Consolas,monospace;background:var(--fundo);padding:8px;border-radius:4px;max-height:220px;overflow:auto}.feito{text-decoration:line-through;color:var(--suave)}
:focus-visible{outline:3px solid #d99a1c;outline-offset:2px}</style></head><body><main>
<h1>Central de alertas</h1>
<p class="suave">${(() => {
    const todas = Object.values(iscas).filter((i) => i.tipo !== 'paginas');
    const ativas = todas.filter((i) => !i.removida).length;
    const removidas = todas.length - ativas;
    return `${ativas} isca(s) no banco${removidas ? `; ${removidas} removida(s), com a credencial falsa ainda vigiada` : ''}.`;
  })()} Silêncio não quer dizer que o app está seguro: a isca só avisa quando alguém mexe nela.</p>
${aviso ? `<article role="status">${h(aviso)}</article>` : ''}
<div class="linha">${form('/painel/simular', 'Simular ataque')}${BANCO_TESTE ? `${form('/painel/conter', 'Conter (banco de teste)', {}, 'forte')}${form('/painel/restaurar', 'Restaurar (banco de teste)')}<span class="suave">Botões só do laboratório.</span>` : ''}</div>
<h2>Curiosos nos últimos 7 dias</h2>
${(() => {
    const r = resumoSondagens();
    if (!r.total) return '<article>Ninguém procurou as páginas falsas.</article>';
    const tabela = (titulo, linhas) => `<p><b>${h(titulo)}</b></p><ul>${linhas.map(([k, n]) => `<li><code>${h(k)}</code>: ${n}</li>`).join('')}</ul>`;
    return `<article><p>${r.total} visita(s) a páginas que não existem de verdade. Robôs fazem isso o tempo todo; preocupe-se se vier junto com um alerta.</p>${tabela('Endereços procurados', r.caminhos)}${tabela('De onde veio', r.origens)}</article>`;
  })()}

<h2>Alertas</h2>
${alertas.length ? alertas.map((a) => `<article>
<p><span class="${a.falsoAlarme ? 'ok' : 'grave'}">${a.falsoAlarme ? 'Falso alarme' : a.simulacao ? 'Simulação' : 'Alerta grave'}</span> · ${h(new Date(a.quando).toLocaleString('pt-BR'))} · ${h(a.projeto)}</p>
<p>${h(a.descricao)}</p><p class="suave">Origem: ${h(a.origem)} · ${h(a.agente)}</p>
${a.falsoAlarme ? '' : `<ol>${PASSOS.map(([id, titulo, texto]) => `<li><div class="linha"><b class="${a.passos[id] ? 'feito' : ''}">${h(titulo)}</b>${form('/painel/passo', a.passos[id] ? 'Desmarcar' : 'Feito', { alerta: a.id, passo: id })}</div><span class="suave">${h(texto)}</span>
${id === 'conter' ? `<details><summary>SQL para conter</summary><pre>${h(sqlConter.trim())}</pre></details>` : ''}${id === 'restaurar' ? `<details><summary>SQL para restaurar</summary><pre>${h(sqlRestaurar.trim())}</pre></details>` : ''}
${id === 'confirmar' ? form('/painel/falso', 'Fui eu: falso alarme', { alerta: a.id }) : ''}</li>`).join('')}</ol>`}
</article>`).join('') : '<article>Nenhum alerta.</article>'}
</main></body></html>`;
}

const local = (req) => /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '');

http.createServer((req, res) => {
  let corpo = '';
  req.on('data', (c) => { if (corpo.length < 10_000) corpo += c; });
  req.on('end', () => {
    try {
      const url = new URL(req.url, 'http://x');
      // Painel: só no próprio computador, nunca a partir de outro site.
      if (url.pathname.startsWith('/painel')) {
        if (!local(req) || req.headers['sec-fetch-site'] === 'cross-site') return res.writeHead(403).end();
        const cabecalhos = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' };
        if (req.method === 'GET') return res.writeHead(200, cabecalhos).end(painel());
        const f = new URLSearchParams(corpo);
        if (f.get('t') !== TOKEN_PAINEL) return res.writeHead(403).end('Recarregue o painel.');
        let aviso = '';
        const alertas = ler('alertas.json', []);
        const alvo = alertas.find((a) => a.id === f.get('alerta'));
        if (url.pathname === '/painel/simular') {
          const primeira = Object.entries(ler('iscas.json', {}))[0];
          if (!primeira) aviso = 'Instale uma isca antes de simular.';
          else { registrar('credencial', { id: primeira[0], ...primeira[1] }, req, true); aviso = 'Simulação registrada. Siga o passo a passo abaixo.'; }
        } else if (url.pathname === '/painel/passo' && alvo && PASSOS.some(([id]) => id === f.get('passo'))) {
          alvo.passos[f.get('passo')] = !alvo.passos[f.get('passo')];
          gravar('alertas.json', alertas);
        } else if (url.pathname === '/painel/falso' && alvo) {
          alvo.falsoAlarme = true;
          gravar('alertas.json', alertas);
        } else if (url.pathname === '/painel/conter') {
          rodarNoTeste(sqlConter);
          aviso = 'Acesso público cortado no banco de teste.';
        } else if (url.pathname === '/painel/restaurar') {
          rodarNoTeste(sqlRestaurar);
          aviso = 'Permissões restauradas no banco de teste.';
        }
        return res.writeHead(200, cabecalhos).end(painel(aviso));
      }
      const sondagem = url.pathname.match(/^\/v1\/sondagem\/([\w-]{20,})$/);
      if (sondagem && req.method === 'POST') {
        const entrada = Object.entries(ler('iscas.json', {})).find(([, i]) => i.tipo === 'paginas' && i.sondagem === sondagem[1]);
        if (entrada) registrarSondagem(entrada[1], corpo, req);
        return res.writeHead(204).end();
      }
      // Qualquer outro pedido pode ser alguém usando a isca. A resposta não revela nada.
      const [tipo, isca] = iscaDoPedido(`${req.url}\n${JSON.stringify(req.headers)}\n${corpo}`);
      if (tipo) registrar(tipo, isca, req);
      res.writeHead(tipo === 'alteracao' ? 204 : 401, { 'Content-Type': 'application/json' }).end(tipo === 'alteracao' ? undefined : '{"erro":"não autorizado"}');
    } catch (e) {
      console.error(e);
      res.writeHead(500).end('Erro interno.');
    }
  });
}).listen(PORTA, '127.0.0.1', () => console.log(`Central de alertas: http://127.0.0.1:${PORTA}/painel`));
