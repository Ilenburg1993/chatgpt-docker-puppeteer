# Terminal LLM-B — Investigação do GPT-4.1 e roadmap

**Projeto**: `chatgpt-docker-puppeteer`
**Escopo**: `src/copilot`, task VS Code `terminal:llm-b`, seleção de modelo e ciclo de sessão SDK
**Data**: 2026-12-28
**Status**: causa próxima identificada; task VS Code fixada em Auto; origem exata do ambiente herdado ainda não comprovada
**Escopo da transformação**: `.vscode/tasks.json`, teste de contrato da task e este relatório; nenhum arquivo `.env` alterado. Complementa, sem sobrescrever, `TERMINAL_LLM_B_MODELO_AUTOMATICO_GPT4_1_INVESTIGACAO_E_ROADMAP_2026-05.md`.

---

## 1. Conclusão executiva

A documentação oficial do GitHub registra que **GPT-4.1 foi depreciado em todas as experiências do GitHub Copilot em 1º de junho de 2026** e sugere GPT-5.5 como alternativa. A lista atual de modelos suportados não inclui GPT-4.1, tampouco na lista de modelos de Auto. Portanto, vê-lo como modelo escolhido por Auto não é o comportamento esperado segundo a documentação vigente.

Antes da transformação, a task `terminal:llm-b` definia apenas `LLM_B_PROFILE=sdk`, deixando `COPILOT_MODEL` ser herdado. O launcher preserva o valor herdado e, no perfil SDK, o initializer o envia como modelo solicitado, ignorando a rota BYOK persistida para essa inicialização. A task agora fixa `COPILOT_MODEL=auto`; não encontrei evidência de que o seletor/cache local converta esse `auto` em GPT-4.1.

O usuário informou que `.env` e `.env.production` contêm `COPILOT_MODEL=gpt-4.1`. A leitura direta desses arquivos foi bloqueada pela policy de filesystem; os valores são tratados como evidência fornecida pelo usuário, não como conteúdo independentemente verificado. A linha, por si só, não demonstra que o entrypoint `terminal:llm-b` carregue qualquer um deles: o loader desse entrypoint carrega somente `.env.local`.

Uma consulta restrita ao ambiente de um processo Node de diagnóstico confirmou `NODE_ENV=development`, `COPILOT_MODEL=gpt-4.1` e `COPILOT_OPERATIONAL_PROFILE=production`. Isso comprova que o ambiente de execução consultado já carregava o modelo obsoleto, mas não identifica sua origem nem substitui uma captura do processo iniciado pela task VS Code. `COPILOT_OPERATIONAL_PROFILE=production` é distinto de `NODE_ENV=production`.

O DevContainer passa `--env-file ${localWorkspaceFolder}/.env.development` ao Docker; esse ambiente, o host/VS Code ou outra camada podem propagar `COPILOT_MODEL`. Já `.env.production` só é selecionado pelo loader genérico da aplicação quando `NODE_ENV=production` e o processo importa `src/core/env_bootstrap.js`. O bootstrap LLM-B não importa esse loader; além disso, o processo de diagnóstico observado tinha `NODE_ENV=development`. Portanto, `.env.production` não é uma origem direta demonstrada para a task, embora o valor herdado seja a causa próxima confirmada no processo de diagnóstico.

A configuração original da task fixava apenas `LLM_B_PROFILE=sdk` e deixava `COPILOT_MODEL` herdado. A task agora define `COPILOT_MODEL=auto` explicitamente, para que um valor ambiental obsoleto não controle o modelo inicial dessa superfície. O launcher genérico continua aceitando overrides explícitos fora dessa task.

Existe ainda uma lacuna concreta: se um modelo explícito chega ao preflight e não aparece em `listModels()`, o código registra warning mas não transforma `modelValidated=false` em erro de boot.

**Diagnóstico final:** a causa próxima foi confirmada: o ambiente consultado contém `COPILOT_MODEL=gpt-4.1`; antes da correção, o launcher preservava esse valor e o initializer o usaria como modelo solicitado no perfil SDK. A origem que exportou a variável e o ambiente da task real não foram capturados. O loader do terminal não lê `.env.production`; a task VS Code agora fixa `auto`, impedindo que a variável herdada selecione GPT-4.1 nessa rota. A hipótese de Auto nativo escolher GPT-4.1 segue sem evidência e não é a explicação sustentada pelo código/documentação atuais.

