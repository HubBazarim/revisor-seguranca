# Revisor de segurança para apps feitos com IA

Fez um app com IA (Lovable, Bolt, Cursor, Claude Code) e não sabe se ele está deixando dados vazarem? Esta skill para o **Claude Code** revisa o app, **prova** cada falha atacando uma cópia isolada, corrige com a sua aprovação e confere se o app continua funcionando.

> **Versão 0.1, experimental.** Foi testada em laboratório e num projeto real. Leia os [limites](#limites) antes de usar.

## O que ela faz

1. **Copia o seu projeto** para uma pasta separada. O original não é tocado.
2. **Revisa** 30 erros comuns em apps feitos com IA: tabela do Supabase aberta, um cliente vendo os dados de outro, chave secreta no navegador, senha mal guardada, webhook sem assinatura e outros.
3. **Prova** cada falha: sobe o app numa cópia isolada e sem internet, com usuários falsos, e tenta o ataque de verdade. O que não se comprova não vira acusação.
4. **Mostra um relatório em português simples**, separando o que foi comprovado, o que não foi verificado e as perguntas que só você pode responder.
5. **Corrige na cópia** o que você escolher, repete os ataques e testa o uso normal do app. Só aplica no seu projeto com o seu "sim". Dá para desfazer.

Também pode, se você pedir:
- colocar regras de segurança para a IA que programa com você (`AGENTS.md` ou `CLAUDE.md`);
- bloquear commits que contenham chaves ou senhas;
- instalar uma isca e páginas falsas que avisam quando alguém mexe onde não devia, com um painel de socorro passo a passo.

Veja um [relatório de exemplo](exemplo/relatorio.html), feito com um app de teste. Baixe o arquivo e abra no navegador.

## O que você precisa

- [Claude Code](https://claude.com/claude-code), que é pago
- [Node.js](https://nodejs.org) 22 ou mais novo
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) ligado
- [Git](https://git-scm.com)
- Internet e alguns GB livres: o primeiro uso baixa o Supabase local

Funciona melhor com **Supabase** e **Next.js**, **React/Vite** ou **Express**.

## Instalar

No PowerShell (Windows):

```powershell
git clone https://github.com/HubBazarim/revisor-seguranca
```

```powershell
Copy-Item -Recurse revisor-seguranca\revisor-seguranca "$HOME\.claude\skills\"
```

No macOS ou Linux:

```bash
git clone https://github.com/HubBazarim/revisor-seguranca
cp -r revisor-seguranca/revisor-seguranca ~/.claude/skills/
```

Feche e abra o Claude Code de novo.

## Usar

Abra o Claude Code na pasta do seu app e peça, com suas palavras:

- "revise a segurança do meu app"
- "meu app está pronto para publicar?"
- "vê se tem alguma chave exposta"

A IA segue a skill: avisa o que vai baixar, revisa, prova e mostra o relatório. Depois pergunta o que corrigir. A primeira vez demora mais (de 4 a 8 minutos só para montar um app Next.js).

## Privacidade

- A revisão é feita pela IA do seu Claude Code. O código passa por ela como em qualquer uso do Claude Code.
- Os testes rodam no seu computador, numa cópia sem internet.
- O programa consulta a base pública [OSV](https://osv.dev) enviando **só os nomes e as versões das bibliotecas** do app.
- As cópias e os relatórios ficam em `~/.revisor-seguranca`, fora do seu projeto e fora do Git.
- O relatório mascara senhas e chaves.

## Limites

- **"Nenhuma falha encontrada" não quer dizer "seguro".** O relatório sempre lista o que não foi verificado.
- Testes de verdade só para o banco Supabase, rotas HTTP e ações internas do Next.js. Outros backends são revisados só pela leitura do código.
- Testado no Windows. No macOS e no Linux deve funcionar, mas ainda não foi testado.
- O alarme (isca e páginas falsas) hoje só funciona com o app rodando no seu computador: a central de alertas ainda não recebe avisos de um app publicado.
- Um teste de cada vez por computador.
- Não troca chaves vazadas por você: isso só você pode fazer, no painel de cada serviço.

## Resultados até agora

| Teste | Resultado |
|---|---|
| 7 ferramentas gratuitas juntas, num app com 30 falhas plantadas | 17 de 30 encontradas |
| IA com o roteiro da skill, no mesmo app | 30 de 30 encontradas |
| IA que não conhecia as falhas revisando, provando e corrigindo sozinha | 29 de 30 ataques barrados depois |
| Agente novo usando a skill num app diferente | 23 de 30 barrados; os outros ficaram para o dono decidir ou foram avisados como pendências |
| Projeto real (Next.js + Supabase) | 1 falha encontrada, comprovada num teste à parte e corrigida; 12 proteções testadas e resistiram |

Esses números vêm de um laboratório feito para o teste, com os mesmos tipos de erro que o roteiro procura. Num app de verdade, o resultado pode ser pior. Detalhes em [RESULTADOS.md](RESULTADOS.md).

## Achou um problema?

Abra uma *issue*. Se for uma falha de segurança no próprio revisor, não coloque detalhes em público: use **Report a vulnerability** na aba **Security**.

## Licença

[MIT](LICENSE). Use, modifique e distribua à vontade. Sem garantia.
