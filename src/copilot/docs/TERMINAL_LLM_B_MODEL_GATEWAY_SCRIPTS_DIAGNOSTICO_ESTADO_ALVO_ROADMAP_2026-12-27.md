# `terminal:llm-b` e Model Gateway: diagnóstico, estado-alvo e roadmap

Data: 2026-12-27 · Ramo: `main` · `HEAD`: `281e1a6a8` · Escopo: `src/copilot` (terminal, Model Gateway e testes de script)

## Seleção interativa e automática

O [guia de uso do terminal](TERMINAL_LLM_B_COPILOT_BYOK_GUIA_2026-12-28.md) registra o novo fluxo. A task volta ao Copilot na abertura, sem descartar o histórico. A execução real de `/byok connect` rejeitou duas rotas e aprovou OpenRouter. A reabertura preservou a identidade da sessão. A sonda de admissão do cenário integrado também aprovou o perfil local. O bloqueio histórico descrito abaixo ocorreu antes dessa alteração e continua relevante para o seletor restrito ao catálogo.

## Atualização de 2026-12-28

O diagnóstico abaixo registra a situação no commit de origem. Os itens marcados no roteiro indicam trabalho executado desde então. A reorganização de `byok.js` permanece adiada por decisão do operador.

- Migrados pacote, runtime, configuração de cliente e sessão, ferramentas e eventos para `@microsoft/copilot-sdk@2.0.16`. O adaptador separa o identificador qualificado do modelo enviado ao provedor. O retorno à rota nativa limpa explicitamente o provedor persistido.
- Uma sessão permanente recebe nome na criação para que possa ser retomada antes da primeira inferência. A troca de rota exige o mesmo identificador. O histórico de falhas continua disponível e a decisão operacional usa a revisão atual do vínculo.
- Validados 129 schemas de entrada, inclusive os 14 de workspace. Campos com valores padrão continuam opcionais. Ausência de autenticação nativa confirmada bloqueia o estado pronto. A auditoria externa identifica verificações que dependem do processo do terminal.
- No DevContainer, o turno real nativo passou em 94 critérios e o controle BYOK local em 32. A sequência Copilot → OpenRouter → Copilot manteve o identificador e retornou PONG na rota intermediária. Uma sonda independente do OpenRouter executou duas ferramentas.
- O cenário `model-gateway-tools-readonly` pelo Copilot passou em 105 de 105 critérios em duas execuções. A ferramenta de planejamento passou a usar uma única leitura de catálogo por operação, incluindo o histórico necessário às sondas. Instâncias compartilhadas continuam lendo dados atuais. As durações observadas de 99,6 s e 11,6 s incluem condições de cache diferentes e não constituem um benchmark controlado.
- A suíte completa do Copilot aprovou 7.517 testes e ignorou 28. Depois da otimização foram repetidos os testes de controle, gateway e apresentação. A tipagem estrita de produção passou. A checagem de tipos agregada dos testes unitários apontou 303 erros em outros arquivos, principalmente de MCP e scripts de análise.
- A seleção automática do cenário BYOK real usou cinco tentativas com limite de 22 segundos por sonda. Z.ai, Chutes e a API Gemini não forneceram uma rota aprovada. O terminal não abriu uma sessão nessa simulação. A rota OpenRouter foi validada separadamente pelo nome de perfil e a operação nativa permanece independente dessas credenciais.
- O perfil Kilo devolveu 401. A API de modelos Gemini rejeitou a chave configurada. Outras rotas apresentaram limites de contexto, descontinuação ou timeout. O teste de admissão automática não encontrou rota elegível nessa tentativa. Uma seleção de catálogo, mesmo válida, não autoriza prometer disponibilidade de terceiros.

Consulte [o guia de operação](../../../scripts/model-gateway/README.md) para configuração, validação e diagnóstico.

## 0. Síntese

A premissa adotada é a de que testes unitários, typecheck e lint estão verdes. Eles **não foram reexecutados** e não são objeto deste exame. O que se investigou foi a camada que essa tríade não alcança: os scripts.

Três conclusões:

