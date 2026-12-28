# LLM-B / Model Gateway — experiência de seleção de rota, evidências e roadmap

**Projeto**: `chatgpt-docker-puppeteer`
**Escopo**: seleção BYOK para `repo_agent`, probes descartáveis e possibilidade de troca same-session
**Data da rodada**: 2026-12-28
**Classe**: evidência operacional datada + roadmap de melhoria; não substitui os contratos do código
**Decisão de seleção**: `quality_first`, prova `agent` fresca até 24 h, preservação da sessão SDK
**Estado da troca**: **COMPROMETIDA E CONFIRMADA** — `kilo-code/kilo-auto/free` ativo na sessão `43de7008-ae1c-4a1f-a31f-440756aa980c` (veja seção 9). Streaming **não certificada** para `repo_agent` (exceção consciente do usuário).

> Este documento registra fatos observados nesta sessão, separa-os de hipóteses e prepara trabalho futuro. Não contém credenciais. Não houve leitura nem alteração de `.env`, mudança de perfil, edição de código, commit ou push neste fluxo.

## 1. Resultado executivo

A primeira seleção global depois da atualização seletiva do catálogo apontou `gemini/gemini-2.5-flash-native-audio` como melhor candidata por metadata para `repo_agent` (`score=295`), mas sem prova funcional fresca. O provider Gemini já havia recusado uma probe anterior com HTTP 400 por chave inválida/ausente; por isso não foi repetida a mesma configuração em outro modelo Gemini.

A única candidata testada nesta rodada que completou uma probe `agent` foi `kilo/kilo-auto/free`: status `ok`, 12,136 ms, três deltas e evento final observado. A evidência foi persistida. Isso **não** certifica a rota para o perfil `repo_agent`: a avaliação de modelo registra `agent_probe_verified` e `runtime_probe_verified:agent`, mas também `included=false` e `rejectedReasons=["missing_capability:streaming"]`. Uma probe explícita `streaming` foi bloqueada no plano porque o catálogo só anuncia `chat` e `agent` para essa rota.

A seleção global e a seleção restrita a Kilo continuaram retornando `probe_required`, sem `switch_recommended`. O plano fresh-runtime do perfil também ficou `blocked`, porque a rota continuava excluída por `missing_capability:streaming`. Isso não apaga a prova positiva de `agent`, mas impede chamá-la de rota plenamente certificada para `repo_agent`.

O ledger same-session revela duas operações committed no mesmo dia: às 15:28Z, `github-copilot-sdk/gpt-4.1` foi ligado a `kilo-code/kilo-auto/free` e verificado na mesma sessão (`same-session-route-switch:0f8cfb6c42ecc5d6628f4e42`); às 15:54Z, Kilo foi substituído por `github-copilot-sdk:auto`, também verificado na mesma sessão (`same-session-route-switch:7deffa2daa0f92e9a90f373f`). Ambas ocorreram antes da probe Kilo fresca das 16:36Z desta rodada. O motivo do retorno a Auto não está estabelecido. Portanto, a promoção Kilo pós-probe fresca ainda não ocorreu; a rota viva permanece Auto. A limitação de streaming deve permanecer visível e não ser reinterpretada como capacidade certificada.

No overview observado às 16:46Z, `sdk.same-session-route-reattach` estava degradado porque o dialog loop permanecia ativo; uma nova troca não poderia ser imediata e poderia ser diferida até o limite do turno. Isso é o estado do runtime, não uma falha de reattach: as duas operações históricas citadas acima foram verificadas como committed. Após o fechamento da evidência deste relatório, o novo apply confirmou precisamente esse comportamento: `accepted_for_turn_boundary`, sem tentativa de mutação, com continuação automática armada para `dialog.turn_end` e autorização válida até 16:59:31Z.

## 2. Protocolo e escopo da investigação

