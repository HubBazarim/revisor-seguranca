// Onde o programa guarda áreas de trabalho e dados da central: fora da pasta dele,
// para que atualizar o programa (ou a skill) não apague nada.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PASTA_DADOS = process.env.REVISOR_DADOS || path.join(os.homedir(), '.revisor-seguranca');
export const PASTA_TRABALHO = path.join(PASTA_DADOS, 'trabalho');
export const PASTA_CENTRAL = path.join(PASTA_DADOS, 'central');

// Tem senhas de teste e cópias de projetos: nunca pode entrar num commit, nem se ficar dentro de um repositório.
fs.mkdirSync(PASTA_DADOS, { recursive: true });
const ignorar = path.join(PASTA_DADOS, '.gitignore');
if (!fs.existsSync(ignorar)) fs.writeFileSync(ignorar, '*\n');
