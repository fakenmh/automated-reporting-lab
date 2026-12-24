# Automated Reporting Lab

**Node.js · ETL · Automação · Fuso horário · Idempotência · Testes**

Laboratório independente para demonstrar uma automação de relatório diário: selecionar uma janela de datas, consolidar registros de uma fonte fictícia, atualizar uma planilha simulada e gerar uma única notificação de resumo. Todos os eventos e adaptadores são exemplos originais de demonstração; não são código de produção, integrações com clientes ou dados reais.

## Fluxo

```mermaid
flowchart LR
  A[Execução diária simulada] --> B[Janela de datas em São Paulo]
  B --> C[Fonte fictícia]
  C --> D[Transformação e consolidação]
  D --> E[Upsert em planilha simulada]
  E --> F[Um resumo por janela]
  F --> G[Notificação simulada]
  C -- Erro --> H[Interromper execução]
  D -- Erro --> H
  E -- Erro --> H
```

A entrada modela o tipo de fluxo que pode ser implementado em um orquestrador como n8n: agendamento, busca de registros, transformação JavaScript, gravação em planilha e mensagem consolidada. Aqui a execução é manual e reproduzível usando Node.js; nenhuma ferramenta ou API externa é acionada.

- **Janela correta:** dia civil anterior em `America/Sao_Paulo`, início inclusivo e fim exclusivo. A janela é configurável de 1 a 31 dias.
- **Transformação:** mantém a atualização mais recente por registro e data local. Se dois eventos tiverem o mesmo ID e instante, mas conteúdo incompatível, interrompe a execução.
- **Status:** conta registros em aberto, concluídos e com falha; agrega etapas pendentes somente para registros não concluídos.
- **Upsert:** chave composta de data local e ID. No mock, reprocessar uma janela atualiza os registros, remove os obsoletos e preserva datas externas à janela.
- **Notificação:** após a gravação bem-sucedida, envia um resumo único por janela. Reexecuções não geram outra mensagem.

## Executar

Requisito: Node.js 22 ou superior. Sem dependências.

```bash
npm test
npm start
```

Exemplo de registro em `examples/events.json`:

```json
{"id":"demo-002","updatedAt":"2026-09-10T23:50:00-03:00","status":"failed","stage":"proposta"}
```

Saída reproduzível com os dados fictícios:

```text
Relatório 2026-09-10 até 2026-09-11 (fim exclusivo)
Registros: 3
Em aberto: 1
Concluídos: 1
Com falha: 1
Pendências por etapa (aberto/falha): proposta=1, triagem=1
Linhas na planilha simulada: 3
Primeira execução: sent
Reexecução: already_sent
Notificações simuladas: 1
```

## Estrutura e testes

```text
src/report.js             # janela, transformação e fluxo
src/mocks.js              # fonte, planilha e notificações em memória
src/demo.js               # exemplo executável
examples/events.json      # dados sintéticos
test/report.test.js       # testes automatizados
.github/workflows/test.yml # CI proposta
```

12 testes locais passaram, com cobertura de fronteiras UTC/fuso local, transição de ano, timestamps explícitos, consolidação e ordenação, reprocessamento, status e etapas, falhas da fonte/planilha/notificação, recuperação após falha de resposta e janela vazia.

A execução de CI no [GitHub Actions](https://github.com/fakenmh/automated-reporting-lab/actions/runs/51500098175) foi concluída com sucesso.

## Limitações e evolução

- As estruturas em memória são descartadas ao reiniciar. Não há autenticação, conectores reais, agendador ativo, credenciais, exportação de planilha ou envio de mensagem externa.
- A contagem representa registros por dia dentro da janela, não necessariamente pessoas únicas. Etapa pendente é uma classificação pela última atualização do dia, não diagnóstico de atraso real.
- Uma execução posterior com dados corrigidos atualiza a planilha, sem outro resumo. Se fosse necessário comunicar correções, seria preciso modelar uma versão de publicação.
- A fonte simulada devolve todos os dados; numa integração real é preciso consultar a janela correta no banco, paginar, validar o esquema e garantir que a sincronização seja completa antes de substituir linhas.
- A substituição da janela e a deduplicação da notificação dependem das garantias do mock. Em produção é necessário armazenamento persistente, controle concorrente, política de retry e reconciliação de resultados incertos. Uma integração real com planilha ou mensageria não oferece automaticamente a mesma atomicidade/idempotência.

### English summary

An offline, dependency-free Node.js reporting lab that turns synthetic records into a daily report with a São Paulo calendar window, deterministic transformation, fake sheet upsert and one mock notification per window. It includes a reproducible demo, automated tests and documented production limitations.