1. **A LLM-B sobe com 14 ferramentas sem parâmetros.** É o defeito mais grave encontrado, tem causa identificada e correção de duas linhas, verificada em cópia descartável.
2. **Os sinais de prontidão dizem menos do que aparentam.** `readiness` declara `READY 14/14`, o boot anuncia “LLM-B pronta” e o smoke sai com código 0, sem que nenhum deles observe o defeito acima.
3. **Há portões de script vermelhos no DevContainer**, e a maior parte deles não está no CI.

## 1. Método e limites da evidência

| Rótulo | Significado |
| --- | --- |
| **[DC]** | Confirmado no DevContainer pelo conector MCP (Node `v24.22.3`) |
| **[CL]** | Reproduzido em clone público do mesmo `HEAD`, sem `.env`, sem credenciais, Node 24.15.0 e 24.22.3, `npm ci --legacy-peer-deps` |
| **[COD]** | Leitura de código |
| **[HIP]** | Hipótese ainda por provar |

Não se executou turno real de modelo, `--auto-probe`, `refresh` nem `metadata:build`, pois consomem créditos, tocam provedores ou gravam estado. O boot do terminal foi feito apenas no clone.

O conector entrega ao cliente usado nesta sessão apenas um resumo na maioria das ferramentas (ver §8). Por isso o DevContainer serviu a confirmações binárias, e a leitura detalhada veio do clone.

O worktree já trazia `.vscode/settings.json` modificado e um documento não rastreado (`WORKSPACE_MCP_TOOLS_INFRA_IO_REAUDITORIA_…_2026-08-28.md`). Nenhum dos dois foi tocado.

## 2. Onde se está pisando

### 2.1 Cadeia de embarque

```
npm run terminal:llm-b
  └─ terminal/bootstrap.js            dotenv → compile cache
      └─ bootstrap-runtime.js         grafo pesado do runtime
          ├─ agent/                   ciclo de vida da sessão permanente
          ├─ model-gateway/           provedor, modelo, rota, saúde, política
          ├─ sdk/session              contrato vanilla do Copilot SDK
          ├─ terminal/                REPL ou headless (POST :3009/inject)
          └─ tools                    129 ferramentas registradas no boot [CL]
```

Sem TTY, o terminal entra em modo headless e desativa o REPL [CL].

### 2.2 Dimensões

| Subsistema | Arquivos `.js` | Linhas |
| --- | ---: | ---: |
| `mcp/` | 402 | 89.734 |
| `terminal/` | 197 | 62.694 |
| `model-gateway/` | 204 | 52.884 |
| `infra/` | 525 | 42.795 |
| `agent/` | 188 | 27.234 |
| `sdk/` | 76 | 22.014 |

Maiores pontos de concentração: `terminal/commands/byok.js` (8.614), `model-gateway/catalog/sqlite-catalog-store.js` (3.865), `terminal/commands/session.js` (3.194), `terminal/commands/sdk.js` (2.858). O harness `scripts/model-gateway/commands/model-gateway-terminal-llm-b-live-test.mjs` tem **10.031 linhas**.

### 2.3 O papel fundamental do Model Gateway

O gateway é o **plano de controle** da LLM-B: decide qual vínculo de provedor e modelo usar e o projeta em objetos compatíveis com o SDK. Não substitui o `sdk/session`, que detém o contrato de sessão. O terminal deve renderizar projeções e acionar sondas ou trocas, sem se tornar dono perene da saúde dos provedores.

Invariante normativa (roadmap canônico de 2026-06-15, §1.1): trocar modelo, rota, provedor ou perfil **não autoriza criar outra sessão**; sem capacidade de rebind vivo, a falha é explícita. Toda proposta abaixo se subordina a essa regra.

A autoridade documental continua sendo `docs/model-gateway/CANONICAL_MODEL_GATEWAY_LLM_B_CONTROL_PLANE_AUDIT_AND_ROADMAP_2026-06-15.md`. O presente texto é um recorte sobre os scripts e não a revoga.

## 3. Estado atual dos testes de script

### 3.1 Portões