- Perfil funcional: `repo_agent`, correspondente ao trabalho da LLM-B no repositório.
- Objetivo de ranking: `quality_first`; custo não reduziu silenciosamente o ranking.
- Prova exigida: probe descartável `agent`, com janela de frescor de 24 horas. Uma rota listada ou elegível não foi tratada como funcional sem prova.
- Continuidade: qualquer promoção deve preservar o mesmo `sessionId`; não foi permitido fallback para uma nova sessão.
- Para cada probe executada (aplicada), o workflow foi recalculado antes de nova candidata ou promoção.
- A atualização de catálogo desta rodada foi limitada a fontes públicas explicitamente selecionadas. Fontes autenticadas e daemon local não foram chamadas.
- Os resultados são observações datadas; não provam que o provider continuará disponível nem que Auto escolheu determinado modelo por resposta.

## 3. Catálogo e ranking observados

O snapshot antes da atualização era de 2026-08-14, mais de quatro meses antigo em relação à rodada. O plano de refresh mostrou fontes expiradas. Foi aplicado refresh seletivo de 11 fontes públicas (`openrouter`, `kilo`, `cerebras`, docs públicas/oficiais de OpenAI, Anthropic, Gemini, Mistral e Groq, OpenCode Zen e OpenAPI Z.AI). Não foram executados refresh autenticados, nem `chutes-models`, Cloudflare autenticado, Hugging Face autenticado, OpenCode autenticado ou Ollama local. A fonte pública `zai-models` também apareceu como não solicitada; o refresh, portanto, foi **parcial**, não uma reconciliação total de providers.

O refresh confirmou paridade do mirror SQLite (`countMismatches=[]`, `keyMismatches=[]`) e informou delta de 636 modelos adicionados, 297 removidos e 524 alterados. Após a operação, buscas retornaram snapshot `catalog:d58f240e220f6672b162e348`, `generatedAt=2026-12-28T16:29:34.611Z`; `overview` classificou o snapshot como fresco, com idade aproximada de 0,15 h.

O ranking global continuou escolhendo Gemini como discovery-best. O candidato #1 tinha elegibilidade `unknown_policy_allows_probe`, não tinha prova runtime, e sua pontuação era dominada por bônus de contexto. Os avisos gerais incluíam ausência de streaming/tools em candidatas, restrições de conta e outros modelos incompatíveis. O workflow, portanto, separou discovery de prova, mas a saída compacta ainda exige cuidado para não ler “discovery-best” como “melhor rota usável agora”.

Ao restringir o workflow a um provider e a modelos explícitos, os itens da `candidateChain` receberam `score=null` e `positiveReasons=["explicit_candidate"]`. A ordem ficou dependente da shortlist passada pelo operador; esse modo não demonstrou um ranking quality-first recalculado para os itens explícitos.

## 4. Registro das probes e bloqueios

| Provider / modelo | Resultado observado | Classificação operacional |
| --- | --- | --- |
| Gemini / `gemini-3.6-flash` (contexto retomado) | HTTP 400: chave API inválida/ausente | Falha de autenticação/configuração; não repetir a mesma configuração em outro modelo Gemini |
| Anthropic / `claude-haiku-4-5-20251001` (contexto retomado) | HTTP 401 | Falha de autenticação |
| Cerebras / `gemma-4-31b` (contexto retomado) | HTTP 404, modelo não encontrado | Identificador/rota não disponível no endpoint utilizado |
| Cerebras / `gpt-oss-120b` | HTTP 402, pagamento/saldo/cota necessários | Bloqueio financeiro do provider; não é prova de indisponibilidade do modelo |
| Mistral / `devstral-2512` | HTTP 402, assinatura necessária | Provider acessível, mas conta sem direito/cota para a chamada |
| Chutes / `deepseek-ai/DeepSeek-V4-Flash-0731-TEE` | HTTP 404, modelo não encontrado no endpoint `llm.chutes.ai/v1` | Falha específica de modelo/rota; a fonte autenticada de catálogo Chutes não foi atualizada nesta rodada |
| Z.AI / `glm-5.2` | Timeout de 60 s aguardando `session.idle` | Probe falhou sem resposta dentro da janela; não prova credencial inválida nem ausência do modelo |
| Groq / `openai/gpt-oss-120b` | Plano bloqueado por `runtime_rate_limited` | Nenhuma chamada ao provider; cooldown/backoff impediu execução |
| Groq / `qwen/qwen3.6-27b`, perfil `groq-free` | Bloqueio de admissão antes da chamada: envelope de 16.384 tokens excede limite de 6.000 TPM | `providerAttempted=false`; incompatibilidade entre envelope do probe de agente e limite declarado no perfil |
| Kilo / `kilo-auto/free` | Probe `agent` passou em 12,136 ms; 3 deltas, 21 caracteres e evento final observado | Prova positiva e persistida para `agent`; não certifica streaming como capability independente; operação `model-gateway:probe:717590ce92e6c3678d37590e` |

