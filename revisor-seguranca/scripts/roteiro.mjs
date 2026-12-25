// Os 30 itens do roteiro de revisão, na numeração usada pelo roteiro.
export const ITENS = [
  ['1', 'Segurança só na tela'], ['2', 'Não verifica o dono dos dados'], ['3', 'Admin e comum sem separação'],
  ['4', 'Usuário altera o que não devia'], ['5', 'Sessão e token inseguros'], ['6', 'Recuperação de senha fraca'],
  ['7', 'Login sem limite de tentativas'], ['8', 'Chave secreta no navegador'], ['9', 'Senhas no código'],
  ['10', 'Banco ou armazenamento público'], ['11', 'Senha mal guardada'], ['12', 'API devolve dados demais'],
  ['13', 'Backup ou configuração exposta'], ['14', 'SQL Injection'], ['15', 'XSS'], ['16', 'CSRF'],
  ['17', 'Comando no servidor'], ['18', 'Upload sem validação'], ['19', 'Path Traversal'], ['20', 'SSRF'],
  ['21', 'CORS aberto'], ['22', 'Webhook sem conferir assinatura'], ['23', 'API sem limite de uso'],
  ['24', 'Modo de desenvolvimento publicado'], ['25', 'Biblioteca vulnerável, inventada ou maliciosa'],
  ['26', 'Script de instalação de pacote'], ['27', 'Versões soltas'], ['28', 'Segredo exposto a colaborador externo'],
  ['31', 'Comando que roda sozinho'], ['37', 'Script de outro site sem verificação']
];
// O que a IA pode afirmar sozinha. "Comprovado" só vem de teste.
export const ESTADOS_DA_IA = ['nada encontrado', 'não se aplica', 'não verificado', 'suspeito'];

/** Estado final de cada item: o que o teste mostrou vence o que a IA escreveu. */
export function estadoDosItens(dados, antes, depois) {
  const porId = Object.fromEntries(dados.achados.map((a) => [a.id, a]));
  const libs = (depois || antes).bibliotecas;
  return ITENS.map(([id, nome]) => {
    const r = (dados.roteiro || []).find((x) => String(x.item) === id) || {};
    const ligados = (r.achados || []).map((x) => porId[x]).filter(Boolean);
    const de = (a, fase) => fase?.achados[a.id]?.resultado;
    let estado = r.estado || 'não verificado';
    let classe = estado === 'suspeito' ? 'aberta' : 'neutro';
    const falhas = ligados.filter((a) => !a.defesa && de(a, antes) === 'sim');
    const defesas = ligados.filter((a) => a.defesa);
    if (falhas.length) {
      const resolvidas = depois && falhas.every((a) => de(a, depois) === 'nao');
      const viaTeste = falhas.some((a) => !a.arquivos);
      [estado, classe] = resolvidas
        ? ['corrigido e confirmado', 'ok']
        : [viaTeste ? 'comprovado' : 'visível no código', 'aberta'];
    } else if (defesas.length && defesas.every((a) => de(a, antes) === 'nao')) {
      [estado, classe] = ['protegido no teste', 'ok'];
    } else if (estado === 'nada encontrado' || estado === 'não se aplica') {
      // Verde fica para o que foi testado; "procurei e não achei" usa a cor normal.
      classe = '';
    }
    if (id === '25' && libs && !libs.erro) {
      if (libs.semBibliotecas) [estado, classe] = ['não se aplica', ''];
      else if (libs.falhas.length) [estado, classe] = [`${libs.falhas.length} biblioteca(s) com falha conhecida`, 'aberta'];
      else if (estado !== 'suspeito') [estado, classe] = ['nada encontrado na base OSV', ''];
    }
    return { id, nome, estado, classe, nota: r.nota || '' };
  });
}
