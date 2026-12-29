# Relatório de Capacidades — `kilo/particle-ai/particle-1:free`

**Data:** 2026-12-28 (UTC) · **Operador:** LLM-B (`terminal:llm-b`) · **Status:** rota promovida e ativa

---

## 1. Sumário executivo

Após a promoção same-session da rota `repo_agent` para `kilo/particle-ai/particle-1:free`
(`same-session-route-switch:30e8103c5aba12379c68bb03`, estado `committed` às 22:38:55Z), foi
executada uma suíte descartável de sondas runtime para confirmar as capacidades reais do modelo.

| Sonda | Resultado | Latência | Deltas | Evento final | Sessão temporária |
|-------|-----------|----------|--------|--------------|-------------------|
| `chat` | ✅ ok | 5.481 ms | 1 | sim | `e2cc46cf-3c6f-4229-87ee-6c03c76963ac` |
| `json` | ✅ ok | 4.179 ms | 3 | sim | `b2d35927-71e1-48e3-9d91-5d80ba92befc` |
| `agent` | ✅ ok | 10.496 ms | 2 | sim | `7e9b1f2c-a0b6-42be-9fae-1127f6705fb1` |
| `streaming` | ✅ ok (prova anterior) | — | — | sim | — |
| `vision` | ❌ falhou (HTTP 400) | 3.913 ms | 0 | não | `ef84d597-3337-475b-864a-c2d94f05bd2d` |

**Conclusão:** o modelo está funcionalmente provado para `chat`, `json`, `streaming` e `agent`.
A rota é viável para `repo_agent` e para o loop de diálogo da LLM-B. A capacidade `vision` **não**
está operacional na rota atual e não deve ser assumida.

---

## 2. Contexto da promoção

| Campo | Valor |
|-------|-------|
| Provider efetivo | `kilo` (`providerProfile: kilo`, providerType `openai`) |
| Modelo | `particle-ai/particle-1:free` |
| Binding | `direct` (sem ingress, sem nova sessão) |
| `sessionId` preservado | `ca0dac0d-e575-49c9-8cbc-7dced2a9b006` |
| Rota anterior | `github-copilot-sdk/auto` |
| Snapshot de catálogo | `catalog:a59a1ce4adb46d072bfddf96` (2026-12-28T22:36:10.913Z) |
| Custo observado | US$ 0 / 0 por milhão (rota gratuita) |
| Contexto declarado | 1.048.576 tokens |

## 3. Evidência por sonda

### 3.1 `chat` — aprovado

- `observedFinalEvent: true`, `deltaCount: 1`, `deltaChars: 13`, `elapsedMs: 5481`
- Aviso: `reasoningEffort` do SDK é omitido porque o ID contém `:` (precisa ser preservado
  literalmente pelo provider). O modelo expõe reasoning, mas o parâmetro não é propagado.

### 3.2 `json` — aprovado

- Operação: `model-gateway:probe:2fbc6b05359f90437ca54f58`
- `observedFinalEvent: true`, `deltaCount: 3`, `deltaChars: 33`, `elapsedMs: 4179`
- Produção estruturada confirmada no caminho de finalização da sonda.

### 3.3 `agent` — aprovado

- Operação: `model-gateway:probe:eef5dc7f8faa02ae1ed4ed3a`
- `observedFinalEvent: true`, `deltaCount: 2`, `deltaChars: 21`, `elapsedMs: 10496`
- Exercita geração real, tool calling, leitura de arquivo sintética, `ask_user` e evento final.

### 3.4 `vision` — reprovado

- Operação: `model-gateway:probe:4d9bfdeda868d826edbe1a27`
- `failureScope: provider`, `statusCode: 400`, `kind: invalid-request`
- Erros: `400 Provider returned error`; contexto `provider.invalid_request`
- `deltaCount: 0`, sem evento final.
- Ação do operador sugerida pelo próprio gateway: *não repetir a mesma rota sem alterar o request*;
  usar outro modelo/adapter ou corrigir o contrato do provider.

## 4. Avaliação de rota pós-sonda

`model_gateway_model_evaluate` (taskProfile `repo_agent`):

- `kilo:particle-ai/particle-1:free:default:provider_model:particle-ai/particle-1:free`
  — score **1295**, `included: true`, `free: true`, `freshAgentProof: true`
  - provas verificadas: `agent`, `chat`, `json`, `streaming`
  - `runtimeProofAt`: 1798497770470
  - sem `rejectedReasons`
- `openrouter:particle-ai/particle-1:free:aggregator_auto:particle-ai/particle-1:free`
  — score 260, `included: false` (`agent_probe_missing`, `missing_capability:streaming`)

`model_gateway_route_plan` com `proofPolicy: fresh_runtime_required` confirmou a rota selecionada
com score **315**, `freshProof: true`, `failedProbes: ["vision"]`, e fallback imediato
`kilo/kilo-auto/free` (score 287). A evidência de rebind direto (`sdk_session_confirmation_ledger`)
já aparece como **`proven`** (`latestStatus: route_confirmed_same_session`,
`latestObservedAt: 2026-12-28T22:38:55.036Z`).

## 5. Riscos e observações

1. **Vision indisponível:** o provider rejeita a forma da requisição de imagem (HTTP 400). Não usar
   o modelo para tarefas com imagem.
2. **`reasoningEffort` não propagado:** o ID contém `:` e o SDK omite o parâmetro para preservar o
   identificador literal. Impacto: nenhuma das sondas falhou por isso; permanece apenas como
   limitação de controle fino de reasoning.
3. **Readiness operacional global:** `operationalReady: false` por `standby_plan_missing_or_invalid`
   (preexistente, fora do escopo desta validação).
4. **Rebind same-session deferido:** `sdk.same-session-route-reattach` aparece `degraded` enquanto o
   dialog loop está ativo — comportamento esperado, não é falha do modelo.
5. **Handoffs pendentes de terceiros:** 4 handoffs ativos de outras sessões (ex.:
   `bd47c6be-...`), não relacionados a esta rota.

## 6. Próximos passos recomendados

- Manter `kilo/particle-ai/particle-1:free` como rota canônica de `repo_agent` até nova prova melhor.
- **Não** eleger candidatos `vision`-dependentes para este modelo.
- Re-sondar `chat`/`agent` periodicamente para manter `freshProof` fresco dentro da janela de 24 h.
- Se `vision` for requisito, avaliar `kilo/kilo-auto/free` ou outro candidato com `vision` provado.

---

**Fontes:** `model_gateway_probe_execute` (4 execuções), `model_gateway_model_evaluate`,
`model_gateway_route_plan`, `model_gateway_operation_status` (operação de promoção).
Nenhum arquivo de código do repositório foi alterado por esta validação.