Os resultados de Gemini, Anthropic e Cerebras Gemma vieram do contexto retomado e antecedem o refresh atual; os demais foram observados nesta rodada. A probe Kilo foi confirmada por `operation_status`: execução `completed`, uma probe, um sucesso e zero falhas. Os IDs exatos das demais probes não foram preservados no resumo operacional retomado e, por isso, não são inventados aqui. IDs de sessões descartáveis foram omitidos deliberadamente.

## 5. Evidências cruzadas e gaps

### G1 — Falha de autenticação não parece propagar-se ao provider/account

Depois da falha Gemini por chave inválida, o workflow global continuou colocando outros modelos Gemini no topo, culminando em `gemini-2.5-flash-native-audio`. A falha anterior era de autenticação e, portanto, provavelmente compartilhada pela mesma configuração de provider, não específica ao modelo. **Hipótese de bug/gap**: health e cooldown podem estar indexados por modelo/probe kind quando a falha deveria bloquear temporariamente o perfil/conta do provider. A política deve diferenciar auth/credits (escopo de conta), 404 (escopo de modelo/rota) e rate limit (escopo informado pelo provider).

### G2 — Plano Groq aprovou uma probe que a admissão do apply rejeitou

O plano de probe do Groq retornou uma recomendação `ready` para agente. No apply, a admissão detectou que o envelope mínimo do harness era 16.384 tokens, acima do limite configurado de 6.000 TPM do perfil `groq-free`; a chamada externa nem chegou a ocorrer. **Gap de paridade plan/apply confirmado**: o plano não expôs essa incompatibilidade antes da confirmação. A correção deve calcular e apresentar o envelope exigido e o orçamento/capacidade efetiva do perfil antes de autorizar `apply`.

### G3 — Prova Kilo não converge entre ledger, avaliação e workflow

A operação de Kilo foi persistida como sucesso fresco para `repo_agent`. `model_evaluate` retornou `agent_probe_verified` e `runtime_probe_verified:agent`, mas também `included=false` por `missing_capability:streaming`. No workflow restrito ao mesmo provider/modelo, o item voltou como `proofState=unproved`; o plano com `fresh_runtime_required` retornou `blocked` e `runtime_proof_missing`/`agent_probe_missing`, sem candidato. O workflow pode estar corretamente recusando a rota por capability hard-required, mas não deveria apagar a existência da prova `agent` ao explicar a decisão. **Gap de projeção/identidade a investigar**: a saída deve separar “prova de agente encontrada” de “rota excluída por streaming ausente”, e identificar a chave usada para associar provider, modelo, perfil, account scope e routeProfile.

Há também uma diferença de timestamps: a operação de probe registra sucesso em 2026-12-28, enquanto a avaliação do modelo inclui `observedAt=2026-05-28`. Esse campo pode representar a observação do catálogo, não a prova de runtime; o contrato de resposta precisa tornar esses timestamps semanticamente distintos.

### G4 — Fronteira entre eventos de delta e capability `streaming` não está clara

