# Terminal:llm-b — Investigação sobre seleção automática de modelo (gpt-4.1) e Roadmap

**Projeto**: chatgpt-docker-puppeteer
**Domínio**: `src/copilot` — terminal:llm-b, roteamento de modelo, Model Gateway BYOK, SDK de sessão
**Data**: 2026-05-16
**Status**: INVESTIGAÇÃO SOMENTE — nenhum arquivo de código foi modificado (restrição do usuário)
**Autor**: LLM-B (agente residente de autoprogramação do src/copilot)

---

## 1. Contexto e motivo da investigação

O usuário reporta que, ao iniciar o terminal `terminal:llm-b` (task VS Code que executa `npm --silent run terminal:llm-b` → `node --strip-types src/copilot/terminal/bootstrap.js`), o sistema **seleciona automaticamente o modelo `gpt-4.1`** antes de qualquer comando ser enviado. O modelo `gpt-4.1` não existe mais no provedor remoto (ou não é elegível), causando erro/falha silenciosa na primeira interação.

Objetivo deste documento:
1. Mapear o fluxo completo de roteamento de modelo do terminal:llm-b até o LLM-B.
2. Catalogar todas as referências a `gpt-4.1` no repositório.
3. Identificar owners, contratos, defaults e pontos de decisão do modelo inicial.
4. Levantar evidências do estado real do código (sem alterá-lo).
5. Apresentar um roadmap de remediação.

> **Restrição acatada**: não houve transformação de código neste turno. O documento é de diagnóstico e planejamento apenas.

---

## 2. Fluxo de roteamento de modelo — mapa do terminal:llm-b até o LLM-B

### 2.1 Ponto de entrada: `src/copilot/terminal/bootstrap.js`

Linhas 1-37. É o entrypoint do terminal LLM-B (script `terminal:llm-b` no `package.json`, task `.vscode/tasks.json`).

Trecho decisivo (linha 29):

```js
process.env['COPILOT_MODEL'] ??= 'auto';
process.env['COPILOT_REASONING_EFFORT'] ??= 'high';
```

- **Default do modelo é `auto`**, não `gpt-4.1`.
- O perfil de boot é `LLM_B_PROFILE ?? 'sdk'`; quando `sdk`, `COPILOT_BYOK_ENABLED=false` e `COPILOT_BYOK_PROFILE=''`.

### 2.2 Configuração canônica de modelo

- `src/copilot/config/agent.js`:
  - `DEFAULT_COPILOT_MODEL = 'auto'`
  - `COPILOT_MODEL = _COPILOT_MODEL ?? DEFAULT_COPILOT_MODEL` (vindo de `env.js` via `envOpt('COPILOT_MODEL')`)
- `src/copilot/sdk/constants.js`:
  - `DEFAULT_MODEL = 'auto'` (usa do SDK de sessão)

**Conclusão parcial 1**: Nenhum owner local define `gpt-4.1` como modelo padrão. O default único e canônico é `'auto'`.

### 2.3 SDK de sessão e ciclo de vida

- `src/copilot/sdk/session/lifecycle.js`:
  - `resolveSessionCreateModel(model, fallback = DEFAULT_MODEL)`: se `model !== 'auto'` retorna o modelo concreto; se `'auto'`, preserva `'auto'` para que o SDK nativo do GitHub Copilot aplique seu próprio roteamento/quota.
  - A criação/retomada de sessão canônica preserva `model: 'auto'` (não impõe modelo concreto localmente).
  - `DEFAULT_MODEL = 'auto'` (via constants.js).
- `src/copilot/sdk/session/provider.js`:
  - Configuração BYOK por provedor com `defaultModel` por preset de provedor (ex: `kilo-auto/free`, `qwen3-coder-next`, `openrouter/free`, `gemini-2.5-flash`, etc.).
  - Nenhum preset aponta para `gpt-4.1`.
  - `modelGatewayIngress` é um extension first-class sobre o ModelInfo do SDK.

### 2.4 Seleção de modelo local (SDK models)

- `src/copilot/sdk/models/helpers.js`:
  - `resolveModelId(models, preferred, fallback = 'auto')`: retorna o preferred se estiver entre os modelos habilitados, senão `fallback` (`'auto'`).
  - `resolveModelIdAuto(models, preferred = 'auto', fallback = 'auto')`: se `preferred === 'auto'`, usa `modelSelector.select(...)` com critério `preferFast + preferLowCost`; senão delega a `resolveModelId`. Fallback final = `'auto'`.
  - `pickModel(models, criteria)`: primeiro modelo habilitado que atenda aos critérios, respeitando `prefer` se disponível.