| Script | Resultado | Evidência |
| --- | --- | --- |
| `check:copilot:fs-mutation-boundaries` | **falha** | [DC][CL] |
| `check:copilot:configured-fs-grants` | **falha** | [DC][CL] |
| `analyze:events:ssot:strict` | **falha** (25 strings) | [DC][CL] |
| `check:copilot:guardrails` (agregado) | **falha**, pois inclui os dois primeiros | [COD][CL] |
| `copilot:*:cold-import:baseline:check` | passa em 24.22.3, **falha em 24.15.0** | [DC][CL] |
| `copilot:architecture:check` | passa (24.22.3) | [CL] |
| demais `check:copilot:*`, `check:crude`, `analyze:arch:layers`, `arch:global:strict`, `copilot:docs:check` | passam | [CL] |
| `test:copilot:integration` | 12 passam, 5 pendentes | [CL] |
| `test:copilot:regression` | 31/31 | [CL] |

### 3.2 Terminal e Model Gateway

| Script | Resultado |
| --- | --- |
| `llmb_live_readiness` | `READY 14/14`, rotas 3/3 [DC] |
| `terminal:llm-b` (boot, headless) | chega a “LLM-B pronta” sem autenticação [CL] |
| `terminal:llm-b:live-test --dry-run` | passa [CL] |
| `terminal:llm-b:live-test --control-only` | 26/27; falha `no-terminal-errors` [CL] |
| `terminal:aux-libs:smoke` | código 0, com avisos de schema [CL] |
| `model-gateway:live:readiness` e `live:plan` sem catálogo | exceção `ENOENT` crua [CL] |
| `model-gateway:auto:ready`, `auto:doctor`, `operator-ready`, `ops` sem catálogo | `ok:false` com **código 0** [CL] |

A falha do `control-only` decorre de `JWT_SECRET` ausente no clone; é ambiental. Não se deve inferir que ocorra no DevContainer.

## 4. Achados

### F1 · P0 · Quatorze ferramentas registradas sem schema [DC][CL]

**Sintoma.** 14 avisos no boot: `usa Zod schema mas 'zod-to-json-schema' não está disponível. Tool será registrada sem parâmetros.` Atingem `workspace_index_{build,status,search,find_symbol,invalidate}`, `workspace_find_imports`, `workspace_parse_file` e sete `workspace_scope_*`.

**Causa.** `tools/file/index-tools.js` e `tools/file/scope-tools.js` importam `z` de `zod/v3`. Em `sdk/tools/core.js`, a conversão nativa exige a API do Zod 4; o ramo de reserva depende de `zod-to-json-schema`, que **não consta do `package-lock.json`** e não resolve no DevContainer. Logo, o ramo jamais pode funcionar.

**Efeito.** O modelo recebe essas ferramentas sem saber que argumentos aceitam. Justamente a família de índice e escopo, que o próprio terminal recomenda como caminho preferencial.

**Correção verificada.** Trocar o import para `'zod'` nos dois arquivos: 14/14 ferramentas passam a expor `properties` [CL]. `tools/infra/tool-factory.js` e `sdk/tools/core.js` também referem `zod/v3`; convém revisar se apenas para tipos.

**Prevenção.** Um teste que percorra o registro inteiro e exija schema de objeto em toda ferramenta; e, no registro, converter o aviso em erro.

### F2 · P0 · Prontidão declarada sem prova correspondente [CL][COD]

- O preflight avisa “Usuário não autenticado no Copilot — sessão pode falhar”, e em seguida o terminal imprime “LLM-B pronta · pode começar”. Em `terminal/dialog/engine.js`, o `onReady` imprime o sucesso sem consultar o preflight.
- O `readiness` 14/14 não inspeciona schemas de ferramentas.
- O harness e o smoke toleram os 14 avisos.

**Efeito.** Verde não significa utilizável. Esta é a causa de F1 ter sobrevivido.

**Alvo.** Três estados explícitos (`pronta`, `degradada`, `bloqueada`), cada qual com motivo, derivados de autenticação, registro de ferramentas, namespaces do hub e catálogo.

### F3 · P1 · Fronteiras de filesystem [DC][CL]

- `infra/platform/process/introspection/linux-argv.js:58` e `resources.js:66` são acusados de `open:mutating`, mas abrem com `O_RDONLY | O_NOFOLLOW`. Tudo indica **falso positivo do verificador** [COD]. Corrigir o classificador para reconhecer flags somente-leitura, com fixture negativa; não convém simplesmente criar exceção.
- `mcp/auth/issuer/owner-consent.js` usa `createConfiguredFsGrant` e não está classificado na política. Exige revisão de segurança antes da inclusão, pois pertence ao consentimento OAuth.