A probe `agent` de Kilo observou três deltas e um evento final. Ainda assim, o catálogo anuncia somente `chat` e `agent`, a avaliação rejeita `missing_capability:streaming` e o plano de probe explícita `streaming` bloqueia a execução antes de chamar o provider. Isso pode ser uma restrição deliberada do contrato de Kilo, mas a telemetria não torna evidente se os deltas do agente são suficientes para provar streaming ou se apenas o probe `streaming` pode fazê-lo. Documentar e testar essa fronteira; não substituir uma prova por outra implicitamente.

### G5 — Shortlist explícita não demonstra ranking por qualidade

Com `providerId` e `candidateModelIds` explícitos, o workflow retornou `score=null` e `explicit_candidate`. Isso é útil para restringir o espaço, mas não dá ao operador evidência de que `quality_first` reordenou as alternativas. A resposta deveria expor o ranking local recalculado e os motivos, ou rotular essa lista como ordem fornecida pelo operador.

### G6 — Refresh e projeções precisam dizer com precisão o que foi atualizado

O apply de refresh retornou `snapshotId` novo, mas `data.generatedAt` ainda mostrava `2026-08-14`; buscas subsequentes e `overview` mostraram a geração de 2026-12-28 e snapshot fresco. Pode ser um campo de geração da fonte/base, não do snapshot. **Inconsistência observável a resolver por contrato**: nomear timestamps (`sourceGeneratedAt`, `snapshotGeneratedAt`, `observedAt`) e devolver os mesmos semânticos em plan, apply, search e overview. A seleção de fontes também deve deixar claro que o refresh foi parcial e quais fontes expiradas permaneceram fora da chamada.

### G7 — Status operacional não deve ser confundido com prova de rota

`overview` mostrou `structuralReady=true` e `liveReady=true`, mas `operationalReady=false` por `standby_plan_missing_or_invalid`. O runtime permaneceu saudável, porém `sdk.same-session-route-reattach` ficou degradado enquanto o dialog loop estava ativo e a troca seria diferida ao limite do turno. São dimensões diferentes: prontidão geral, seleção/prova de rota e capacidade de rebind. A UI/terminal deve apresentar essas dimensões separadas e explicar quando um apply ficará pendente. Não há evidência nesta rodada de que esse estado tenha causado o travamento relatado anteriormente.

## 6. Estado do runtime e relação com evidência anterior

- O runtime reportou a sessão SDK ativa/resumida, `currentModel=auto`, `currentProviderId=github-copilot-sdk` e `dialog.loop.active=true`.
- O ledger confirma uma troca `github-copilot-sdk/gpt-4.1` → `kilo-code/kilo-auto/free` às 15:28:32Z, source `terminal.byok_connect`, estado `committed`, `verified=true`, `requiresNewSession=false`; a confirmação registra `route_confirmed_same_session` (`same-session-route-switch:0f8cfb6c42ecc5d6628f4e42`).
- O ledger confirma o retorno `kilo-code/kilo-auto/free` → `github-copilot-sdk:auto` às 15:54:02Z, source `terminal.byok_use_sdk`, também `committed`, `verified=true` e `requiresNewSession=false` (`same-session-route-switch:7deffa2daa0f92e9a90f373f`). O motivo dessa reversão não é inferível do ledger.
- As duas trocas ocorreram antes da probe `agent` Kilo desta rodada, persistida às 16:36:34Z. Portanto, a prova fresca e a troca same-session anterior são evidências independentes; não há uma promoção pós-probe fresco nesta rodada.
- O `overview` encontrou outros handoffs pendentes, inclusive um referente a outro `sessionId`; não os tratamos como handoffs desta tentativa. O runtime classificou o estado operacional como não pronto por `standby_plan_missing_or_invalid`, embora estrutural/live readiness estivessem prontos.
- O smoke live listado pelo overview estava aprovado às 15:18Z, mas antecedia a probe Kilo das 16:36Z; não é um smoke da rota Kilo pós-probe.

## 7. Roadmap de upgrades