- `src/copilot/sdk/models/selector.js`:
  - `ModelSelector.select` com scoring por custo/velocidade/contexto/stats.
- `src/copilot/sdk/models/registry.js`:
  - `ModelRegistry`, `ModelSelector`, `AutoDowngradeDetector`.

### 2.5 Política `auto` (advisory, não impõe)

- `src/copilot/sdk/models/auto-policy.js`:
  - `DEFAULT_AUTO_MODEL_PREFERENCE = { preferredModel: 'gpt-5.4', mode: 'advisory', canForcePreference: false, selectionAuthority: 'github-copilot', source: 'default' }`.
  - `readAutoModelPreference(env)`: lê `COPILOT_AUTO_PREFERRED_MODEL` / `COPILOT_AUTO_PREFERRED_REASONING_EFFORT`; default `gpt-5.4`.
  - `describeAutoModelPolicy(input)`: snapshot observável; **não pode forçar** a preferência (`canForcePreference: false`).
  - A autoridade de seleção é `github-copilot` (roteamento nativo do SDK), não o catálogo local.

**Conclusão parcial 2**: a política local de `auto` aponta para `gpt-5.4` (modo advisory), não para `gpt-4.1`.

### 2.6 Catálogo estático de modelos conhecidos

- `src/copilot/sdk/models/known-models.js`:
  - `KNOWN_MODELS` registra `gpt-4.1` (costTier medium, speedTier fast, contextWindow 1M, aliases `['gpt4.1']`), `gpt-4.1-mini`, `gpt-4.1-nano`, `gpt-4o`, `gpt-4o-mini`, `o3`, `o3-mini`, `o4-mini`, `claude-sonnet-4-5`, etc.
  - Este catálogo é **local e estático**; não prova disponibilidade no provedor remoto.

**Conclusão parcial 3**: `gpt-4.1` existe no catálogo estático local, mas isso não significa que esteja disponível no provedor remoto do usuário.

### 2.7 Model Gateway BYOK (control plane / runtime-selector)

- `src/copilot/model-gateway/index.js` (barrel): exporta `buildModelGatewayOnListModelsHandler`, `defaultModelGatewayIngressRouteRegistry`, `executeModelGatewayRuntimeModelSwitch`, etc.
- `src/copilot/model-gateway/routing/runtime-selector.js`: rotas com `providerId`, `defaultModel`, `modelIdentifiers`, `autoSelection`. Nenhuma rota aponta para `gpt-4.1` como default; defaults são por provedor (kilo-auto/free, qwen3-coder-next, etc.).
- `buildModelGatewayOnListModelsHandler(process.env)` é injetado em `buildModelGatewayClientOptions()` (runtime-bootstrap.js) e usado pelo SDK preflight (`runCopilotSdkBootPreflight` com `configuredModel: COPILOT_MODEL`).

### 2.8 Agente e facade de modelo

- `src/copilot/agent/facades/agent-model-config.js`: `getModel(ctx)`, `setModel(ctx, modelId)`, persiste `configuredModel`, chama `trySetLiveSessionModel`. Não define `gpt-4.1` como padrão.
- `src/copilot/agent/lifecycle/entrypoints/entry.js`: lê `COPILOT_MODEL` e expõe `configuredModel: COPILOT_MODEL` no preflight do SDK.

---

## 3. Catalogação de referências a `gpt-4.1`

Busca em `src/copilot` por `gpt-4.1` / `gpt4.1`:

| Arquivo | Linha(s) | Natureza |
|---------|----------|----------|
| `src/copilot/sdk/models/known-models.js` | ~128-140 | Registro estático em `KNOWN_MODELS` (id `gpt-4.1`, alias `gpt4.1`, costTier medium, speedTier fast, contextWindow 1_047_576, supportsVision true, supportsReasoning false) |
| `src/copilot/sdk/session/lifecycle.js` | JSDoc do typedef `SessionCreateOptions` | Exemplo de documentação: `'gpt-4.1', 'claude-sonnet-4-5'` (apenas documentação) |
| `src/copilot/agent/facades/agent-model-config.js` | JSDoc de `setModel` | Exemplo de documentação: `ex. 'gpt-4.1', 'claude-sonnet-4-5'` (apenas documentação) |