---

## 2. Revisão da auditoria inicial de maio

A auditoria inicial identificou corretamente que o bootstrap possui fallback para `auto` e que uma entrada em `KNOWN_MODELS` não prova disponibilidade remota. Entretanto, algumas conclusões extrapolam a evidência disponível:

| Alegação inicial | Evidência desta revisão | Conclusão atualizada |
|---|---|---|
| O SDK nativo provavelmente resolve `auto` para GPT-4.1 antes do primeiro prompt | A inicialização preserva `auto`; a documentação do GitHub descreve Auto como seleção baseada na tarefa, disponibilidade e políticas; GPT-4.1 está depreciado e ausente da lista atual | Hipótese sem suporte; baixa plausibilidade segundo a documentação atual. Não há evidência de seleção concreta no boot. |
| Cache local pode reter GPT-4.1 e selecioná-lo no boot | Não foi encontrado call site de `resolveModelIdAuto` no caminho terminal → initializer; a sessão usa o parâmetro de modelo de ambiente/configuração | A existência do cache ou do catálogo não prova que ele governe a sessão inicial; não é causa demonstrada. |
| O default é sempre `auto` | O bootstrap só atribui `auto` quando `COPILOT_MODEL` está ausente/nullish; a task herda o ambiente do VS Code/DevContainer, e o DevContainer usa `--env-file .env.development` | Default é `auto` **condicional**. Ambiente herdado (inclusive potencialmente `.env.development`) ou `.env.local` pode substituí-lo; o `.env` raiz não é lido diretamente por esse entrypoint. |
| O valor concreto GPT-4.1 pode ser resultado nativo de Auto | Docs atuais dizem que Auto escolhe entre modelos suportados, sujeitos ao plano e políticas; GPT-4.1 não consta entre eles | O comportamento não é esperado pela política/documentação atual. Ainda é necessário observar o runtime real para confirmar o que a interface está exibindo. |

A auditoria de maio também não examinou a precedência específica do `.env.local` usado pelo entrypoint atual e não destacou que o preflight deixa o boot prosseguir após uma validação negativa do modelo.

---

## 3. Fluxo efetivo de inicialização

### 3.1 Task e bootstrap

1. `.vscode/tasks.json` define `LLM_B_PROFILE=sdk` e `COPILOT_MODEL=auto` na task `terminal:llm-b` (linhas 430–457). O valor explícito `auto` foi adicionado nesta rodada para neutralizar `COPILOT_MODEL` herdado.
2. `package.json` executa `node --strip-types src/copilot/terminal/bootstrap.js` e não define `COPILOT_MODEL` no script (linha 939).
3. `terminal/bootstrap.js` captura `LLM_B_PROFILE` antes de carregar dotenv; depois aplica o perfil SDK, desativa BYOK para esse perfil e executa `process.env['COPILOT_MODEL'] ??= 'auto'` (linhas 17–32).
4. `terminal/bootstrap-dotenv-loader.js` carrega **somente `.env.local`**, com `override: false`. Assim, uma variável já herdada pelo processo tem precedência sobre o arquivo; o `.env.local` preenche a variável se ela ainda não existir. `config/env.js` apenas lê `COPILOT_MODEL`; não carrega dotenv.
5. A task do VS Code fixa perfil e modelo; `COPILOT_MODEL=auto` prevalece sobre o valor ambiental herdado nessa task. O ambiente da task real não foi capturado; o `devcontainer.json` também injeta `.env.development` no ambiente do container via `runArgs`.

### 3.2 Precedência observada para `COPILOT_MODEL`

| Origem | Efeito no boot |
|---|---|
| Task VS Code `terminal:llm-b` | Define `COPILOT_MODEL=auto` em `options.env`, prevalecendo sobre o valor herdado; `.env.local` não sobrescreve esse valor (`override: false`). |
| Ambiente herdado em execução direta do launcher | Prevalece sobre dotenv; o launcher não o substitui. O ambiente do processo de diagnóstico tinha `COPILOT_MODEL=gpt-4.1`; a origem não foi determinada. |
| `.env.local` em execução direta do launcher | Carregado com `override: false`; define o valor somente quando ele não veio do processo pai. |
| Nenhum valor definido após dotenv em execução direta | Bootstrap aplica `auto`. |
| `.env.production` | O loader geral usa esse arquivo somente com `NODE_ENV=production`; o bootstrap do terminal não importa esse loader. O processo de diagnóstico observado estava em `NODE_ENV=development`. |
| `.env` raiz | Não é carregado diretamente pelo bootstrap da task; só teria efeito se outro mecanismo exportasse o valor ao processo. |

