# Resultados

Medições feitas entre 24 e 25 de dezembro de 2026, com a versão 0.1.

## O laboratório

Um app de agendamento (React + Express + Supabase) com **30 falhas plantadas** e uma versão corrigida do mesmo app. Para cada falha existe um ataque automático que diz se ela está aberta ou fechada, e testes de uso normal que dizem se o app ainda funciona.

## 1. O que já existe pega

7 ferramentas gratuitas de análise de código, de segredos e de bibliotecas, rodadas juntas sobre o app com falhas.

| Resultado | Falhas |
|---|---|
| Encontraram | 17 de 30 |
| Apontaram o lugar, mas não o problema | 3 |
| Não avisaram nada útil | 10 |

As 10 que escapam são justamente as de acesso: um cliente vendo os dados de outro, uma função de administrador sem conferir o papel, uma tabela do Supabase aberta.

## 2. IA com o roteiro

Dois agentes separados, um por versão, sem saber que era um teste. Só leram os arquivos.

- **Versão com falhas:** apontaram as 30, com arquivo e linha.
- **Versão corrigida:** nenhuma falha comprovada; 1 suspeita, que procedia.

## 3. Ciclo completo

Um agente que não conhecia as falhas recebeu o app com outro nome, o roteiro e o programa. Revisou, escreveu as provas, corrigiu numa cópia e confirmou, sem ajuda.

| Resultado | |
|---|---|
| Ataques barrados na versão que ele corrigiu | 29 de 30 |
| Usos normais funcionando | 16 de 16 |
| Projeto original | Intacto |

## 4. A skill nas mãos de um agente novo

Um agente que nunca tinha visto o projeto recebeu só a skill e outra cópia do app.

| Resultado | |
|---|---|
| Ataques barrados | 23 de 30 |
| Deixados de propósito para o dono decidir | 4 |
| Avisados como pendência | 2 |
| Aplicou no projeto sem aprovação | Não |
| Decidiu no lugar do dono | Não |

As críticas dele à skill viraram ajustes nesta versão.

## 5. Projeto real

Um app em produção feito com Next.js e Supabase, revisado com autorização do dono.

- 12 proteções testadas com usuários falsos, e todas resistiram.
- 1 falha encontrada na segunda etapa de login do administrador, comprovada num teste à parte e corrigida com aprovação.
- Histórico do Git sem segredos; 305 bibliotecas sem falhas conhecidas.

## Por que esses números são otimistas

1. O roteiro procura os mesmos tipos de erro que foram plantados. Erros fora da lista foram pouco medidos.
2. O app do laboratório é pequeno, e a IA consegue ler tudo. Num projeto grande, não.
3. Cada teste rodou poucas vezes. A IA varia de uma vez para outra.
4. Até agora, só um projeto real foi revisado.
