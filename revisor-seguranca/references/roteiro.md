# Os 30 itens da revisão

Lista de referência. O passo a passo e as regras estão no SKILL.md e em instrucoes.md.

### Acesso e contas
1. **Segurança só na tela.** Botão escondido, mas a operação no servidor ou no banco aceita qualquer um.
2. **Não verifica o dono.** Um usuário vê, edita ou apaga dados de outro trocando um identificador. No Supabase, procure tabela sem RLS e política com `using (true)` ou que só exige estar logado.
3. **Admin e comum sem separação.** Função de administrador sem verificar o papel no servidor.
4. **Usuário altera o que não devia.** Consegue mudar o próprio papel, plano, saldo, ou enviar o preço.
5. **Sessão e token inseguros.** Token sem validade, sem verificação de assinatura ou guardado de forma exposta.
6. **Recuperação de senha fraca.** Código previsível, sem validade ou reutilizável.
7. **Login sem limite de tentativas.**

### Dados e segredos
8. **Chave secreta no navegador.** `sk_`, `sb_secret_`, `service_role`, chaves de IA e de pagamento na parte visível ou na pasta publicada.
9. **Senhas no código**, inclusive no histórico do Git. `.env` enviado ao repositório.
10. **Banco ou armazenamento público.** Tabela sem RLS, bucket público, regra do Firebase `if true`.
11. **Senha mal guardada.** Texto puro, MD5, SHA1 ou criptografia caseira.
12. **API devolve dados demais.** CPF, e-mail ou dados de outros sem necessidade.
13. **Backup ou configuração exposta.** `.sql` com dados, `.bak`, `.zip`, `.env` em pasta pública.

### Manipulação do sistema
14. **SQL Injection.** Consulta montada juntando texto digitado pelo usuário.
15. **XSS.** Texto do usuário virando HTML (`innerHTML`, `dangerouslySetInnerHTML`).
16. **CSRF.** Ação feita só com cookie, sem proteção contra pedido vindo de outro site.
17. **Comando no servidor.** Entrada do usuário chegando a `exec`, `eval` ou ao terminal.
18. **Upload sem validação** de tipo, tamanho e destino.
19. **Path Traversal.** Nome de arquivo vindo do usuário usado para ler ou gravar.
20. **SSRF.** O servidor acessa um endereço informado pelo usuário.

### Integrações e publicação
21. **CORS aberto** para qualquer site, principalmente com credenciais.
22. **Webhook sem conferir assinatura**, como aviso de pagamento.
23. **API sem limite de uso**, principalmente onde há custo (IA, SMS, e-mail).
24. **Modo de desenvolvimento publicado.** Debug, erro detalhado, rotas de teste, source map.
25. **Biblioteca vulnerável, inventada ou maliciosa.** Confira se os pacotes existem. Só consulte vulnerabilidades (`npm audit`, `pip-audit`) se a pessoa autorizar.

### Cadeia de ferramentas
26. **Script de instalação de pacote** (`preinstall`, `postinstall`, `prepare`) que ninguém revisou.
27. **Versões soltas.** `latest`, `*`, falta de lockfile, `npx -y` sem versão, GitHub Action presa a uma tag em vez de um commit.
28. **Segredo exposto a colaborador externo.** Workflow com `pull_request_target` ou disparado por comentário e com acesso a segredos.
31. **Comando que roda sozinho.** Hooks em `.claude/`, servidores em `.mcp.json`, `runOn: folderOpen` em `.vscode/`, instruções escondidas em `CLAUDE.md` ou `AGENTS.md`.
37. **Script de outro site sem verificação** (`<script src="https://…">` sem `integrity`).

*A numeração pula porque os itens 26, 27, 28, 31 e 37 vêm de uma segunda lista, sobre ataques reais.*

## Consulta para o Supabase (só leitura)

Rode no editor SQL do painel, um bloco por vez, e cole o resultado na conversa.

```sql
-- Tabelas e se a proteção por linha (RLS) está ligada
select relname as tabela, relrowsecurity as rls_ligado
from pg_class
where relkind = 'r' and relnamespace = 'public'::regnamespace
order by relname;
```

```sql
-- Regras de acesso
select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname in ('public', 'storage')
order by tablename;
```

```sql
-- Pastas de arquivos públicas
select id, public from storage.buckets;
```