Não há **nenhum** owner local que selecione `gpt-4.1` como modelo inicial automático. O único default de modelo em todo o fluxo do terminal:llm-b é `'auto'`.

**Hipótese principal**: o `gpt-4.1` visto pelo usuário provavelmente vem do **roteamento nativo do SDK do GitHub Copilot** (autoridade `github-copilot`), que, ao receber `model: 'auto'`, resolve um modelo concreto com base em disponibilidade real do provedor, quota, plano e critérios internos da Microsoft/GitHub. Esse modelo concreto não é visível estaticamente no repositório e pode ser `gpt-4.1` em ambientes onde esse modelo ainda é oferecido — ou ter sido substituído por um modelo que não existe mais no provedor do usuário, gerando a falha reportada.

**Hipótese secundária (menor probabilidade)**: um cache persistente L2/L3 de `listModelsWithClient` (`src/copilot/sdk/models/helpers.js`) ou do `persistent-cache.js` poderia reter `gpt-4.1` de uma sessão anterior, mas o default de boot continua sendo `'auto'`; isso exigiria confirmação via inspeção do cache em tempo de execução.

---

## 4. Owners e contratos envolvidos

| Owner (arquivo) | Responsabilidade | Contrato relevante |
|-----------------|------------------|--------------------|
| `src/copilot/terminal/bootstrap.js` | Entrypoint do terminal; define `COPILOT_MODEL ??= 'auto'` | Default `'auto'` |
| `src/copilot/config/agent.js` | `DEFAULT_COPILOT_MODEL = 'auto'` | Default canônico |
| `src/copilot/config/env.js` | Fonte de `COPILOT_MODEL` via env | `envOpt('COPILOT_MODEL')` |
| `src/copilot/sdk/session/lifecycle.js` | Criação/retomada de sessão SDK; preserva `model: 'auto'` | `resolveSessionCreateModel` |
| `src/copilot/sdk/session/provider.js` | Config BYOK por provedor, `defaultModel` por preset | Presets por provedor (nenhum gpt-4.1) |
| `src/copilot/sdk/models/helpers.js` | `resolveModelId`, `resolveModelIdAuto`, `pickModel`, `listModelsWithClient` | Fallback `'auto'` |
| `src/copilot/sdk/models/selector.js` | `ModelSelector.select` com scoring | Critérios custo/velocidade/contexto/stats |
| `src/copilot/sdk/models/auto-policy.js` | Política advisory de `auto` (não impõe) | `gpt-5.4` preferred, `canForcePreference: false` |
| `src/copilot/sdk/models/known-models.js` | Catálogo estático `KNOWN_MODELS` | `gpt-4.1` registrado localmente |
| `src/copilot/model-gateway/*` | Control plane BYOK, runtime-selector, rotas | Defaults por provedor (nenhum gpt-4.1) |
| `src/copilot/agent/facades/agent-model-config.js` | Facade de modelo do agente AlwaysAlive | `setModel` / `getModel` |

---

## 5. Evidências levantadas (estado real do código)

1. **Default do terminal:llm-b é `'auto'`** — confirmado em `bootstrap.js` (linha 29) e `config/agent.js` (`DEFAULT_COPILOT_MODEL = 'auto'`).
2. **`gpt-4.1` não é default em nenhum owner local** — não aparece como default em `provider.js`, `auto-policy.js`, `helpers.js`, `selector.js`, `runtime-selector.js` ou `agent-model-config.js`.
3. **`gpt-4.1` está no catálogo estático `KNOWN_MODELS`** — `known-models.js` linhas ~128-140. Isso é apenas catálogo local; não garante disponibilidade remota.
4. **Política `auto` aponta para `gpt-5.4` em modo advisory** — `auto-policy.js`, `DEFAULT_AUTO_MODEL_PREFERENCE`, sem poder de forçar (`canForcePreference: false`).
5. **Autoridade de seleção é `github-copilot`** — `auto-policy.js` declara `selectionAuthority: 'github-copilot'`; `lifecycle.js` preserva `model: 'auto'` para o SDK nativo resolver.
6. **Nenhuma rota do Model Gateway aponta para `gpt-4.1`** — `runtime-selector.js` defaults são por provedor (kilo-auto/free, qwen3-coder-next, openrouter/free, gemini-2.5-flash, etc.).
7. **Script `terminal:llm-b`** — `package.json`: `node --strip-types src/copilot/terminal/bootstrap.js` com `COPILOT_SDK_ENABLED=true`, `COPILOT_OPERATIONAL_PROFILE=production`. Task `.vscode/tasks.json` chama `npm --silent run terminal:llm-b`.

