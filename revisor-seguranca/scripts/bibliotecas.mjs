// Consulta as bibliotecas do projeto na base pública OSV (osv.dev). Só nomes e
// versões das bibliotecas saem da máquina; o código do projeto não.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const IMAGEM = 'revisor-seguranca-bibliotecas';
const AQUI = path.join(import.meta.dirname, 'ambiente', 'bibliotecas');

export function verificarBibliotecas(pasta) {
  const montar = spawnSync('docker', ['build', '-q', '-t', IMAGEM, AQUI], { encoding: 'utf8' });
  if (montar.status !== 0) return { erro: `Não consegui preparar o OSV-Scanner: ${montar.stderr.slice(-300)}` };
  const r = spawnSync('docker', ['run', '--rm', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--memory', '1g', '-e', 'HOME=/tmp', '-v', `${path.resolve(pasta)}:/src:ro`, IMAGEM],
    { encoding: 'utf8', maxBuffer: 100e6, timeout: 300_000 });
  const saida = r.stdout || '';
  const gerado = /LOCKFILE_GERADO=sim/.test(saida);
  const codigo = Number(saida.match(/SAIDA_OSV=(\d+)/)?.[1] ?? -1);
  const inicio = saida.indexOf('{');
  const fim = saida.lastIndexOf('}');
  if (codigo === 0 && inicio < 0) return { semBibliotecas: true, gerado };
  // 0: nada encontrado; 1: há falhas conhecidas; 128: o projeto não tem bibliotecas para consultar.
  if (codigo === 128) return { semBibliotecas: true, gerado };
  if (![0, 1].includes(codigo) || inicio < 0) return { erro: `O OSV-Scanner não respondeu (código ${codigo}). Sem internet?` };
  const dados = JSON.parse(saida.slice(inicio, fim + 1));
  const pacotes = new Map();
  const total = Number(saida.match(/PACOTES=(\d+)/)?.[1] ?? 0);
  for (const fonte of dados.results || []) {
    for (const p of fonte.packages || []) {
      if (!p.vulnerabilities?.length) continue;
      const chave = `${p.package.name}@${p.package.version}`;
      const corrigida = new Set();
      for (const v of p.vulnerabilities) {
        for (const a of v.affected || []) {
          if (a.package?.name !== p.package.name) continue;
          for (const faixa of a.ranges || []) for (const e of faixa.events || []) if (e.fixed) corrigida.add(e.fixed);
        }
      }
      const gravidade = (p.groups || []).map((g) => Number(g.max_severity)).filter((n) => n >= 0);
      pacotes.set(chave, {
        nome: p.package.name,
        versao: p.package.version,
        ids: p.vulnerabilities.map((v) => v.id),
        resumo: p.vulnerabilities.map((v) => v.summary).filter(Boolean).slice(0, 3),
        nota: gravidade.length ? Math.max(...gravidade) : null,
        corrigidaEm: [...corrigida].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).slice(-1)[0] ?? null
      });
    }
  }
  return { gerado, total, falhas: [...pacotes.values()].sort((a, b) => (b.nota ?? 0) - (a.nota ?? 0)) };
}