A task VS Code agora atribui `COPILOT_MODEL=auto`; o script npm não define o modelo, e a busca não encontrou essa chave em `.devcontainer/devcontainer.json`. Isso exclui atribuição explícita no script e no DevContainer versionado, não variáveis herdadas em chamadas diretas nem o conteúdo não inspecionado de `.env.development`/`.env.local`.

### 3.3 Modelo que chega ao SDK

Em `agent/session/initializers/initializer.js` (aprox. linhas 780–820), quando `LLM_B_BOOT_PROFILE` está definido, a rota persistida do Model Gateway não é usada como rota de inicialização. O modelo solicitado vem de `process.env['COPILOT_MODEL']`, com fallback para o default do SDK (`auto`). O modelo calculado é passado nas opções de criação/retomada. `sdk/session/lifecycle.js` preserva `model: 'auto'` até o SDK, tanto em create quanto em resume.

Depois da operação, o initializer guarda separadamente `configuredModel` e `effectiveModel`; quando o modelo solicitado é `auto`, conserva `auto` como valor local, sem inferir qual modelo foi usado internamente pelo serviço para uma solicitação futura (aprox. linhas 995–1035). Logo, `auto` na configuração local **não identifica por si só** o modelo que responderá a um turno.

### 3.4 Limite do preflight

`runCopilotSdkBootPreflight` recebe o modelo configurado. Para `auto`, considera-o validado sem consultar um modelo concreto. Para um modelo explícito, consulta `client.listModels()` e, se não o encontrar, adiciona um warning. O campo `report.ok` depende de ping e ausência de erros; `modelValidated=false` fica como warning. O handler `sdk-preflight` em `boot/runtime-bootstrap.js` armazena o relatório e segue para as demais fases, sem rejeitar especificamente esse resultado.

Assim, se `COPILOT_MODEL` estiver explicitamente em `gpt-4.1` e esse ID não estiver disponível para a conta/CLI, há evidência de que o preflight avisa, mas não bloqueia o boot por esse motivo. A sessão ainda pode tentar usar o modelo configurado e falhar posteriormente. Isso é uma lacuna de validação; não prova que seja a origem do relato.

### 3.5 `.env.production` versus ambiente do DevContainer

`src/core/env_bootstrap.js` carrega `.env`, depois `.env.${NODE_ENV}` e overrides locais. Esse módulo é usado pelos processos da aplicação principal (`src/main.js`, `src/server/main.js` e `src/core/config.js`), não pelo grafo de boot `src/copilot/terminal`. Logo, a atribuição informada em `.env.production` só afeta os processos que importam o loader genérico com `NODE_ENV=production`; ela não chega automaticamente a um processo irmão da task.

O processo de diagnóstico consultado recebeu `NODE_ENV=development`, `COPILOT_MODEL=gpt-4.1` e `COPILOT_OPERATIONAL_PROFILE=production`. Portanto, nem mesmo o loader genérico escolheria `.env.production` com aquele `NODE_ENV`; o campo `COPILOT_OPERATIONAL_PROFILE` não é um seletor de arquivo dotenv. O valor de `COPILOT_MODEL` já estava no ambiente do processo, mas não foi possível atribuí-lo a uma origem específica.

`.devcontainer/devcontainer.json` (linhas 1398–1399) configura `runArgs` com Docker `--env-file ${localWorkspaceFolder}/.env.development`, e sua `remoteEnv` define `NODE_ENV` a partir do host com fallback `development`. O conteúdo de `.env.development` não foi inspecionado; assim, sua participação no valor herdado permanece uma possibilidade, não uma conclusão. A task `terminal:llm-b` agora remove a ambiguidade no limite de entrada ao fixar `COPILOT_MODEL=auto`.