---

## 6. Análise de causa provável

| Hipótese | Evidência a favor | Evidência contra | Probabilidade |
|----------|-------------------|------------------|---------------|
| Roteamento nativo do SDK (github-copilot) resolve `auto` → `gpt-4.1` | `model: 'auto'` é preservado até o SDK; autoridade é `github-copilot`; default local é `'auto'` | Não há como confirmar estaticamente qual modelo o SDK resolve em runtime | **Alta** |
| Catálogo estático `KNOWN_MODELS` expõe `gpt-4.1` e algum fluxo o seleciona | `gpt-4.1` está em `known-models.js` | Nenhum owner local seleciona `gpt-4.1` como padrão; todos os fallbacks são `'auto'` | Baixa |
| Cache persistente L2/L3 retém `gpt-4.1` de sessão anterior | `listModelsWithClient` tem cache L1/L2/L3; `persistent-cache.js` existe | Não confirmado que o cache seja usado para seleção inicial do terminal | Média (pendente) |
| Env `COPILOT_MODEL` definido externamente como `gpt-4.1` | `bootstrap.js` só aplica `??= 'auto'` se não definido; env externo poderia sobrescrever | Não há evidência de env externo no repositório | Média (pendente) |

**Conclusão do diagnóstico**: o comportamento reportado (`gpt-4.1` selecionado automaticamente ao iniciar o terminal:llm-b) **não tem origem em nenhum default estático do repositório**. O default é `'auto'` em todos os owners locais. O modelo concreto `gpt-4.1` é muito provavelmente resolvido pelo **roteamento nativo do SDK do GitHub Copilot** (autoridade `github-copilot`) ou por uma variável de ambiente externa/cache persistente. Isso explica por que o usuário vê `gpt-4.1` "antes de utilizar os comandos": o SDK resolve o modelo no boot da sessão, antes do primeiro prompt.

---

## 7. Roadmap de remediação

**Importante**: este roadmap é de planejamento. Nenhuma transformação de código deve ser executada sem autorização explícita do usuário (restrição vigente).

### Fase 1 — Confirmação de causa raiz (observabilidade e diagnóstico)

1. Adicionar log estruturado no boot do terminal:llm-b que registre:
   - `COPILOT_MODEL` efetivo no momento do boot (`bootstrap.js`).
   - Modelo concreto resolvido pelo SDK após `createSession`/`resumeSession` (`lifecycle.js`, `session/index.js`).
   - Origem do modelo (env, default, cache L1/L2/L3, roteamento nativo SDK).
2. Expor comando de diagnóstico do terminal:llm-b (ex: `byok diagnose` já existente em `terminal/byok/diagnose.js`) para mostrar o modelo efetivo e sua proveniência.
3. Validar se `COPILOT_MODEL` está definido no ambiente do usuário (`.env`, container env, VS Code settings).

**Critério de saída da Fase 1**: identificar com evidência de runtime de onde vem o `gpt-4.1` (env externo vs SDK nativo vs cache persistente).

### Fase 2 — Tornar o default explícito e configurável

4. Documentar no `bootstrap.js` e `config/agent.js` que o default é `'auto'` e que a resolução concreta é de responsabilidade do SDK nativo (contrato explícito).
5. Garantir que `COPILOT_MODEL` possa ser sobrescrito por env sem ambiguidade (já funciona via `??=`; confirmar precedência).
6. Avaliar se `gpt-4.1` deve permanecer no `KNOWN_MODELS` como entrada estática (catálogo de referência) ou ser marcado como `deprecated: true / unavailable` quando o provedor não o oferecer mais.

**Critério de saída da Fase 2**: o usuário consegue forçar um modelo concreto via `COPILOT_MODEL=<modelo>` e o terminal inicia com esse modelo, sem `gpt-4.1` surpresa.

