// Os 10 itens da pesquisa de ataques. Parte se vê nos arquivos; parte depende de
// como a pessoa trabalha e vira pergunta. Nenhum valor de configuração é mostrado.
import fs from 'node:fs';
import path from 'node:path';

export const ITENS_EXTRAS = [
  ['29', 'Token com permissão demais', 'verificar'],
  ['30', 'Agente de IA com terminal sem restrição', 'verificar'],
  ['32', 'App que usa IA sem proteção contra instruções escondidas', 'verificar'],
  ['33', 'Agente de IA lendo conteúdo de fora com acesso a segredos', 'verificar'],
  ['34', 'Servidor pode acessar qualquer endereço da internet', 'perguntar'],
  ['35', 'Chave não cancelada depois de suspeita de vazamento', 'socorro'],
  ['36', 'Publicar direto do computador', 'perguntar'],
  ['38', 'Desenvolvimento, teste e produção misturados', 'verificar'],
  ['39', 'Mudança de fora aceita sem revisão', 'perguntar'],
  ['40', 'Ferramentas externas e MCP com acesso amplo', 'verificar']
];

const PERGUNTAS = {
  '34': 'O servidor do app consegue acessar qualquer site da internet? Se uma biblioteca for adulterada, ela poderá mandar dados para fora. Na hospedagem, dá para limitar as saídas aos serviços que o app usa.',
  '35': 'Se uma chave vazar, o passo a passo de socorro da central de alertas mostra como cancelar e criar outra.',
  '36': 'Você publica o app a partir do seu computador? Se ele for infectado, o que vai para o ar também vai. O mais seguro é publicar pelo GitHub, com a mudança revisada.',
  '39': 'Alguém pode mandar mudanças para a branch principal sem revisão? No GitHub, a proteção da branch exige aprovação antes de entrar.'
};

// Arquivos de agente costumam ficar fora do Git; estes são lidos do original, só para procurar sinais.
const CONFIG_AGENTES = ['.claude/settings.json', '.claude/settings.local.json', '.mcp.json', '.cursor/mcp.json',
  '.vscode/mcp.json', '.codex/config.toml', '.gemini/settings.json'];
const IGNORAR = new Set(['node_modules', '.git', 'dist', 'build', '.next']);