### Onda 0 — Fechar a promoção já autorizada sem duplicar efeitos

1. Não repetir o apply nem trocar a idempotency key. O apply autorizado está pendente em `same-session-route-switch:751821ad8a231cb313dfcb39`, aceito para `dialog.turn_end`; nenhuma mutação ocorreu até a confirmação desta seção.
2. No próximo turno, inspecionar essa operação. Se committed, confirmar a mesma sessão e manter explícita a ausência de streaming certificado. Se falhar ou permanecer pendente, reportar o estado sem criar sessão substituta nem contornar a decisão.
3. O retorno histórico de Kilo a Auto às 15:54Z precede a probe fresca desta rodada; seu motivo não é conhecido e não deve ser inferido como falha da promoção recém-armada.

**Aceite**: uma única operação autorizada, identidade da sessão preservada, status final observado e limitação de streaming visível.

### Onda 1 — Alinhar health, prova e decisão

- Auditar owners de `probe_execute`, persistência de health, `model_evaluate`, `route_plan` e `workflow_plan`.
- Usar uma identidade canônica de prova com provider, modelo, profile/account scope, routeProfile, probe kind e timestamp de conclusão.
- Na projeção compacta, expor separadamente `freshAgentProof`, `missingCapabilities`, `hardBlockers` e elegibilidade. Não apresentar a rota como `unproved` se a prova agent existe, mesmo quando ela deve continuar excluída por outra capability.
- Propagar falhas no escopo correto: auth/credit para conta/perfil, rate-limit para a janela/escopo indicado, modelo ausente para o par provider/model. Exibir a próxima ação e evitar probes repetidas que não podem corrigir uma falha de conta.

**Aceite**: casos de prova fresca, falha 401/402, 404 e rate limit têm projections distintas; workflow e evaluate concordam na existência/idade da prova e explicam exclusão de capability sem ocultar os fatos.

### Onda 2 — Tornar probe plan equivalente à admissão

- Fazer `probe_plan` e `probe_execute plan` calcularem o mesmo envelope de tokens, capacidade de ferramentas/streaming, custo, limite de TPM e cooldown que o apply efetivamente usa.
- Para perfis free com limite menor que o harness, bloquear no plan com motivo legível ou oferecer um harness menor apenas se ele continuar cobrindo o contrato completo de `repo_agent`.
- Preservar `providerAttempted=false` em bloqueios locais e deixar esse fato explícito no retorno.

**Aceite**: nenhuma probe exibida como `ready` é rejeitada por uma regra local determinística somente depois do apply; casos de 6k vs 16k são cobertos por teste.

### Onda 3 — Ranking e shortlist explicáveis

- Recalcular score e hard eligibility para a shortlist explícita; não tratar a ordem do input como ranking `quality_first` sem declarar isso.
- Aplicar capacidades necessárias do perfil antes de bônus de contexto/custo; identificar modelos de áudio, embedding e rotas gateway-auto sem presumir que servem a `repo_agent`.
- Mostrar discovery-best, melhor comprovado, melhor candidato realmente probeável e motivo pelo qual divergem.

**Aceite**: shortlist fora do top global continua avaliável com score explicável; nenhum modelo só “unknown_policy_allows_probe” aparece como melhor rota usável; alternativas que exigem probe vêm ordenadas e sem contaminação por falha de outro modelo.

### Onda 4 — Catálogo e observabilidade operacional

- Distinguir `sourceGeneratedAt`, `snapshotGeneratedAt`, `observedAt` e `runtimeProofAt` em contratos e projections.
- Em refresh parcial, devolver fontes tentadas, fontes puladas, motivo do skip e freshness residual; manter paridade JSON/SQLite.
- Expor estado same-session reattach como `ready`, `deferred` ou `unsupported`, com indicação de limite de turno e passo de verificação.
- Para timeout, registrar etapa e cleanup da sessão descartável sem incluir payloads ou segredos.