### Fase 3 — Alinhar a política `auto` com a realidade do provedor

7. Revisar `DEFAULT_AUTO_MODEL_PREFERENCE` (`gpt-5.4` em `auto-policy.js`) para refletir modelos realmente disponíveis no provedor do usuário.
8. Adicionar detecção de modelo indisponível: se o SDK retornar um modelo que o provedor rejeita, logar aviso claro e oferecer fallback ou troca via `model-gateway`/`runtime-selector`.
9. Integrar `describeAutoModelPolicy` ao diagnóstico do terminal para mostrar `configuredModel`, `observedModel`, `preferenceSatisfied` e `selectionAuthority`.

**Critério de saída da Fase 3**: diagnóstico do terminal mostra de forma transparente qual modelo está ativo, quem o selecionou e se está disponível.

### Fase 4 — Remoção/desativação de `gpt-4.1` como opção ativa (se confirmado como problema)

10. Se `gpt-4.1` for confirmado como sendo resolvido pelo roteamento nativo e não disponível, adicionar mecanismo de exclusão/fallback no `ModelSelector` ou no `runtime-selector` do model-gateway para pular modelos indisponíveis.
11. Atualizar documentação de modelos suportados (`known-models.js`, docs de terminal) removendo ou sinalizando `gpt-4.1` como indisponível no provedor atual.

**Critério de saída da Fase 4**: o terminal não inicia mais com `gpt-4.1` automaticamente; inicia com `'auto'` resolvido pelo SDK ou com modelo concreto definido pelo usuário.

### Fase 5 — Testes e qualidade

12. Adicionar testes focados em:
    - `bootstrap.js`: default `COPILOT_MODEL` é `'auto'`.
    - `helpers.js`: `resolveModelIdAuto` com `'auto'` usa ModelSelector e fallback `'auto'`.
    - `lifecycle.js`: `resolveSessionCreateModel('auto')` preserva `'auto'`.
    - `auto-policy.js`: `describeAutoModelPolicy` não força preferência (`canForcePreference: false`).
13. Rodar `npm run lint`, `npm run format:check`, `npm run test:unit` (e `test:integration` se tocar SDK/session).

**Critério de saída da Fase 5**: qualidade gates verdes e testes de regressão cobrindo o comportamento de default `'auto'`.

---

## 8. Próximo passo recomendado

Dado que a restrição do usuário é **não transformar código por enquanto**, a próxima ação válida é:

1. **Confirmar com o usuário** se deseja prosseguir com a Fase 1 (adicionar observabilidade/log de modelo efetivo no boot) ou se prefere que eu apenas entregue este diagnóstico e encerre a investigação.
2. Caso autorize, executar a Fase 1 com testes focados e qualidade gates, sem alterar comportamento existente (apenas observabilidade).

---

## 9. Referências

- `src/copilot/terminal/bootstrap.js` — entrypoint terminal:llm-b; `COPILOT_MODEL ??= 'auto'`.
- `src/copilot/config/agent.js` — `DEFAULT_COPILOT_MODEL = 'auto'`.
- `src/copilot/sdk/session/lifecycle.js` — `resolveSessionCreateModel` preserva `'auto'`.
- `src/copilot/sdk/models/helpers.js` — `resolveModelId`, `resolveModelIdAuto`, `pickModel`.
- `src/copilot/sdk/models/auto-policy.js` — `DEFAULT_AUTO_MODEL_PREFERENCE` (`gpt-5.4`, advisory).
- `src/copilot/sdk/models/known-models.js` — `gpt-4.1` em `KNOWN_MODELS`.
- `src/copilot/model-gateway/routing/runtime-selector.js` — defaults por provedor (nenhum gpt-4.1).
- `src/copilot/docs/LLM_B_SELECAO_OPERADOR_TOOLS_ROADMAP_2026-12-28.md` — roadmap existente de seleção pelo operador.
- `DOCUMENTAÇÃO/RELATORIOS/BUGS_UPGRADES_AUTO_MODEL_ANALYSIS.md` — análise prévia de auto-model selection.
- `.github/skills/llm-b-route-operator/SKILL.md` — protocolo de seleção de rota (5 estados).

---

> **Não foram feitas alterações de código.** Este documento é um diagnóstico de investigação e um roadmap de planejamento, aguardando orientação do usuário para a próxima fase.