### F4 · P1 · SSOT de eventos [DC][CL]

25 literais de evento acionáveis, entre eles em `agent/dialog/wiring/user-input-handler.js` e `agent/lifecycle/model-gateway-turn-boundary.js`. O segundo está na própria costura entre agente e gateway, onde um nome divergente silencia a promoção diferida de rota [HIP quanto ao efeito].

### F5 · P1 · Baseline amarrada a um patch exato do Node [CL]

A baseline exige `v24.22.3`; `volta` fixa 24.15.0, `engines` aceita `>=24.15.0`, `.nvmrc` e o CI usam `24` flutuante. Um novo patch do Node 24 tende a avermelhar `copilot:architecture:check`, que roda no CI, sem mudança de código.

**Alvo.** Fixar a mesma versão em todos os lugares **ou** comparar por linha maior/menor com tolerância declarada.

### F6 · P1 · Partida a frio e semântica de saída do gateway [CL]

- Sem `data/copilot/model-gateway/catalog.json`, `live:readiness` estoura com pilha de `ENOENT` em vez de dizer qual comando constrói o catálogo.
- Os comandos `auto:*`, `operator-ready` e `ops` só devolvem código não zero com `--fail`. Como relatório é defensável; como portão, é armadilha.

### F7 · P1 · Cobertura de CI [COD]

`ci.yml` executa `copilot:architecture:check` e `check:copilot:io-l2-canary`. Não encontrei nos workflows `check:copilot:guardrails`, o boot do terminal nem scripts `model-gateway:*`. O que não se executa apodrece.

### F8 · P2 · Testes órfãos [CL]

`test_always_alive_lifecycle.spec.js` e `test_session_e2e.spec.js` estão em `describe.skip` porque o módulo de origem foi removido. A suíte de integração aprova sem cobrir o ciclo de vida permanente, que é a razão de ser do projeto.

### F9 · P2 estratégico · SDK depreciado [CL e fontes externas]

`@github/copilot-sdk@1.0.34` está marcado como depreciado; o sucessor é `@microsoft/copilot-sdk` (2.0.16 no npm nesta data). Guia: <https://github.com/microsoft/copilot-sdk/blob/main/docs/v2-breaking-changes.md>. O anúncio do GitHub (2026-10-28) falava em transição por fases, sem mudança imediata obrigatória.

Pontos que atingem este repositório:

| Mudança no v2 | Impacto local |
| --- | --- |
| Runtime em processo por padrão, sem isolamento de falha | Num agente permanente, selecionar **stdio** explicitamente |
| `RuntimeConnection.forUri` removido | `sdk/session/lifecycle.js` usa-o; migrar para `forTcp(host, port)` |
| `mode` obrigatório no cliente | Revisar os `new CopilotClient` em `sdk/session/client.js` |
| Opções de sessão aninhadas | `buildSessionConfig` e correlatos |
| `provider` singular deixa de ser aceito; passa a `inference.providers` + `inference.models` | **Coração da projeção do Model Gateway** (`sdk/session/provider.js`, bindings) |
| Retomada exige reapresentar provedores, modelos e callbacks | Persistência de binding e reattach |
| Protocolo 4: SDK e runtime sobem juntos | Sem atualização parcial |

**[HIP]** Se todos os provedores elegíveis forem registrados na criação ou retomada, a troca poderia reduzir-se a selecionar `provider/id` na mesma sessão, simplificando o reattach. Precisa de prova viva; o guia adverte que `session.options.update` não aceita conexões nem definições de modelo.

### F10 · P2 · Concentração de complexidade [COD]

`byok.js` e o harness live reúnem parsing, política, I/O, renderização e critérios. O roadmap canônico já registra que a convergência dos casos de uso de `/byok` no domínio permanece aberta.

## 5. Estado-alvo

1. **Verdade na prontidão.** Um único serviço de domínio responde se a LLM-B é utilizável; boot, `/health`, MCP e harness consomem-no.
2. **Registro de ferramentas fail-closed.** Nenhuma ferramenta chega ao modelo sem schema.
3. **Escada de testes de script**, do hermético ao custoso:

| Degrau | Conteúdo | Quando |
| --- | --- | --- |
| S0 estático | guardrails, SSOT, arquitetura | todo PR |
| S1 boot hermético | sem rede nem credenciais, com SDK simulado, catálogo de fixture e segredo efêmero de teste | todo PR |
| S2 control-only | sessão real, sem turno de modelo | diário ou sob demanda autenticada |
| S3 turno real | BYOK e troca de rota | manual, com orçamento explícito |

4. **Gateway como única autoridade de rota**, com porta própria para a projeção no SDK, de modo que a migração v1→v2 fique confinada a um adaptador.
5. **Terminal como borda**: comandos finos; casos de uso no domínio.
6. **Harness decomposto** em executor, cenários declarativos, avaliadores e relatório.

## 6. Roadmap

Cada fase só se encerra com o critério de aceite demonstrado.

### Fase 0 — Restituir as ferramentas (P0)

- [x] Importar `z` de `zod` em `index-tools.js` e `scope-tools.js`.
- [x] Teste de invariante sobre todo o registro.
- [x] Promover o aviso de schema ausente a erro.

**Aceite:** boot sem o aviso; 14/14 com `properties`.

### Fase 1 — Prontidão honesta (P0)

- [x] Condicionar “LLM-B pronta” ao preflight.
- [x] Incluir no `readiness` autenticação, schemas e namespaces do hub.
- [x] Critério no harness que reprove avisos de registro.

**Aceite:** sem autenticação, o terminal declara `bloqueada`; com schema quebrado de propósito, `readiness` falha.

### Fase 2 — Zerar os portões vermelhos (P1)

- [x] Corrigir o classificador de `open` somente-leitura.
- [x] Revisar e classificar `owner-consent.js`.
- [x] Migrar os 25 literais para as constantes SSOT, a começar pela costura agente–gateway.
- [x] Unificar a política de versão do Node.

**Aceite:** `check:copilot:guardrails`, `analyze:events:ssot:strict` e `copilot:architecture:check` verdes.

### Fase 3 — Escada de scripts no CI (P1)

- [x] Criar o degrau S1 e um agregador (por exemplo, `test:copilot:scripts`, a criar).
- [x] Partida a frio do gateway com diagnóstico acionável.
- [x] Usar `--fail` onde o comando servir de portão.
- [x] Reescrever ou remover as duas suítes órfãs.

**Aceite:** um PR que reintroduza F1 ou F3 é reprovado pelo CI.

### Fase 4 — Desconcentrar (P2, parcial)

- [ ] Extrair de `byok.js`, um caso de uso por vez, para o domínio.
- [ ] Continuar a decomposição do harness. Comandos, ambiente e servidor da fixture BYOK foram extraídos sem mudar os critérios.

**Aceite:** paridade dos critérios antes e depois.

### Fase 5 — Copilot SDK v2 (P2, após as fases 0 a 3)

- [x] Inventariar os consumidores do SDK.
- [x] Isolar a porta de projeção gateway→SDK.
- [x] Spike: stdio explícito, `providers`/`models`, retomada a frio.
- [x] Prova viva da troca de provedor na mesma sessão.
- [x] Migrar o pacote e atualizar o roadmap canônico.

**Aceite:** S2 e S3 verdes, com o mesmo `sessionId` antes e depois da troca.

## 7. Riscos e pontos em aberto

- F1 devolve 14 schemas ao contexto: medir o acréscimo de tokens por turno.
- Não se verificou o estado recente das execuções no GitHub Actions (limite da API).
- O comportamento autenticado do boot no DevContainer não foi observado.
- Não houve auditoria linha a linha de `terminal/` nem de `model-gateway/`; a ausência de um achado não atesta saúde.

## 8. Apêndice: observação colateral sobre o conector MCP

Nesta sessão, `repo_read_file_chunks`, `repo_bulk_inspect`, `repo_tree` e `terminal_exec` devolveram texto apenas sumário, remetendo os dados a `structuredContent`, que o cliente não apresentou ao modelo. `git_inspect` (`view=show`) e `llmb_live_readiness` devolveram conteúdo útil. O commit `1e5ebf413` condiciona a entrega textual a registros Gemini verificados [HIP quanto a ser essa a causa]. Convém um teste de aceitação por cliente que verifique a leitura efetiva de um arquivo.