A cadeia causal identificada é: **ambiente herdado contém `COPILOT_MODEL=gpt-4.1` → launcher preservava o valor por `??= 'auto'` → perfil de boot SDK seleciona `process.env.COPILOT_MODEL` → initializer envia GPT-4.1 como modelo solicitado**. A correção local fixa `auto` na task VS Code; ela não altera `.env.production` nem muda o contrato de chamadas diretas ao launcher.

---

## 4. O que as referências a GPT-4.1 significam

A busca atual em `src/copilot` encontrou usos em categorias diferentes. Eles não devem ser tratados como equivalentes a uma seleção inicial da task:

| Local | Natureza observada | Relação com o boot da task |
|---|---|---|
| `sdk/models/known-models.js` | Metadados estáticos para GPT-4.1, mini e nano | Não demonstra que o ID esteja disponível no Copilot nem que seja selecionado no boot. Catálogo local não é autoridade de disponibilidade. |
| `sdk/constants.js` e `hooks/presets/profiles.js` | `DEFAULT_DIAGNOSTIC_MODEL='gpt-4.1-mini'` usado em configuração de diagnóstico/teste | Fluxo distinto do terminal interativo principal. |
| `conversation-hub/orchestrator.js` | JSDoc de `SendToLlmBOpts.model` menciona default GPT-4.1 | Documentação desatualizada: o pipeline calcula o rótulo de modelo a partir do agente/opção/configuração; o `model` não é passado às estratégias que invocam a sessão. No pipeline, esse campo serve ao registro do turno, não seleciona a sessão. |
| JSDoc e exemplos em `config/session-config.js`, `sdk/session/lifecycle.js`, `agent/always-alive.js`, `agent/facades/agent-model-config.js`, `hooks/factory.js`, `server/routes/sdk/session-crud.js`, `conversation-hub/store-helpers.js` e `sdk/models/registry.js` | Exemplos de IDs explícitos, tipos e schemas/documentação de API | Referências documentais; não são evidência de uma escolha automática no bootstrap. |
| `tools/task/task-tools.js` | Exemplo `gpt-4.1` em campo opcional de modelo de tarefa | Entrada de tarefa/subfluxo, não default da sessão principal `terminal:llm-b`. |
| Documentos de auditoria/guias históricos em `src/copilot/docs/` | Exemplos, recomendações e snapshots de época | Podem confundir operadores se tratados como catálogo atual; não são evidência de seleção no boot. |
| `sdk/models/helpers.js` e seletor local | Helpers de listagem/resolução e cache | Não foi encontrado uso operacional de `resolveModelIdAuto` no caminho de inicialização da task; existência não demonstra causalidade. |
| `sdk/models/auto-policy.js` | Preferência local advisory para outro modelo e autoridade de seleção atribuída ao Copilot | A política declara que não força preferência. A preferência local não prova o modelo efetivamente selecionado pelo serviço. |

Evitar uma remoção global e indiscriminada de GPT-4.1 do catálogo: o identificador pode ter semântica diferente em provedores BYOK/genéricos. A correção futura precisa distinguir disponibilidade por provider/rota Copilot da existência de um modelo em outro provider.

---

## 5. Evidências externas e estado operacional

### Documentação oficial consultada em 2026-12-28