function arquivos(raiz, filtro) {
  if (!fs.existsSync(raiz)) return [];
  const saida = [];
  for (const e of fs.readdirSync(raiz, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const completo = path.join(e.parentPath, e.name);
    const rel = path.relative(raiz, completo).replaceAll('\\', '/');
    if (rel.split('/').some((p) => IGNORAR.has(p))) continue;
    if (filtro(rel)) saida.push(rel);
  }
  return saida;
}
const ler = (raiz, rel) => {
  try {
    return fs.readFileSync(path.join(raiz, rel), 'utf8');
  } catch {
    return '';
  }
};
const json = (texto) => {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
};

export function verificarExtras(copia, original) {
  const achar = Object.fromEntries(ITENS_EXTRAS.map(([id]) => [id, []]));
  const anotar = (id, arquivo, regra) => achar[id].push({ arquivo, regra });

  // 29 e 33: automações do GitHub.
  for (const rel of arquivos(copia, (r) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(r))) {
    const t = ler(copia, rel);
    if (/^\s*permissions:\s*write-all/m.test(t)) anotar('29', rel, 'permissions: write-all');
    else if (!/^\s*permissions:/m.test(t)) anotar('29', rel, 'sem "permissions": usa o padrão do repositório, que pode permitir escrita');
    const gatilhoDeFora = /\b(issue_comment|issues|pull_request_target|discussion_comment|pull_request_review_comment)\b/.test(t);
    const agente = /uses:\s*(anthropics\/claude-code-action|openai\/codex-action|google-github-actions\/run-gemini-cli|[\w-]+\/[\w-]*(claude|codex|gemini|copilot|gpt)[\w-]*)@/i.test(t);
    if (gatilhoDeFora && agente) anotar('33', rel, 'agente de IA disparado por issue, comentário ou PR de fora');
  }

  // 30 e 40: configuração dos agentes de IA (original e cópia).
  const vistos = new Set();
  for (const raiz of [original, copia]) {
    for (const rel of CONFIG_AGENTES) {
      if (vistos.has(rel)) continue;
      const t = ler(raiz, rel);
      if (!t) continue;
      vistos.add(rel);
      const d = json(t);
      if (rel.startsWith('.claude/settings')) {
        const libera = d?.permissions?.allow || [];
        if (libera.some((x) => /^Bash(\(\*(:\*)?\))?$/.test(String(x)))) anotar('30', rel, 'libera qualquer comando no terminal');
        if (d?.permissions?.defaultMode === 'bypassPermissions') anotar('30', rel, 'pula todas as confirmações');
      }
      if (rel === '.codex/config.toml') {
        if (/approval_policy\s*=\s*"never"/.test(t)) anotar('30', rel, 'nunca pede aprovação');
        if (/sandbox_mode\s*=\s*"danger-full-access"/.test(t)) anotar('30', rel, 'sem isolamento');
      }
      if (rel === '.gemini/settings.json' && (d?.autoAccept === true || /"yolo"/i.test(t))) anotar('30', rel, 'aceita tudo sozinho');
      if (/mcp\.json$/.test(rel)) {
        for (const [nome, s] of Object.entries(d?.mcpServers || d?.servers || {})) {
          const linha = [s.command, ...(s.args || []), s.url || ''].join(' ');
          if (/supabase/i.test(linha) && !/--read-only|read_only=true/i.test(linha)) anotar('40', rel, `servidor "${nome}" do Supabase sem modo somente leitura`);
          const valores = [...Object.values(s.env || {}), ...Object.values(s.headers || {})].map(String);
          if (valores.some((v) => v.length >= 16 && !/^\$\{?[A-Z_]+\}?$/.test(v) && !/^Bearer \$\{?[A-Z_]+\}?$/.test(v))) {
            anotar('40', rel, `servidor "${nome}" com credencial escrita no arquivo`);
          }
        }
      }
    }
  }
  for (const rel of arquivos(copia, (r) => /(^|\/)package\.json$|\.(sh|ps1|cmd)$|^Makefile$/.test(r))) {
    if (/--dangerously-skip-permissions|--dangerously-bypass-approvals-and-sandbox|--yolo\b/.test(ler(copia, rel))) anotar('30', rel, 'roda agente sem confirmações');
  }

  // 32: onde o app chama uma IA. Só a revisão decide se o texto do usuário está protegido.
  const usaIA = arquivos(copia, (r) => /\.(m?[jt]sx?|py)$/.test(r) && !/(^|\/)(tests?|__tests__)\//.test(r))
    .filter((rel) => /api\.openai\.com|from ['"]openai['"]|@anthropic-ai\/sdk|api\.anthropic\.com|generativelanguage\.googleapis|@google\/genai|ollama|langchain/.test(ler(copia, rel)));
  usaIA.forEach((rel) => anotar('32', rel, 'chama uma IA'));

  // 36: scripts que publicam o app.
  for (const rel of arquivos(copia, (r) => /(^|\/)package\.json$/.test(r))) {
    for (const [nome, cmd] of Object.entries(json(ler(copia, rel))?.scripts || {})) {
      if (/vercel\b.*--prod|netlify\s+deploy.*--prod|firebase\s+deploy|supabase\s+db\s+push|fly\s+deploy|railway\s+up|wrangler\s+(deploy|publish)/.test(cmd)) {
        anotar('36', rel, `script "${nome}" publica o app`);
      }
    }
  }

  // 38: contas e senhas de teste dentro das migrações vão para o banco publicado.
  for (const rel of arquivos(copia, (r) => /^supabase\/migrations\/[^/]+\.sql$/.test(r))) {
    if (/insert\s+into[^;]*\b(senha|password|pass_hash)\b/is.test(ler(copia, rel))) anotar('38', rel, 'migração cria contas com senha');
  }

  const itens = ITENS_EXTRAS.map(([id, nome, tipo]) => {
    const onde = achar[id];
    let estado;
    if (tipo === 'socorro') estado = 'passo do socorro';
    else if (id === '32') estado = onde.length ? 'revisar com a IA' : 'não se aplica';
    else if (onde.length) estado = 'visível no código';
    else estado = tipo === 'perguntar' ? 'pergunta para você' : 'nada encontrado';
    return { id, nome, tipo, estado, onde, pergunta: PERGUNTAS[id] };
  });
  return { itens, configs: [...vistos].sort() };
}
