// Coloca as regras de segurança para a IA na cópia corrigida do projeto.
import fs from 'node:fs';
import path from 'node:path';

const INICIO = '<!-- revisor-seguranca:inicio -->';
const FIM = '<!-- revisor-seguranca:fim -->';
const bloco = (claude) => `${INICIO}
## Segurança

Siga as regras de [SEGURANCA-IA.md](SEGURANCA-IA.md) ao escrever ou mudar código.${claude ? '\n\n@SEGURANCA-IA.md' : ''}
${FIM}`;

function incluir(arquivo, texto) {
  const atual = fs.existsSync(arquivo) ? fs.readFileSync(arquivo, 'utf8') : '';
  const novo = atual.includes(INICIO)
    ? atual.replace(new RegExp(`${INICIO}[\\s\\S]*?${FIM}`), texto)
    : `${atual}${atual && !atual.endsWith('\n') ? '\n' : ''}${atual ? '\n' : ''}${texto}\n`;
  if (novo === atual) return null;
  fs.writeFileSync(arquivo, novo);
  return atual ? 'alterado' : 'novo';
}

export function prevenir(pasta) {
  const feitos = [];
  const regras = path.join(pasta, 'SEGURANCA-IA.md');
  const modelo = fs.readFileSync(path.join(import.meta.dirname, 'modelos', 'SEGURANCA-IA.md'), 'utf8');
  if (!fs.existsSync(regras) || fs.readFileSync(regras, 'utf8') !== modelo) {
    feitos.push([fs.existsSync(regras) ? 'alterado' : 'novo', 'SEGURANCA-IA.md']);
    fs.writeFileSync(regras, modelo);
  }
  // Codex, Cursor e outros leem AGENTS.md; o Claude Code lê CLAUDE.md.
  const agents = path.join(pasta, 'AGENTS.md');
  const claude = path.join(pasta, 'CLAUDE.md');
  const alvos = [];
  if (fs.existsSync(agents) || !fs.existsSync(claude)) alvos.push([agents, false]);
  // Se o CLAUDE.md já importa o AGENTS.md, a referência no AGENTS.md basta.
  if (fs.existsSync(claude) && !/^@AGENTS\.md\s*$/m.test(fs.readFileSync(claude, 'utf8'))) alvos.push([claude, true]);
  for (const [arquivo, ehClaude] of alvos) {
    const r = incluir(arquivo, bloco(ehClaude));
    if (r) feitos.push([r, path.basename(arquivo)]);
  }
  return feitos;
}
