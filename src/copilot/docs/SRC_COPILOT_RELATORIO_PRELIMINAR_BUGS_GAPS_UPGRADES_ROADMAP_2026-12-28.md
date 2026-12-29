# `src/copilot`: bugs, lacunas e oportunidades de evolução

> **RELATÓRIO PRELIMINAR. NÃO É ORDEM DE EXECUÇÃO.**
> Cada achado precisa ser validado (Fase V do roadmap) antes de virar código. A investigação foi feita por leitura e busca estática, por amostragem dirigida; não é auditoria linha a linha.

Data: 2026-12-28 · Base lida: `origin/main` em `a44897551`, com revalidação pontual em `40d98bb78`

## 1. Sumário

O risco que mais pesa não está no Model Gateway, mas na **porta HTTP local da LLM-B** (`:3009`): sem `LLM_B_TERMINAL_TOKEN`, que os arquivos de ambiente versionados não definem, ela aceita comandos sem autenticação, e há um caminho pelo qual uma página web qualquer poderia injetar instruções no agente. Em seguida vêm segredos versionados e uma fragilidade na abertura da sessão diante de ferramentas MCP externas.

| ID | Sev. | Achado | Evidência |
| --- | --- | --- | --- |
| S1 | P0 | API local aberta por padrão | COD |
| S2 | P0 | Injeção por requisição de origem cruzada (CSRF) | COD |
| S3 | P0 | `JWT_SECRET` de produção idêntico ao do exemplo | COD |
| B1 | P1 | Ferramenta MCP com objeto livre invalida a sessão | REP |
| B2 | P1 | Ferramenta MCP com schema vazio ou não objeto lança exceção | REP (conversão) |
| S4 | P1 | Ausência de validação de `Host` (DNS rebinding) | COD |
| S5 | P1 | Permissões aprovam tudo por padrão | COD |
| S6 | P1 | Webhooks permitem exportar eventos a URL pública | COD, a validar |
| B3 | P2 | Caminho de retomada não registra prontidão | COD |
| B4 | P2 | Harness aguarda apenas “LLM-B pronta” | COD |
| B5 | P2 | Prontidão pode envelhecer | COD |
| S7 | P2 | Limite de taxa do inject por socket não bloqueia | COD |

**Legenda:** *COD*, lido no código; *REP*, reproduzido em sonda isolada no clone; *HIP*, hipótese.

## 2. Segurança

### S1 · API local aberta por padrão (P0)

**Atual.** `server/middleware/auth.js`: sem token configurado, toda requisição passa. `boot/config.js` lê `LLM_B_TERMINAL_TOKEN` sem valor padrão; `.env.development` e `.env.production` não o definem (o ambiente real pode injetá-lo por outra via, o que se deve conferir). `COPILOT_SDK_ENABLED` é `true` por padrão e monta, entre outras:

- `POST /inject`, `POST /pipeline`
- `POST /sessions/:id/shell/exec`
- `POST /sessions/:id/permissions/:requestId`
- `POST /client/force-stop`, `POST /system/reset`
- `PUT /tools`, `PUT /skills` (sob `/config`)

O bind padrão é `127.0.0.1`, o que atenua mas não elimina: qualquer processo local alcança a porta. Não localizei guarda que impeça `LLM_B_TERMINAL_HOST` não-loopback sem token.

**Ideal.** Fail-closed: token efêmero gerado no boot quando ausente, gravado com permissão restrita e lido pelos clientes locais; recusa de partida em host não-loopback sem token.

### S2 · CSRF sobre `/inject` (P0)

**Atual.** `server/app.js` habilita `express.urlencoded` globalmente. Um formulário HTML de outra origem envia `application/x-www-form-urlencoded` sem preflight; o CORS impede **ler** a resposta, não **executar** a requisição. `injectBodySchema` aceita `message` textual e campos extras (`passthrough`). Somado a S1 e S5, uma página visitada no mesmo computador poderia dar ordens a um agente que dispõe de shell.

**Não foi explorado**; validar com página de teste inócua em ambiente isolado.

**Ideal.** Remover `urlencoded`, exigir `Content-Type: application/json` em métodos mutantes, rejeitar `Origin` não permitido no servidor (não só omitir cabeçalho) e exigir token.

### S3 · Segredos versionados (P0)

**Atual.** `.env.development` e `.env.production` estão rastreados pelo Git e contêm campos sensíveis preenchidos (`JWT_SECRET`, senhas de dashboard e, no de desenvolvimento, de bootstrap RBAC). O `JWT_SECRET` de `.env.production` é **idêntico** ao de `.env.example` (comparação por hash; nenhum valor é reproduzido aqui). O repositório pôde ser clonado anonimamente, logo tais valores são públicos. Quem conhecer o segredo pode forjar tokens do namespace `/copilot`, se esse valor estiver em uso.

