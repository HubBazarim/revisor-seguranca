import path from 'node:path';
import { mascarar } from './provas.mjs';
import { estadoDosItens } from './roteiro.mjs';

const h = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const QUEM = {
  visitante: 'Alguém sem conta', clienteA: 'Cliente A', clienteB: 'Cliente B', arquivo: 'No arquivo'
};
const ORDEM = { alta: 0, media: 1, baixa: 2 };

function situacao(a, antes, depois) {
  const x = antes.achados[a.id]?.resultado;
  if (a.defesa) {
    if (depois?.achados[a.id]?.resultado === 'sim') return ['aberta', 'Proteção quebrada pela correção'];
    if (x === 'nao' && a.semContraprova && !a.contraprova) return ['ok', 'Protegido no teste (sem contraprova)'];
    return x === 'nao' ? ['ok', 'Protegido no teste'] : x === 'sim' ? ['aberta', 'Falha comprovada'] : ['neutro', 'Teste inconclusivo'];
  }
  const y = depois?.achados[a.id]?.resultado;
  if (x !== 'sim') return x === 'nao' ? ['neutro', 'Não comprovada'] : ['neutro', 'Teste inconclusivo'];
  if (!depois) return ['aberta', a.arquivos ? 'Visível no código' : 'Falha comprovada'];
  if (y === 'nao') return ['ok', a.arquivos ? 'Removida do código' : 'Corrigida e confirmada'];
  return y === 'sim' ? ['aberta', 'Ainda aberta'] : ['neutro', 'Correção não confirmada'];
}

const passos = (titulo, r) =>
  !r ? '' : `<div class="lado"><h4>${titulo}</h4><ol>${r.passos
    .map((p) => `<li><b>${h(QUEM[p.quem] || p.quem)}</b> <code>${h(p.pedido)}</code>
      <span class="status">${h(p.status)}</span>${p.resposta ? `<pre>${h(p.resposta)}</pre>` : ''}</li>`)
    .join('')}</ol>${r.motivo ? `<p>${h(r.motivo)}</p>` : ''}</div>`;