**Aceite**: o operador consegue saber qual catálogo foi atualizado, qual prova é fresca e se a troca está aplicada ou apenas armada sem inferir isso por um único `ready` agregado.

### Onda 5 — Documentação e validação end-to-end

- Reconciliar este relatório com `LLM_B_SELECAO_OPERADOR_TOOLS_ROADMAP_2026-12-28.md`, o guia BYOK e os READMEs canônicos após mudanças de contrato.
- Adicionar testes de regressão focados para cada gap confirmado, depois um smoke live controlado para rota e mesmo `sessionId` quando autorizado.
- Não alterar `.env` nem perfis para mascarar falhas de credential/quota; nunca promover somente por score ou probe histórica.

## 8. Resultado da promoção autorizada (aplicada e verificada)

O `route_switch plan` para `kilo-code/kilo-auto/free`, perfil `repo_agent`, passou com `sameSessionRequired=true`, `requiresNewSession=false` e sem warnings. O `apply` com `confirm=true` e idempotency key `llmb-kilo-repo-agent-postreport-20261228` retornou `accepted_for_turn_boundary` (`same-session-route-switch:751821ad8a231cb313dfcb39`), com `automaticContinuation.armed=true`, `deferred_until_turn_boundary`, expiração 2026-12-28T16:59:31.335Z.

Na verificação subsequente (`model_gateway_operation_status` para `same-session-route-switch:751821ad8a231cb313dfcb39`):

- `status`: **committed**
- `verified`: **true**
- `requiresNewSession`: **false**
- `sessionId` preservado: `43de7008-ae1c-4a1f-a31f-440756aa980c`
- Transições: `planned` → `reattach_requested` → `reattached` → `verified` → `committed`
- `previousModel`: `auto` (`github-copilot-sdk`); `confirmedModel`: `kilo-auto/free` (`kilo-code`)
- Binding strategy: `direct`; `directRebindReliability`: `proven`; `sameSessionReattachOk`: `true`
- `confirmedAt`: 2026-12-28T16:50:15.271Z; `observedAt`: 2026-12-28T16:50:53.644Z

O runtime overview confirma `currentModel=kilo-auto/free`, `currentProviderId=kilo-code`, `currentProviderProfile=kilo`, e a decisão de automação `keep_current` com `selectedRouteKey=kilo-code:kilo-auto/free`. A confirmação do binding registra `status=route_confirmed_same_session`.

**Limitação mantida**: streaming não certificada. O catálogo anuncia somente `chat` e `agent` para Kilo; `model_evaluate` continua com `included=false` por `missing_capability:streaming`. Para `repo_agent`, Kilo está ativo com prova `agent` fresca, mas **não plenamente certificada** para o contrato de streaming. Essa exceção deve permanecer documentada e visível ao operador, não reinterpretada como capacidade satisfeita.

## 9. Investigação profunda no código do handoff pendente (`openrouter/free`)

Durante a verificação do runtime, o `model_gateway_overview` expôs um handoff de rota pendente com as seguintes características observadas:

| Campo | Valor observado | Fonte |
|-------|----------------|-------|
| handoffId | `same-session-route-switch:79757ffbc43007dd891a0d0f` | `model_gateway_overview` |
| `targetModel` | `openrouter/free` | `model_gateway_overview` |
| `providerId` | `custom` (não é OpenRouter) | `model_gateway_overview` |
| `sessionId` | `bd47c6be-58af-47c4-b4d3-250b3389176c` | `model_gateway_overview` |
| sessão SDK ativa | `43de7008-ae1c-4a1f-a31f-440756aa980c` | `model_gateway_overview` |
| status | `deferred_until_turn_boundary` | `model_gateway_overview` |
| `promotionAuthorized` | `false` | `model_gateway_overview` |

### 9.1 Cadeia de arquivo observada

Os arquivos do control plane que governam esse ciclo foram lidos na íntegra:

- `src/copilot/model-gateway/control-plane/deferred-route-operation.js` — política de classificação (`classifyModelGatewayDeferredRouteOperation` + `MODEL_GATEWAY_DEFERRED_ROUTE_PROMOTION_POLICY`). Determina `promotable` vs `review_required` vs `expired` com base em sessionId, expiry e autorização.
- `src/copilot/model-gateway/control-plane/deferred-route-promotion.js` — `promoteModelGatewayDeferredRouteSwitchAtTurnBoundary`. Promove apenas se classificação for `promotable`, `authorization.policy === AUTHORIZED_AFTER_TURN_BOUNDARY` e `authorized === true`;否则 skip com `nextActions`.
- `src/copilot/model-gateway/control-plane/same-session-route-switch.js` — `executeModelGatewaySameSessionRouteSwitch`. Troca transacional que preserva o `sessionId`; falha se o `sessionId` mudar entre planejamento e aplicação. Estados: `planned → deferred/reattach/verified/committed/failed/rolled_back`.
- `src/copilot/model-gateway/control-plane/runtime-route-switch.js` — `executeModelGatewayRuntimeRouteSwitch` + `canReplayRouteSwitchOperation`. Replay de operação existente por idempotency key; rejeita operações `deferred` quando `forceApplyDeferred=false`.
- `src/copilot/model-gateway/control-plane/sqlite-same-session-route-switch-recorder.js` — `createSqliteSameSessionRouteSwitchRecorder`. Grava `handoffId`, `sessionId`, `status`, `targetModel`, `providerId` em `writeSdkSessionHandoffRecords`. É o ponto de persistência do handoff observado.
- `src/copilot/terminal/byok/deferred-route-promotion.js` — `promoteTerminalDeferredByokRouteSwitchesAtTurnBoundary`. Executa promoção automática no fim do turno via `requestTerminalLiveByokRouteSwitch` com `forceApplyDeferred=true`. Só prossegue se `classifyModelGatewayDeferredRouteOperation` retornar `promotable`.
- `src/copilot/terminal/byok/live-model-switch.js` — `requestTerminalLiveByokRouteSwitch` e `switchTerminalRouteProjection` (via `model-selection/index.js`). Caminho terminal para troca de rota com `allowActiveDialogLoopReattach: true`.
- `src/copilot/model-gateway/catalog/sqlite-catalog-store.js` — port `ModelGatewayOperationStorePort` implementado por `readSdkSessionHandoffRecord` / `writeSdkSessionHandoffRecords` / `writeSdkSessionConfirmationRecords`.
- `src/copilot/model-gateway/control-plane/ports.js` — contratos `ModelGatewayOperationStorePort` e `ModelGatewaySessionRoutePort`.

### 9.2 Classificação lógica do handoff pendente

A regra de classificação do control plane exige, para promoção automática:

1. **sessionId do handoff == sessionId da sessão SDK ativa** — não é o caso: `bd47c6be-58af-47c4-b4d3-250b3389176c` ≠ `43de7008-ae1c-4a1f-a31f-440756aa980c`.
2. **`promotionAuthorization.policy === AUTHORIZED_AFTER_TURN_BOUNDARY` e `authorized === true`** — não é o caso: `promotionAuthorized=false`.
3. Operação não expirada (`maxAgeMs` não excedido) — não verificada independentemente, mas irrelevante dado o session mismatch.

Resultado da classificação: **`review_required`**, **não promotable across sessions**, promoção automática **fail-closed**. Promover esse handoff violaria a invariante de sessão do `same-session-route-switch` (falha se `sessionId` mudar) e a política de autorização do `deferred-route-promotion`.

### 9.3 Hipótese de origem (não confirmada)

O target `openrouter/free` com `providerId=custom` sugere um default de rota foi gerado em uma sessão distinta da atual (possivelmente uma sessão anterior perdida ou recriada) e persistido como handoff diferido. Não há evidência de código que dispare `openrouter/free` automaticamente no runtime atual; o importador OpenRouter existe (`openrouter-key-account-importer.js`, `openrouter-models-importer.js`, `openrouter-adapter.js`), mas não há chamada automática de rota OpenRouter no fluxo `live-model-switch` nem no dialog engine lido. A origem exata não pôde ser rastreada sem ativar novos instrumentos, o que está fora do escopo desta investigação (sem mudança de código).