**Ideal.** Rotacionar; desrastrear os arquivos; manter só exemplos com marcadores que o boot recuse; avaliar a limpeza do histórico (a rotação vem primeiro); adicionar varredura de segredos.

### S4 · `Host` não validado (P1)

Não há verificação de `Host` em `server/` ou `presentation/`. Sob DNS rebinding, uma origem hostil passa a ser “a mesma origem” e pode **ler** respostas, inclusive identificadores de sessão, abrindo as rotas `:id`. **Ideal:** lista de hosts admitidos.

### S5 · Aprovação irrestrita (P1)

`sdk/session/permission-controller.js` inicia com `approveAll`, e `lifecycle.js` recorre a ele quando não há handler. É escolha compreensível num agente autônomo, mas transforma qualquer falha de entrada em execução. **Ideal:** política por origem do turno (REPL humano, HTTP, socket, webhook), com shell e escrita sujeitos a regra mais estrita para origens remotas.

### S6 · Webhooks (P1, a validar)

`server/routes/webhooks.js` registra URL após `validateUrlString`. Sem token, um processo local (ou rebinding) poderia inscrever um destino público e receber eventos. Conferir que dados os eventos carregam, se há redirecionamento seguido, e se a validação resiste a nomes que resolvem para endereços privados. **Ideal:** allowlist, assinatura HMAC, payload mínimo.

### S7 · Inject por socket (P2)

Em `server/socket/hub-ns.js`, exceder a taxa apenas gera log (“operação liberada”). O filtro de `SYSTEM:` por expressão regular é defesa superficial contra injeção de prompt. O CORS do Socket.IO é `*`; o JWT o protege, desde que S3 seja resolvido. **Ideal:** limite efetivo, procedência estruturada da mensagem, origens explícitas.

**Ponto positivo:** o modo de autenticação MCP, quando desconhecido ou ausente, recai em `oauth`. O ingress do Model Gateway usa chave própria com comparação em tempo constante.

## 3. Correção funcional

### B1 · Objeto livre bloqueia a LLM-B (P1)

**Atual.** `boot/terminal-readiness.js#inspectSchemas` exige `properties`. JSON Schema não exige. `bridges/mcp-tool-schema.js` converte `{type:'object'}` em registro de chaves livres, sem `properties`; a sonda confirmou que é reprovado. Como `agent/lifecycle/setup/session-setup.js` lança erro quando há qualquer inválido, **uma ferramenta externa derruba a montagem de todas**.

**Ideal.** Aceitar `type:'object'` sem `properties`; continuar rejeitando ausência de schema.

### B2 · Schema vazio ou não objeto (P1)

`createSdkToolFromMcp` passa `inputSchema ?? {}` ao conversor, que produz um tipo sem schema de objeto; `buildTool` lança. A propagação até o boot é inferida (`mcpTools.map` sem isolamento) e deve ser validada ponta a ponta.

**Ideal.** Normalizar schema sem tipo para objeto; isolar cada ferramenta externa, omitindo a defeituosa com aviso. Ferramentas internas permanecem fail-closed.

### B3 · Prontidão na retomada (P2)

Em `terminal/dialog/engine.js#_tryStartDialogLoop`, o ramo `hasReadyProtocolQuestion()` retorna antes de `onReady`. A prontidão fica em `session:false`, e `/health` pode informar `blocked` numa sessão sadia. **Ideal:** uma função de anúncio chamada nos dois ramos.

### B4 · Harness e estados degradados (P2)

O harness live mantém laços que só avançam com “LLM-B pronta”. Se o boot anunciar `degradada` ou `bloqueada`, o esperado é esgotar o tempo em vez de reportar o motivo. **Ideal:** esperar qualquer anúncio e reprovar depois, com a causa.

### B5 · Prontidão envelhece (P2)

O retrato é atualizado no preflight, no registro de ferramentas, no namespace e no anúncio. Não identifiquei atualização de `byok`/`providerReady` após troca por `/byok`, nem de `session` após perda. **Ideal:** recalcular por eventos, ou derivar na leitura, com carimbo de tempo.

## 4. Lacunas de engenharia