export function relatorio({ projeto, dados, antes, depois, mudancas = [], diff = '', decisoes = {} }) {
  const lista = dados.achados
    .map((a) => ({ ...a, s: situacao(a, antes, depois) }))
    .sort((a, b) => (a.defesa ? 9 : ORDEM[a.gravidade] ?? 3) - (b.defesa ? 9 : ORDEM[b.gravidade] ?? 3));
  const conta = (t) => lista.filter((a) => a.s[0] === t && !(a.defesa && t === 'ok')).length;
  const defesas = lista.filter((a) => a.defesa && a.s[0] === 'ok').length;
  // Sem confirmação: falhou antes e o teste depois da correção não fechou.
  const semConfirmar = depois
    ? lista.filter((a) => !a.defesa && antes.achados[a.id]?.resultado === 'sim' && !['sim', 'nao'].includes(depois.achados[a.id]?.resultado)).length
    : 0;
  const usos = Object.entries(antes.uso).filter(([, r]) => r.resultado === 'sim').map(([n]) => n);
  const quebrados = depois ? usos.filter((n) => depois.uso[n]?.resultado !== 'sim') : [];
  const ruins = Object.keys(antes.uso).filter((n) => !usos.includes(n));

  const frase = !depois
    ? [
        `${lista.filter((a) => a.s[0] === 'aberta' && !a.arquivos).length} falha(s) comprovadas em teste`,
        `${lista.filter((a) => a.s[0] === 'aberta' && a.arquivos).length} vista(s) só no código`,
        ...(defesas ? [`${defesas} proteção(ões) testadas resistiram`] : [])
      ].join('; ') + '. Nada foi corrigido ainda.'
    : quebrados.length
      ? `A correção quebrou o app em ${quebrados.length} ponto(s). Não aplique.`
      : `${conta('ok')} falha(s) corrigidas e confirmadas, ${conta('aberta')} ainda aberta(s)${semConfirmar ? `, ${semConfirmar} sem confirmação` : ''}. O uso normal testado continua funcionando.`;

  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Revisão de segurança: ${h(path.basename(projeto))}</title>
<style>
:root{--tinta:#1b2430;--suave:#566273;--fundo:#f5f6f8;--papel:#fff;--linha:#d8dde4;--ruim:#a52a1a;--bom:#1c6b43;--talvez:#7a5a00;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--tinta:#e6eaf0;--suave:#a4afbd;--fundo:#14181e;--papel:#1c222a;--linha:#343d49;--ruim:#ff9b8a;--bom:#7fd6a6;--talvez:#e8c465;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--fundo);color:var(--tinta);font:16px/1.55 system-ui,sans-serif}
main{max-width:900px;margin:0 auto;padding:32px 16px 64px}h1{font-size:1.7rem;margin:0 0 4px;text-wrap:balance}
h2{font-size:1.2rem;margin:40px 0 12px}h3{font-size:1.05rem;margin:0}h4{margin:0 0 6px;font-size:.9rem}
.frase{font-size:1.15rem;margin:16px 0 0}.suave{color:var(--suave)}
article{background:var(--papel);border:1px solid var(--linha);border-radius:6px;padding:18px;margin-bottom:12px}
.topo{display:flex;gap:12px;justify-content:space-between;align-items:baseline;flex-wrap:wrap}
.selo{font-weight:600;font-size:.9rem}.ok{color:var(--bom)}.aberta{color:var(--ruim)}.neutro{color:var(--talvez)}
article p{margin:8px 0}details{margin-top:10px}summary{cursor:pointer;font-weight:600;font-size:.92rem}
.lados{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin-top:10px}.lado{min-width:0}
ol{margin:0;padding-left:20px}li{margin-bottom:8px;overflow-wrap:anywhere}
code,pre{font:13px/1.45 ui-monospace,Consolas,monospace}pre{margin:4px 0 0;padding:8px;background:var(--fundo);border-radius:4px;overflow-x:auto;white-space:pre-wrap;overflow-wrap:anywhere}
.status{font-weight:600;font-variant-numeric:tabular-nums}.diff{white-space:pre;overflow-wrap:normal}
table{width:100%;border-collapse:collapse;font-size:.92rem}th,td{text-align:left;padding:6px 8px;border-top:1px solid var(--linha);vertical-align:top;overflow-wrap:anywhere}th{font-weight:600}
td:first-child{white-space:nowrap;overflow-wrap:normal}
.mais{color:var(--bom)}.menos{color:var(--ruim)}:focus-visible{outline:3px solid #d99a1c;outline-offset:2px}
</style></head><body><main>
<h1>Revisão de segurança: ${h(path.basename(projeto))}</h1>
<p class="frase">${h(frase)}</p>

${dados.achados.some((a) => a.decisao) ? `<h2>Decisões que só você pode tomar</h2>
<article><p>Estas correções mudam quem pode fazer o quê no app. O programa não confirma nem aplica nada delas sem a sua resposta.</p>
<ol>${dados.achados.filter((a) => a.decisao).map((a) => `<li><b>${h(a.decisao.pergunta)}</b><br>${decisoes[a.id]
    ? `<span class="ok">Você decidiu: ${h(decisoes[a.id].resposta)}</span>`
    : `<span class="neutro">Aguardando você.</span> Opções: ${a.decisao.opcoes.map((o, i) => `${i + 1}) ${h(o)}`).join('; ')}`}</li>`).join('')}</ol></article>` : ''}

<h2>O que foi encontrado</h2>
${lista.map((a) => `<article>
<div class="topo"><h3>${h(a.titulo)}</h3><span class="selo ${a.s[0]}">${h(a.s[1])}</span></div>
<p>${h(a.impacto)}</p>
<p class="suave">Gravidade ${h({ alta: 'alta', media: 'média', baixa: 'baixa' }[a.gravidade] || a.gravidade)}${a.onde ? `, em <code>${h(a.onde)}</code>` : ''}</p>
<p><b>Correção:</b> ${h(a.correcao)}</p>
${a.voceFaz ? `<p><b>Só você pode fazer:</b> ${h(a.voceFaz)}</p>` : ''}
<details><summary>Ver a prova</summary><div class="lados">
${passos('Antes', antes.achados[a.id])}${passos('Depois da correção', depois?.achados[a.id])}</div></details>
</article>`).join('\n')}

<h2>Os 30 itens do roteiro</h2>
<article>${dados.roteiro?.length ? `<table><thead><tr><th>#</th><th>Item</th><th>Estado</th><th>Observação</th></tr></thead><tbody>${estadoDosItens(dados, antes, depois)
    .map((i) => `<tr><td>${h(i.id)}</td><td>${h(i.nome)}</td><td class="${i.classe}">${h(i.estado)}</td><td>${h(i.nota)}</td></tr>`).join('')}</tbody></table>
<p class="suave">"Comprovado", "protegido" e "corrigido" vêm de teste. "Nada encontrado" quer dizer que a revisão procurou e não achou, não que o erro não existe.</p>`
    : '<p>A revisão não informou o estado de cada item.</p>'}</article>

${(() => {
    const bruto = (depois || antes).extras;
    if (!bruto) return '';
    const notas = Object.fromEntries((dados.roteiro || []).map((r) => [String(r.item), r.nota]));
    const daIA = Object.fromEntries((dados.roteiro || []).filter((r) => r.estado).map((r) => [String(r.item), r.estado]));
    // O que o programa viu no código vale; "revisar com a IA" é substituído pela conclusão da revisão.
    const extras = (Array.isArray(bruto) ? bruto : bruto.itens).map((e) =>
      e.estado === 'revisar com a IA' && daIA[e.id] ? { ...e, estado: `${daIA[e.id]} (revisão da IA)` } : e);
    const configs = Array.isArray(bruto) ? null : bruto.configs;
    const cor = { 'visível no código': 'aberta', 'revisar com a IA': 'neutro', 'pergunta para você': 'neutro' };
    return `<h2>Ambiente, automações e agentes de IA</h2>
<article><p>Itens da pesquisa de ataques reais. Os que não aparecem nos arquivos viram perguntas.</p>
<table><thead><tr><th>#</th><th>Item</th><th>Estado</th><th>Onde ou o que conferir</th></tr></thead><tbody>${extras.map((e) => `<tr><td>${h(e.id)}</td><td>${h(e.nome)}</td><td class="${cor[e.estado] ?? ''}">${h(e.estado)}</td><td>${[
      ...e.onde.map((o) => `<code>${h(o.arquivo)}</code>: ${h(o.regra)}`),
      ...(e.pergunta ? [h(e.pergunta)] : []),
      ...(notas[e.id] ? [h(notas[e.id])] : [])
    ].join('<br>')}</td></tr>`).join('')}</tbody></table>
<p class="suave">Configurações de agentes de IA lidas no projeto original, sem cópia: ${configs ? (configs.length ? configs.map((c) => `<code>${h(c)}</code>`).join(', ') : 'nenhuma encontrada') : 'não informado'}. O relatório mostra só a regra encontrada, nunca o conteúdo.</p></article>`;
  })()}

${(() => {
    const b = (depois || antes).bibliotecas;
    if (!b) return '';
    const corpo = b.erro ? `<p>${h(b.erro)}</p>`
      : b.semBibliotecas ? '<p>O projeto não tem bibliotecas para consultar.</p>'
      : `<p>${h(b.total)} biblioteca(s) consultadas na base pública OSV${b.gerado ? ', a partir de uma lista gerada só para a consulta, porque o projeto não tem lockfile' : ''}.</p>
${b.falhas.length ? `<table><thead><tr><th>Biblioteca</th><th>Falhas conhecidas</th><th>Versão corrigida</th></tr></thead><tbody>${b.falhas
        .map((f) => `<tr><td><code>${h(f.nome)}@${h(f.versao)}</code></td><td>${h(f.ids.slice(0, 4).join(', '))}${f.ids.length > 4 ? ` e mais ${f.ids.length - 4}` : ''}${f.resumo[0] ? `<br><span class="suave">${h(f.resumo[0])}</span>` : ''}</td><td>${h(f.corrigidaEm ?? 'sem versão corrigida')}</td></tr>`).join('')}</tbody></table>
<p class="suave">Atualizar uma biblioteca pode mudar o comportamento do app: teste depois.</p>` : '<p class="ok">Nenhuma com falha conhecida.</p>'}`;
    return `<h2>Bibliotecas</h2><article>${corpo}</article>`;
  })()}

<h2>O app continua funcionando?</h2>
<article><ul>${usos.map((n) => {
    const ok = !depois || depois.uso[n]?.resultado === 'sim';
    return `<li>${h(n)}: <b class="${ok ? 'ok' : 'aberta'}">${!depois ? 'funciona hoje' : ok ? 'sim' : 'não'}</b></li>`;
  }).join('')}</ul>
${ruins.length ? `<p class="suave">Não deu para testar: ${h(ruins.join('; '))}.</p>` : ''}</article>

<h2>O que ficou de fora</h2>
<article>${dados.naoVerificado?.length
    ? `<ul>${dados.naoVerificado.map((n) => `<li>${h(n)}</li>`).join('')}</ul>`
    : '<p>A revisão não informou o que deixou de verificar.</p>'}
<p class="suave">Este relatório mostra o que foi testado. Ele não garante que o app está seguro.</p></article>

${depois && conta('ok') && !quebrados.length ? `<h2>O que falta para valer no app publicado</h2>
<article><p>As correções foram testadas numa cópia. O app que está no ar <b>continua como estava</b> até você:</p>
<ol><li>aplicar as mudanças no projeto;</li>
${mudancas.some((m) => /^supabase\/migrations\//.test(m.arquivo)) ? '<li>rodar a nova migração no banco publicado;</li>' : ''}
<li>publicar o app de novo${lista.some((a) => a.voceFaz) ? ';' : '.'}</li>
${lista.filter((a) => a.voceFaz).map((a) => `<li>${h(a.voceFaz)}</li>`).join('')}</ol></article>` : ''}

${mudancas.length ? `<h2>O que muda no código</h2>
<article><ul>${mudancas.map((m) => `<li><code>${h(m.arquivo)}</code> ${h(m.tipo)}</li>`).join('')}</ul>
<details><summary>Ver linha por linha</summary><pre class="diff">${mascarar(diff)
    .split('\n')
    .map((l) => (/^\+(?!\+\+)/.test(l) ? `<span class="mais">${h(l)}</span>` : /^-(?!--)/.test(l) ? `<span class="menos">${h(l)}</span>` : h(l)))
    .join('\n')}</pre></details></article>` : ''}
</main></body></html>
`;
}