- [GitHub Changelog — GPT-4.1 deprecated](https://github.blog/changelog/2026-06-02-gpt-4-1-deprecated/): informa que GPT-4.1 foi depreciado em todas as experiências GitHub Copilot a partir de 2026-06-01 e sugere GPT-5.5.
- [GitHub Docs — Supported AI models in GitHub Copilot](https://docs.github.com/en/copilot/reference/ai-models/supported-models): a lista consultada não contém GPT-4.1; a seção Auto lista os modelos elegíveis e indica GPT-5.3-Codex como modelo de longo suporte no caso de nenhum outro estar disponível, sujeito a políticas e disponibilidade.
- [GitHub Docs — About Copilot auto model selection](https://docs.github.com/en/copilot/concepts/models/auto-model-selection): descreve a seleção automática com base na tarefa, disponibilidade/saúde e políticas/assinatura; a disponibilidade pode mudar. A documentação não sustenta que o SDK escolha GPT-4.1 no boot antes de haver um turno.

Context7 não estava disponível nesta investigação; foi usado o fallback para documentação oficial do GitHub.

### Runtime consultado

A consulta read-only ao Model Gateway em 2026-12-28 registrou o runtime desta sessão com modelo local `auto` e provider `github-copilot-sdk`. Isso não é uma reprodução de uma nova inicialização da task do usuário, nem identifica o modelo concreto atendendo uma solicitação. A consulta também mostrou avisos operacionais do Gateway (snapshot antigo e standby plan ausente), que não estabelecem relação causal com GPT-4.1 e não são tratados como causa.

### Limitações explícitas

- O conteúdo de `.env`, `.env.production`, `.env.development` e `.env.local` não foi lido: a superfície de arquivo bloqueou o acesso aos arquivos protegidos. Não foi tentado contornar essa proteção. O usuário forneceu `COPILOT_MODEL=gpt-4.1` em `.env` e `.env.production`; o processo de diagnóstico também expôs esse valor sem revelar outras variáveis.
- O ambiente do processo real iniciado pela task VS Code não foi capturado; o diagnóstico observou somente o processo de shell criado pela ferramenta.
- Não foi iniciada outra instância de `terminal:llm-b` nem enviado turno de teste. Um turno live pode consumir uma solicitação paga (PR/AI credits) e não foi solicitado para esta investigação.
- Nenhum resultado de UI/CLI exibindo literalmente `gpt-4.1` foi capturado; o sintoma permanece relato do usuário, sem reprodução nesta sessão.

---

## 6. Hipóteses classificadas

| Hipótese | Evidência a favor | Evidência contra / pendências | Confiança atual |
|---|---|---|---|
| O ambiente herdado contém `COPILOT_MODEL=gpt-4.1` e pode contaminar a task | Valor confirmado no processo de diagnóstico; task original não sobrescrevia a variável; launcher preserva e initializer usa o modelo | A task VS Code real não foi iniciada nesta auditoria; origem ambiental exata não foi determinada | **Causa próxima confirmada no processo consultado; task corrigida para Auto** |
| `.env.production` é carregado diretamente pelo bootstrap da task | Usuário confirmou a variável nesse arquivo; loader genérico reconhece `.env.${NODE_ENV}` | LLM-B não importa `src/core/env_bootstrap.js`; ambiente observado tem `NODE_ENV=development`; `COPILOT_OPERATIONAL_PROFILE=production` não altera `NODE_ENV` | **Não sustentada como caminho direto** |
| `.env.development`, host/VS Code ou outra camada exporta o valor herdado | DevContainer injeta `.env.development`; ambiente de diagnóstico recebeu `COPILOT_MODEL=gpt-4.1` | Conteúdo dos arquivos protegidos e origem exata não foram inspecionados | **Possível; origem pendente** |
| Rótulo/estado antigo na apresentação ou no histórico | O runtime pode retomar sessão; há rótulos e histórico além da configuração local | O boot SDK passa `auto` e ignora rota BYOK persistida; não foi capturada a tela/linha com GPT-4.1 | **Possível, baixa evidência** |
| Seleção nativa de Auto para GPT-4.1 | O SDK é a autoridade de roteamento quando recebe `auto` | Docs atuais deprecation e supported models excluem GPT-4.1; não há observação de turno que prove essa resolução | **Baixa; não sustentada** |
| Cache ou `KNOWN_MODELS` causa a escolha | Catálogo/cache contêm referências a modelos | Não há caminho demonstrado do cache/seletor para a seleção inicial; initializer recebe modelo da configuração | **Não demonstrada** |
| JSDoc do ConversationHub define o modelo real | Há texto legado “default: gpt-4.1” | O valor está no JSDoc; o pipeline não o aplica como parâmetro da sessão | **Descartada como causa direta do boot** |

---

## 7. Roadmap de execução e próximos passos

### Fase 0 — Confirmar a origem sem expor segredos

1. O processo de shell de diagnóstico já confirmou apenas `NODE_ENV`, `COPILOT_MODEL` e `COPILOT_OPERATIONAL_PROFILE`; esse resultado não foi confundido com captura da task.
2. Após reiniciar a task, verificar o modelo configurado pelo status/preflight sem imprimir o restante do ambiente nem enviar prompt.
3. Se ainda necessário localizar a origem, comparar localmente somente `COPILOT_MODEL` nas fontes candidatas (`.env.production`, `.env.development`, `.env.local` e ambiente herdado), sem compartilhar arquivos/credenciais.
4. Capturar a saída exata em que GPT-4.1 aparece: status inicial, `/model`, lista de modelos ou histórico de turno. Distinguir “modelo configurado”, “modelo solicitado”, “modelo anunciado pela UI” e modelo associado a uma resposta real.
5. Conferir os logs do preflight (`modelConfigured`, `modelValidated`, warnings) e comparar com o estado exibido pelo terminal.

**Critério de saída:** determinar se a variável chega ao processo real da task e por qual camada; separar a linha informada em `.env`/`.env.production` de valores que podem chegar pelo ambiente do container. Não inferir origem por uma linha de catálogo.

### Fase 1 — Fixar o contrato da task [executada]

1. A task VS Code `terminal:llm-b` agora define `COPILOT_MODEL=auto` explicitamente junto de `LLM_B_PROFILE=sdk`, evitando que ambiente herdado substitua a política inicial.
2. Foi adicionado teste de contrato para impedir a remoção acidental desse override.
3. Chamadas diretas a `npm run terminal:llm-b` fora da task continuam respeitando overrides do processo e `.env.local`; esta alteração é limitada à superfície solicitada.

**Critério de saída:** nenhuma configuração herdada não intencional altera silenciosamente o modelo inicial da task.

### Fase 2 — Corrigir a validação de modelos obsoletos

1. Revisar o contrato de `runCopilotSdkBootPreflight`: `modelValidated=false` não deve ser apresentado como boot plenamente válido.
2. Para modelo explícito indisponível/depreciado, interromper com erro semântico claro ou exigir escolha explícita de `auto`/modelo suportado; não trocar silenciosamente o modelo por outro.
3. Manter `auto` como caso nativo distinto: ele não deve ser “validado” como se `listModels()` tivesse identificado o modelo concreto de cada turno.

**Critério de saída:** um ID explicitamente inválido não chega à sessão sem decisão visível do operador.

### Fase 3 — Alinhar metadados e documentação

1. Corrigir o JSDoc legado do ConversationHub que descreve GPT-4.1 como default.
2. Auditar exemplos e guias que apresentem GPT-4.1 como modelo atual do GitHub Copilot.
3. Modelar disponibilidade/depreciação por provider e superfície; não remover automaticamente um ID global que possa continuar válido em um provider BYOK diferente.
4. Revisar a preferência advisory de Auto para evitar uma preferência local antiga ser confundida com a escolha efetiva do GitHub Copilot.

**Critério de saída:** documentação e projections distinguem modelo histórico, catálogo genérico, rota suportada e seleção efetiva.

### Fase 4 — Regressões e validação operacional

O contrato da task (`COPILOT_MODEL=auto`) tem teste focalizado, executado com sucesso nesta rodada. Permanecem como cobertura futura: perfil SDK ignorando rota BYOK persistida; `auto` atravessando create/resume; preflight de modelo explícito indisponível; e ausência de efeito seletor/cache/metadata do Hub no modelo da sessão principal.

Após reiniciar a task, executar um smoke de boot sem turno e conferir status/preflight. Qualquer smoke que envie um prompt deve ser tratado como potencial PR/consumo de créditos e autorizado antes. Para provar o modelo real de uma resposta, usar evidência de uso/evento do serviço, não apenas `configuredModel='auto'` nem texto de catálogo.

**Critério de saída:** a task inicia com o modelo solicitado conforme o contrato, rejeita configuração obsoleta de modo explícito e a telemetria distingue o solicitado do efetivamente observado.

---

## 8. Decisão desta auditoria

A task VS Code foi alterada para iniciar explicitamente em `auto`, e o novo teste protege esse contrato. A variável herdada `COPILOT_MODEL=gpt-4.1` foi observada no processo de diagnóstico e seria preservada pelo launcher, mas a origem exata e o ambiente de uma task recém-iniciada não foram capturados. `.env.production` não é carregado diretamente pelo caminho LLM-B; não foi editado por ser configuração local protegida e não ser o owner comprovado dessa task. O próximo passo é reiniciar a task e conferir o status/preflight sem enviar prompt; a origem global da variável permanece uma investigação separada.