| ID | Situação atual | Situação ideal |
| --- | --- | --- |
| G1 | 11 arquivos `.js` acima de 2.000 linhas; `terminal/` ≈ 63 mil linhas | Casos de uso no domínio; comandos finos |
| G2 | 19 arquivos de teste de `copilot` contêm `describe.skip` | Cada exclusão com motivo, dono e destino |
| G3 | Muitos `catch` vazios ou silenciadores, concentrados em `infra/filesystem` (32), `infra/concurrency` (13) e `terminal/commands` (11) | Classificar: limpeza legítima comentada; o restante com telemetria |
| G4 | 70 entradas em `docs/`, das quais 66 `.md`, com roadmaps sobrepostos | Um índice com estado: vigente, superado, histórico |
| G5 | `server/runtime-state/*` usa `Map` em nível de módulo (HIP: crescimento sem expurgo) | Ciclo de vida e limite explícitos |
| G6 | `marcadores textuais` servem de protocolo entre terminal e harness | Evento estruturado de prontidão |

## 5. Oportunidades de evolução

1. **Fronteira de confiança única:** um middleware que resolva identidade, origem e capacidade para HTTP, socket e ingress.
2. **Procedência do turno** propagada até a decisão de permissão.
3. **Catálogo de rotas declarativo**, com autenticação, mutabilidade e risco por rota, verificado por script.
4. **Registro de ferramentas com quarentena** para fontes externas e visibilidade em `/health`.
5. **Prontidão como serviço de eventos**, consumido por terminal, HTTP, MCP e harness.
6. **Model Gateway:** consolidar no domínio os casos de uso ainda presentes em `byok.js`, preservando a invariante de mesma sessão na troca de rota.

## 6. Roadmap

A ordem é deliberada. Nenhuma fase posterior à V começa sem o veredito correspondente.

### Fase V · Validação deste relatório

- **V.1 Segurança:** conferir o ambiente efetivo (token, host, segredos); provar S2 e S4 em laboratório isolado; rotação de S3 pode antecipar-se por ser medida sem risco de regressão relevante.
- **V.2 Funcional:** escrever, para B1–B5, o cenário mínimo que falha.
- **V.3 Triagem:** marcar cada item como confirmado, refutado ou reclassificado.

**Saída:** relatório revisado e aprovado por você.

### Fase 1 · Contenção (P0)

- **1.1** Rotacionar e desrastrear segredos.
- **1.2** Token obrigatório ou efêmero; recusa de bind inseguro.
- **1.3** Só JSON em rotas mutantes; checagem de `Origin` e `Host`.

**Aceite:** requisição anônima, formulário cruzado e `Host` estranho são recusados; clientes legítimos seguem funcionando.

### Fase 2 · Robustez da sessão (P1)

- **2.1** Corrigir `inspectSchemas` (B1).
- **2.2** Normalizar e isolar ferramentas MCP (B2).

**Aceite:** MCP com objeto livre carrega; MCP defeituoso é omitido e a sessão abre; ferramenta interna sem schema continua reprovada.

### Fase 3 · Autoridade e permissões (P1)

- **3.1** Inventário de rotas por risco.
- **3.2** Política de permissão por procedência.
- **3.3** Endurecer webhooks e inject por socket.

**Aceite:** origem remota não executa shell sem autorização explícita.

### Fase 4 · Prontidão verdadeira (P2)

- **4.1** Anúncio comum aos dois ramos (B3).
- **4.2** Harness orientado aos três estados (B4).
- **4.3** Recalcular após troca e perda de sessão (B5).

**Aceite:** `/health`, terminal e harness concordam em todos os cenários.

### Fase 5 · Higiene estrutural (P2)

- **5.1** Testes pulados. **5.2** Capturas silenciosas. **5.3** Índice documental. **5.4** Estado em módulo.

**Aceite:** inventário zerado ou justificado.

### Fase 6 · Evolução (P3)

- **6.1** Decompor `byok.js` e o harness. **6.2** Catálogo declarativo de rotas. **6.3** Prontidão por eventos.

**Aceite:** paridade comportamental demonstrada.

## 7. Cobertura e limites

| Área | Profundidade |
| --- | --- |
| `server/` (auth, CORS, rotas, socket) | leitura dirigida |
| prontidão, registro de ferramentas, ponte MCP | leitura e sonda |
| SDK v2 (opções e ciclo de vida) | diff |
| persistência de saúde do gateway | leitura parcial; nenhum defeito afirmado |
| autenticação MCP | apenas o modo padrão |
| `infra/`, `observability/`, `conversation-hub/`, roteamento recente do gateway | somente busca estática ou **não examinados** |

Lint, typecheck e suítes não integram a evidência deste relatório. As mudanças de `a78b098e7` no roteamento não foram auditadas.

**Sobre correções ensaiadas:** esbocei soluções para B1–B4 apenas num clone descartável, depois abandonado. Nenhuma foi aplicada a este repositório.