### 9.4 Conclusão desta investigação

O handoff pendente `openrouter/free` é um **resíduo de sessão cruzada**, não candidato a promoção. Deve ser deixado em `deferred_until_turn_boundary` com `promotionAuthorized=false`, ou limpo por um operador após confirmação de que a sessão de origem `bd47c6be-…` não será retomada. Não promover, não aplicar `forceApplyDeferred` e não criar nova sessão como fallback.

## 10. Gaps confirmados (código e observabilidade)

| ID | Gap | Severidade | Evidência | Ação recomendada |
|----|-----|------------|-----------|------------------|
| G1 | Streaming não certificada para Kilo em `repo_agent` | Alta | `model_evaluate`: `included=false`, `missing_capability:streaming` | Documentar como exceção consciente; não reinterpretar como capacidade satisfeita. |
| G2 | Discrepância `sourceGeneratedAt` vs `snapshotGeneratedAt` vs `observedAt` no workflow plan | Média | `model_gateway_workflow_plan` reporta prova agent existente como `unproved` | Definir contrato de freshness entre timestamps de fonte, snapshot e observação. |
| G3 | Handoff pendente de sessão cruzada (`sessionId` diferente, `promotionAuthorized=false`) | Alta | `model_gateway_overview`: `bd47c6be-…` ≠ sessão ativa `43de7008-…` | Não promover; deixar em `deferred_until_turn_boundary` ou limpar por operador. |
| G4 | Ausência de rastreamento automático da origem de handiffs cruzados | Média | Não há código que dispare `openrouter/free` automaticamente no fluxo lido | Instrumentar log de criação de handoff com `originSessionId` e `triggerSource`. |
| G5 | Nenhum arquivo `.env` ou código alterado durante a promoção de rota | Baixo (intencional) | Relatório confirma nenhuma alteração em `.env` nem código | Manter intencionalmente; não usar `.env` para mascarar falhas de credential/quota. |

## 11. Roadmap (Ondas 1–5)

**Onda 1 — Conclusão imediata (esta sessão)**
- Manter runtime em `kilo-code/kilo-auto/free` com streaming não certificada documentada.
- Atualizar este MD com seções 9 e 10 (concluído nesta edição).
- Atualizar `INDEX.md` com link para este relatório (concluído).

**Onda 2 — Governança documental**
- Reconciliar com `LLM_B_SELECAO_OPERADOR_TOOLS_ROADMAP_2026-12-28.md`, guia BYOK e READMEs canônicos.
- Alinhar INDEX.md e hubs de documentação ao estado atual da rota.

**Onda 3 — Testes de regressão focados**
- Teste de classificação de handoff: session mismatch → `review_required`, não promotable.
- Teste de promoção automática: `promotionAuthorized=false` → skip com motivo canônico.
- Teste de `same-session-route-switch`: mudança de `sessionId` → falha transacional.

**Onda 4 — Observabilidade**
- Log de criação de handoff com `originSessionId` e `triggerSource`.
- Métrica de handiffs pendentes por sessão e por target model.

**Onda 5 — Decisão do operador sobre o handoff residual**
- Confirmar se a sessão `bd47c6be-58af-47c4-b4d3-250b3389176c` será retomada.
- Se não: limpar o handoff `same-session-route-switch:79757ffbc43007dd891a0d0f` ou deixá-lo expirar por TTL.
- Se sim: revalidar sessão e autorização antes de qualquer promoção.

## 12. Próximo passo autorizado

Não há ação de route tool pendente: a operação `same-session-route-switch:751821ad8a231cb313dfcb39` está `committed` e verificada; o handoff pendente `openrouter/free` não é autorizado e é session-mismatch, portanto não promover. Aguardar próxima instrução do usuário.
