# Avaliação Ampla do Conector AURELIN 4 para Gemini — MCP, Cloudflare, OAuth e Ferramentas

> A avaliação abaixo registra a coleta original. Veja a [verificação após as correções](#verificação-após-as-correções) para o resultado da investigação e os limites do aceite.

**Diagnóstico ao vivo pós-correções, catálogo de bugs e gaps, matriz estado atual vs. estado ideal e roadmap verificável**

> **Data da coleta:** 27 de dezembro de 2026 · ~13h05 BRT (16h05 UTC) · **HEAD:** `4ff951657e217d1bb3a6a9fe35e154344e15bdcd` (`main...origin/main`)
> **Documentos correlatos:** [Retomada e execução de 26/12](WORKSPACE_RETOMADA_AURELIN_4_MCP_CLOUDFLARE_DIAGNOSTICO_ATUALIZACOES_ROADMAP_2026-12-26.md) · [Mapa arquitetural e fronteiras](WORKSPACE_MAPA_ARQUITETURAL_FRONTEIRAS_COPILOT_MCP_2026-12-26.md) · [Reauditoria de agosto (não rastreada)](WORKSPACE_MCP_TOOLS_INFRA_IO_REAUDITORIA_PROFUNDA_ESTADO_ATUAL_ESTADO_ALVO_ROADMAP_2026-08-28.md) · [README do MCP](../mcp/README.md)

| Referência | Valor verificado nesta coleta |
| --- | --- |
| Repositório / branch | `/workspaces/chatgpt-docker-puppeteer` · `main` (`origin/main`) |
| HEAD inspecionado | `4ff951657e217d1bb3a6a9fe35e154344e15bdcd` (2026-12-27 13:01:06 -03:00) |
| Geração ativa do servidor MCP | `runtimeEpochId: 1557dc78-13ae-4191-80e8-ac17ebdb4e53` · PID `74128` · boot `2026-12-27T16:01:21.446Z` |
| Promoção e barreira de fonte | `mcp-reload-26886dbe-63cc-4d28-b0e7-ecc2947ecc32` · `profile=quic` · `exitCode=0` · fingerprint `6c663872c6f53242dcad320bad14a9807fddd749aecf79a1b7b48bdc4d33876e` |
| Túnel Cloudflare ativo | `workspace-mcp-dev` · PID `74154` · `https://mcp.aurelin.org/mcp` · origem loopback HTTPS (`127.0.0.1`, porta `3333`, `http2Origin=true`) |
| Smoke do conector | `ok=true` · `fresh=true` · `checkedAt: 2026-12-27T16:01:39.613Z` (idade ~4 min na coleta) |
| Cliente executor desta auditoria | **Gemini Web conectado diretamente ao AURELIN 4 em produção** (primeira validação operacional real pós-correções) |
| Alterações locais preservadas | `.vscode/settings.json` (modificado) e `WORKSPACE_MCP_TOOLS_INFRA_IO_REAUDITORIA_..._2026-08-28.md` (não rastreado) |
| Escopo desta rodada | Auditoria estática + telemetria em runtime + governança + criação deste documento (sem alterar código de produção, sem restart, sem commit) |

---

## Índice

1. [Veredito executivo e evolução pós-26/12](#executivo)
2. [Evidência empírica ao vivo no Gemini (arquitetura e telemetria)](#evidencia)
3. [Matriz comparativa: situação atual vs. situação ideal](#matriz)
4. [Catálogo detalhado de bugs confirmados](#bugs)
5. [Gaps estruturais específicos para operação plena com Gemini](#gaps)
6. [Análise de segurança, confiança e exposição](#seguranca)
7. [Roadmap verificável (Fases 0 a 4)](#roadmap)
8. [Protocolo de validação, critérios de aceite e reversão](#validacao)
9. [Apêndice — Snapshot sanitizado de métricas e versões](#apendice)

---

<a id="executivo"></a>

## 1. Veredito executivo e evolução pós-26/12

**Conclusão operacional:** o conector **funciona em produção com o Gemini**. Esta própria avaliação foi conduzida integralmente pelo Gemini através do vínculo OAuth real em `https://mcp.aurelin.org/mcp`, executando dezenas de chamadas de leitura, busca, inspeção de Git, auditoria Cloudflare, diagnóstico OAuth, execução de comandos no Dev Container e criação deste documento, com **zero erros de handler**, **zero bloqueios de autorização**, **zero violações de validação de saída** e paridade de catálogo de **88/88 ferramentas** na geração ativa.

Contudo, "funcionar agora em sessão real" não equivale ainda a "funcionar plenamente, com resiliência, eficiência de wire, observabilidade simétrica e zero bugs sutis". As correções aplicadas entre 26/12 e 27/12 destravaram o vínculo, o `state` longo, a origem CORS do consentimento e a entrega textual em `content[0].text`. Ao inspecionar linha a linha o código novo e cruzar com a telemetria real desta sessão — **incluindo um bloqueio real de pré-chamada do host Gemini descoberto durante a gravação deste próprio relatório (`GAP-14`)** — emergiram **15 bugs concretos** (destacando 3 de alta severidade lógica em `presentation.js`, 1 perda desnecessária de ticket em `owner-consent.js`, risco de revogação em cascata por ausência de tolerância na rotação de `refresh_token` e avisos/contagens divergentes em `oauth-friction-audit.js`) e **14 gaps estruturais** (amplificação de payload de **2,04× a 2,28×**, cegueira de `hostClass` para Gemini, ausência de testes de preflight Gemini no smoke canônico, acoplamento frágil de `usesGeminiTextResults` ao emissor dev/DCR, roteamento intercontinental `DFW ↔ GRU` e interceptação de URLs loopback pelo host Gemini).

### 1.1 Evolução consolidada desde a linha de base de 26/12 (`a797d3780..4ff951657`)

No intervalo entre `a797d3780` (28/08/2026) e `4ff951657` (27/12/2026), **80 arquivos** foram alterados (`+7.314 / -6.860` linhas) em cinco commits:

| Commit | Horário (-03:00) | Escopo principal | Estado verificado em 27/12 |
| --- | --- | --- | --- |
| `bbd865c73` | 26/12 21:01 | `feat(mcp)`: habilita origem `https://gemini.google.com`, perfil `client="gemini"`, `owner-consent.js`, script `approve-owner.js`, escopo amplo sob prova local no HTTPS | Ativo em produção; vínculo real concluído com sucesso |
| `6786a52fa` | 26/12 21:10 | `fix(mcp)`: eleva limite de `state` codificado para 12 KiB (URL `/oauth/authorize?` até 16 KiB) e ajusta `Referrer-Policy: strict-origin` no formulário | Ativo em produção; destravou o handshake do Gemini |
| `c109980b3` | 27/12 12:55 | `chore(architecture)`: remede *cold imports* MCP e infra em Node `24.22.3` | Concluído; governança de proprietários e superfície verdes |
| `1e5ebf413` | 27/12 12:56 | `fix(mcp)`: cria `registry/presentation.js`, `usesGeminiTextResults` em `dev-oauth.js`, `boundLatencyDetails` e `boundTextRead` (256 KiB) | Ativo em produção; **introduziu os bugs `BUG-01` a `BUG-04` e amplificação ~2,2×** |
| `4ff951657` | 27/12 13:01 | `fix(model-gateway)`: compartilha identidade de conflito SQLite com verificações de paridade de readiness | No HEAD ativo; fora do caminho crítico de protocolo Gemini, mas melhora estabilidade de `llmb_live_readiness` |

### 1.2 Vitórias já consolidadas (preservar sem regressão)

- **Segurança de dependências saneada:** `npm audit --package-lock-only --omit=dev` caiu de 46 alertas (3 críticos, 34 altos) em 26/12 para **0 vulnerabilidades** em 27/12. Incluindo `devDependencies`, caiu de 67 para **10** (7 moderadas, 3 baixas, **0 críticas e 0 altas**).
- **SDKs MCP e Zod modernizados:** `@modelcontextprotocol/client` `2.6.0`, `@modelcontextprotocol/server` `2.6.0`, `@modelcontextprotocol/node` `2.1.3` e `zod` `4.6.7` instalados e com paridade de catálogo **88/88**.
- **Governança arquitetural impecável:** `copilot:mcp:owner-governance:check` (`402` arquivos, `853` arestas, `70` owners, `231` dependências diretas, **0 SCCs**, **0 divergências**), `copilot:mcp:surface-governance:check` (`3.201` arquivos varridos, `83` aliases públicos, `46` de teste, **0 violações**) e `typecheck:strict:src.copilot` (**exit 0**).
- **Defeito de classificação de loopback HTTPS corrigido:** `src/copilot/mcp/cloudflare/process/diagnostics.js:40` agora reconhece tanto HTTP quanto HTTPS para `127.0.0.1` na porta `3333`, e `mcp_tunnel_status` reporta corretamente `originUsesLoopbackIp: true` e `originUsesLocalhost: false`.
- **Consentimento local com prova HMAC e segurança SSRF:** `owner-consent.js` aplica `cache-control: no-store`, `x-frame-options: DENY`, `content-security-policy: default-src 'none'; base-uri 'none'; frame-ancestors 'none'`, `referrer-policy: strict-origin`, `timingSafeEqual` e prova de uso único com TTL de 5 min. `dev-oauth.js` protege `jwks_uri` / CIMD contra SSRF e armazena apenas hashes SHA-256 de refresh tokens.
- **Execução concorrente estável no Gemini:** ondas paralelas de 7 a 13 chamadas MCP (incluindo `repo_read_file.batch`, `repo_search_text.batch`, `git_diff`, `terminal_exec`, `mcp_cloudflare_edge_snapshot` e `mcp_round_trip_analytics`) completaram com sucesso sem erros `-32603` na janela observada.

---

<a id="evidencia"></a>

## 2. Evidência empírica ao vivo no Gemini (arquitetura e telemetria)

### 2.1 Caminho real observado em 27/12/2026

```text
Gemini Web / Backend Google (EUA)
  → HTTPS público (mcp.aurelin.org)
    → Cloudflare Edge [colo observado: DFW — Dallas-Fort Worth, US]
      → Regras de zona (version 1):
          • http_config_settings: passthrough (bic, email_obfuscation, response_body_buffering, rocket_loader)
          • http_request_cache_settings: cache bypass (/mcp, /oauth/*, /.well-known/*, /health)
          • http_ratelimit: apenas /oauth/token (sem regra anônima explícita em /mcp)
      → Túnel Cloudflare permanente nomeado (workspace-mcp-dev · QUIC · 4 conexões HA → GRU: gru13×2, gru17, gru23)
        → cloudflared 2026.5.0 (PID 74154 · RTT suavizado 23 ms · MTU 1344)
          → Origem loopback HTTPS/HTTP2 (127.0.0.1, porta 3333 · SNI mcp.aurelin.org · noTLSVerify=false · connectTimeout=5s)
            → Node v24.22.3 · Adaptador HTTP Dual-Era (MCP 2026-07-28 + 2025-11-25/06-18/03-26)
              → OAuth 2.1 Resource Server (ES256/RS256 JWKS) + Stateful Session Runtime (TTL 10 min, max 256)
                → Registry (88 tools · descriptorFingerprint 05c892b0…97b78)
                  → Presentation Layer (usesGeminiTextResults=true → structuredContent + content[0].text JSON)
```

### 2.2 Sinais medidos na geração ativa (`uptime ≈ 241–261 s`)

| Métrica | Valor observado | Leitura técnica |
| --- | --- | --- |
| Total de chamadas MCP (`mcp_latency_dashboard`) | `22` chamadas · `0` erros (`errorRate: 0`) | Confiabilidade perfeita na janela amostrada |
| Fases internas médias (excluindo handler) | `rateLimit: 0 ms`, `authorization: 0 ms`, `resultSize: 0 ms`, `outputValidation: 0 ms`, `auditCompletion: 0 ms` | Overhead do pipeline MCP desprezível |
| `preHandler` / `postHandler` HTTP | `preHandler` p50 `5 ms` (p95 `57 ms`); `postHandler` p50 `3 ms` (p95 `6 ms`) | Serialização e despacho rápidos na origem |
| Handlers rápidos típicos | `mcp_connection_readiness`: `3 ms`, `mcp_tunnel_status`: `13 ms`, `git_log`: `17 ms`, `repo_tree`: `18 ms`, `repo_status`: `101 ms` | Latência de I/O local excelente |
| Handlers pesados observados | `llmb_live_readiness`: `34.880 ms` (1×), `mcp_cloudflare_edge_snapshot`: `2.942 ms` (1×), `mcp_runtime_health`: `2.312 ms` média, `mcp_connector_smoke_refresh`: `1.959 ms` | Dominam 95,6% do tempo cumulativo de handler |
| Self-loop público (container → CF → origem) | `3/3` HTTP 200 · p50 `159 ms` · p95 `166 ms` | Transporte Cloudflare local saudável |
| Edge colos (`originHttpBoundary.edgeColoCounts`) | **`DFW: 19`** (Gemini) · **`GRU: 5`** (self-loop/smoke local) | Tráfego real do Gemini cruza EUA↔Brasil em cada rodada |
| Histórico 24h por colo (`edgeColo24h`) | `GRU: 467` (p50 `5.725 ms`) · `DFW: 58` (p50 `541 ms`) | `DFW` aparece nas chamadas em lote paralelas do Gemini |
| `silentExternalGap` na geração | p50 `515 ms` · p95 `180.153 ms` (pausa entre turnos/reauth inicial) | p95 reflete tempo ocioso humano/planejamento do modelo, não lentidão do túnel |
| Sessões stateful e streams | `activeSessions: 5` · `activeStreams: 5` (`standalone-get-sse`) · `closed: 0` · `terminated: 0` | Taxa `1,15 sessões/min` → projeção `11,5 / 256` em TTL 10 min (cabe folgado, mas sem `DELETE` explícito) |
| Protocolo observado | `modern2026Requests: 9` · `statefulRequests: 22` · `lastToolsListProtocolVersion: "2025-11-25"` | Sessões Gemini alternam ou operam em modo stateful compatível 2025; `server/discover`: `1`, `tools/list`: `2` |
| `tools/list` envelope | `88` tools · `142.657 B` / `409.600 B` (margem `266.943 B`) · `inputSchemaBytes: 73.836 B` | Orçamento interno confortável (`p50: 1.223 B`, `p95: 3.833 B`, máx: `terminal_session_read` `9.401 B`) |
| `descriptorObservation` | `listed-this-generation` · `descriptorObservations: 14` · `listChangedAdvertised: true` | Origem observou listagem autenticada na geração atual |
| Assimetria de suporte no código (`src/copilot/mcp`) | `chatgpt`: **308** refs · `claude`: **73** refs · **`gemini`: 21** refs | Gemini ainda é adaptação incremental, não host de 1ª classe |

> **Observação metodológica:** os 5 streams `standalone-get-sse` abertos sem fechamento durante ~4 minutos e o `lastToolsListProtocolVersion: "2025-11-25"` merecem atenção específica na Fase 3 do roadmap. Diferentemente do smoke sintético (2026-07-28 + CIMD), o uso real do Gemini hoje aciona **DCR + caminho stateful 2025** — exatamente o caminho cuja aposentadoria prematura é bloqueada (mas não atribuída ao Gemini!) em `retirement.js`.

---

<a id="matriz"></a>

## 3. Matriz comparativa: situação atual vs. situação ideal

| # | Dimensão | Situação atual (27/12/2026) | Situação ideal (alvo para Gemini pleno) | Distância / Prioridade |
| --- | --- | --- | --- | --- |
| 1 | **Entrega de resultados ao Gemini (`presentation.js`)** | Envia `structuredContent` **completo** + `content[0].text` com cópia JSON completa (amplificação **2,04×–2,28×**); bug ao serializar erros (`wire` vazio); mutação `page.resultBytes` pós-limite; `partialText` ainda retém `structuredContent` gigante; stripping recursivo de chaves (`details`, `command`, `stack`, etc.). | Modo de apresentação consciente do cliente (`wireMode: 'text-json' | 'dual' | 'structured'`), sem duplicação desnecessária quando comprovado que o host lê só `content[].text`, erro fiel do `result` original, checagem final de orçamento após mutação de paginação, fallback `partialText` realmente compacto e redação direcionada por caminho (não recursiva cega). | **Alta (P0)** |
| 2 | **Detecção do cliente Gemini (`usesGeminiTextResults`)** | Acoplada ao emissor interno dev (`isBuiltInDevOAuthEnabled`), prefixo `mcp_dev_`, `source === 'dcr'`, cliente não expirado (`30d`) e regex exata `user_bound_custom-mcp-[A-Za-z0-9_-]+` (`dev-oauth.js:4046-4069`). | Perfil de cliente explícito e persistente (derivado de registro verificado ou IdP externo via metadado/claim), desacoplado de prefixo de ID ou TTL do metadado DCR, com fallback observável (métrica/log de razão quando cai para resumo). | **Alta (P1)** |
| 3 | **OAuth 2.1, DCR, Consentimento e Refresh** | DCR + PKCE S256 + `state` 12 KiB + consentimento local HMAC funcionando; **porém**: ticket consumido antes da validação do `proof`; `Origin: null` retorna JSON `403` cru; rotação estrita revoga família inteira no 1º replay; sem `client_secret_basic`/`client_secret_post`; sem UI granular de escopos; sem vínculo de expiração DCR vs refresh ativo. | Ticket preservado em erro de digitação (com limite de tentativas, ex.: 3); página HTML amigável para erro de origem; janela de graça/idempotência curta configurável (ex.: 15–30 s com cache de resposta para retries concorrentes) ou perfil *Persistent Linking* opt-in auditado; seleção de escopo na tela de consentimento; comando/tool de listar e revogar clientes/famílias; suporte opcional a `client_secret_*` se exigido por hosts futuros. | **Alta (P1)** |
| 4 | **Observabilidade e classificação de host** | `COMPATIBILITY_HOST_CLASSES` só conhece `['chatgpt', 'claude', 'unknown']` (`audit/service.js:40`); 179/190 atividades e 63/74 grants caem em `unknown`; `retirement.js` só protege `chatgpt`. | `gemini` promovido a `hostClass` canônico em todo pipeline (`audit/service.js`, `dev-oauth.js`, `retirement.js`, `mcp_oauth_friction_audit`), permitindo medir exatamente tráfego, taxa de erro, churn de sessão, protocolo 2025 vs 2026 e uso de DCR do Gemini sem misturar com ruído desconhecido. | **Alta (P1)** |
| 5 | **Smoke tests e validação de regressão Gemini** | `oauth-smoke/runtime.js:688-700` testa preflight CORS **somente** com `https://chatgpt.com`. `connector-smoke.js` exclui DCR e não exercita `presentToolResult` no wire HTTP. | Smoke canônico verifica matriz de preflight (`chatgpt.com`, `claude.ai`, `gemini.google.com`) + teste sintético isolado de `presentToolResult` (texto JSON íntegro, erro fiel, paginação e `partialText` <= limite) sem fabricar registros DCR permanentes em produção. | **Alta (P1)** |
| 6 | **Rate limiting e quotas de ferramentas** | `rate-limiter.js:20-23` ignora limite anônimo diante de qualquer `Authorization: Bearer ...` sintaticamente válido (pré-verificação); `registry/runtime.js:531-559, 724-730` consome quota **antes** da autorização e indexa por hash do token bruto. | Proteção de entrada por IP/prefixo confiável antes de auth; bypass somente pós-verificação; quota de ferramenta consumida após autorização positiva e indexada por `principal` estável (preservada após rotação de refresh token). | **Média-Alta (P1)** |
| 7 | **Atribuição de latência e sondas externas** | Sondas fixas só testam OpenAI (`chatgpt.com`, `ws.chatgpt.com`, `api.openai.com`) e `status.openai.com` (que falha por `> 524288 B` e devolve API *stale* de 10/12); monitor pós-boot registrou 3 timeouts simultâneos às `16:01:54Z`; sem métricas GraphQL Cloudflare (`edgetimetofirstbytems` bloqueado pelo plano/token). | Sondas multi-host (Google/Gemini, OpenAI, Anthropic opcional) configuráveis com *timeout* tolerante a *cold boot*, parser resiliente para status upstream (sem baixar HTML >512 KiB), correlação explícita por `edgeColo` (`DFW` vs `GRU`) e alertas separados por host. | **Média (P2)** |
| 8 | **Transporte Cloudflare e diagnóstico de processo** | Túnel QUIC saudável (`2026.5.0`, RTT `23 ms`, 4 conexões GRU), mas `cloudflared.log` (`1,1 MB`) mistura gerações: erros de encerramento do reload (`16:01:20Z`) aparecem como falhas atuais em `diagnostics.js`; `cloudflared` ainda em `2026.5.0` (release pública documentada em 26/12: `2026.12.2`); incidente `-32603` sob validação longa em 26/12 ainda sem reprodução controlada. | `diagnostics.js` ancorado em `processStartedAt` e config viva (com rotação de log), benchmark controlado `cloudflared` atual vs release mais recente com rollback, testes de reconexão QUIC e sobrevivência de jobs longos por ID/artefato. | **Média (P2)** |
| 9 | **Ciclo de vida de sessões stateful e SSE** | Gemini abriu 5 sessões + 5 `standalone-get-sse` em ~4 min sem `DELETE` (`closed: 0`); `lastToolsListProtocolVersion: "2025-11-25"`. Capacidade atual folgada (`11,5/256`), mas dependente do TTL de 10 min. | Telemetria de idle/reuso por `hostClass='gemini'`, política de *idle-reap* de streams SSE órfãos antes do TTL da sessão quando seguro, e acompanhamento da migração do cliente Google para MCP `2026-07-28`. | **Média (P2)** |
| 10 | **Superfície de ferramentas e budgets (`boundTextRead`)** | `full` (88 tools, 142,7 KiB); nenhum perfil reduzido cobre >=98% do uso real (`latency`: 86,96%); `boundTextRead` limita silenciosamente lotes/páginas a 256 KiB, mas ignora `repo_read_file` single e `fetch`; 78/88 tools sem `outputSchema` específico; `mcp_oauth_friction_audit` omite a si mesmo (`87` vs `88`). | Perfil `gemini` / `coding` derivado de uso real após separar `hostClass='gemini'`; `boundTextRead` transparente (emite aviso estruturado `budgetClampedFrom`) e consistente em `repo_read_file` single; `outputSchema` nas tools quentes restantes; contagem consistente em `mcp_oauth_friction_audit`. | **Média (P2)** |
| 11 | **Higiene do workspace, ambiente e TypeScript** | Node real `v24.22.3` vs `volta.node: "24.15.0"` e `engines.node: ">=24.15.0"`; `src/copilot/mcp/README.md` desatualizado (aliases `76/45` vs `83/46`, chave `RS256` vs default `ES256`); `.ai/jobs` com `314` arquivos acima da retenção (`157` jobs); Network Control Plane `degraded` (artefatos de rota/proxy ausentes); `typecheck:strict:all` com 422 erros residuais em scripts/testes (relatório 26/12). | Pins Node alinhados em `package.json`/Dockerfile/CI; `README.md` gerado ou verificado por script contra o estado real; retenção periódica automatizada (dry-run → apply) de `.ai/jobs`; Network Control Plane sem falsos alertas; `typecheck:strict:all` exit 0. | **Baixa-Média (P2/P3)** |
| 12 | **Experiência de uso, bloqueios de host e UX** | `mcp_connection_readiness(client="gemini")` retorna `ownerConsentVerified: false` estático e avisos genéricos de ChatGPT (`chatgptForm`, `chatgptActionSnapshot`); `mcp_host_block_diagnostics` só conhece `chatgpt.com`; **host Gemini bloqueia `tools/call` contendo URL literal de loopback com `PERMISSION_DENIED` (`GAP-14`)**. | Nomenclatura multi-host neutra (`hostActionSnapshot` mantendo alias), verificação real de consentimento, diagnóstico de bloqueios ciente de regras de pré-chamada do Gemini Web (como filtro de URLs loopback) e sanitização opcional de saídas/exemplos quando necessário. | **Média (P1/P3)** |

---

<a id="bugs"></a>

## 4. Catálogo detalhado de bugs confirmados

Todos os itens abaixo foram confirmados diretamente no código-fonte ou nas saídas em tempo real de 27/12/2026.

### Severidade P0 / Alta (lógica de entrega e contratos)

#### `BUG-01` — Perda de mensagem de erro em `presentToolResult` (`content[0].text` zerado antes da leitura)
- **Local:** `src/copilot/mcp/registry/presentation.js:64-67` combinado com `modelText()` nas linhas `20-26`.
- **Evidência exata:**
  ```js
  const wire = {
      ...result,
      structuredContent: paged ? { ...data, page: { ...page } } : data,
      content: [{ type: 'text', text: '' }], // <- sobrescreve o texto original!
  };
  const block = wire.content[0];
  if (!block) return result;
  block.text = modelText(name, wire); // <- passa `wire`, NÃO `result`!
  ```
  Dentro de `modelText(name, result)`:
  ```js
  if (result.isError) {
      return JSON.stringify({
          success: false,
          code: data['code'],
          error: data['error'] ?? result.content[0]?.text, // <- lê '' quando data.error é nullish!
          hint: data['hint'],
      });
  }
  ```
- **Impacto no Gemini:** sempre que uma tool retorna `isError: true` com mensagem apenas em `content[0].text` (sem duplicar em `structuredContent.error`), o Gemini recebe `{"success":false,"error":""}` e fica cego à causa da falha.
- **Correção:** passar o `result` original para `modelText(name, result)` (ou preservar `const fallbackErrorText = result.content[0]?.text`) e adicionar teste unitário com `isError: true` e `structuredContent: { code: 'ERR_X' }` sem propriedade `error`.

#### `BUG-02` — Mutação pós-limite em respostas paginadas (`page.resultBytes`)
- **Local:** `src/copilot/mcp/registry/presentation.js:70-95`.
- **Evidência exata:** o branch `if (bytes > limit)` é avaliado na linha `70`. Quando `bytes <= limit` e `paged === true`, o bloco `else if (paged)` (linhas `85-94`) reescreve `wire.structuredContent['page'].resultBytes = adjusted`, reserializa `block.text` e recalcula `bytes`, **sem reavaliar `bytes > limit`**.
- **Impacto no Gemini:** se uma página (`repo_tree`, `repo_inventory`, `repo_read_file_chunks`) cair exatamente entre `limit - 8` e `limit`, o ajuste da largura decimal de `resultBytes` (por exemplo, `0` → `1572864`) empurra o payload real acima de `limit`, causando rejeição `MCP_TOOL_RESULT_REJECTED` em `validateToolResultSize`.
- **Correção:** reavaliar `if (bytes > limit)` após o loop `else if (paged)` e, caso exceda, cair no ramo `partialText: true` (corrigido pelo `BUG-03`).

#### `BUG-03` — Fallback `partialText: true` mantém `structuredContent` integral no wire
- **Local:** `src/copilot/mcp/registry/presentation.js:70-85`.
- **Evidência exata:** quando `bytes > limit`, o comentário diz `"Never split JSON or replay a side effect. Keep the structured response intact."` e substitui apenas `block.text` por `{ partialText: true, ... }`. Entretanto, `wire.structuredContent` continua intacto dentro de `wire`, e `bytes = Buffer.byteLength(JSON.stringify(wire))` continua sendo validado contra `limit` por `validateToolResultSize` em `registry/runtime.js:611`.
- **Impacto no Gemini:** para qualquer resposta cujo `structuredContent` sozinho ultrapasse `limit` (ex.: `repo_read_file` single em arquivo > 2 MiB ou tool sem paginação), compactar `block.text` não salva a chamada — a tool é rejeitada com erro total. Mesmo entre ~1 MiB e 2 MiB (onde `structuredContent` cabe, mas `2×` estoura), o Gemini recebe `partialText: true` perdendo o conteúdo que poderia ser fatiado em `text` se `structuredContent` não fosse duplicado no wire.
- **Correção:** separar política de orçamento para `structuredContent` vs `content[0].text` (ver `GAP-01`) e, no fallback `partialText`, reduzir também `structuredContent` para a projeção compacta (ou omitir a cópia redundante) garantindo matematicamente `bytes <= limit`.

### Severidade P1 (fidelidade, resiliência OAuth, segurança de quota e observabilidade)

#### `BUG-04` — Stripping recursivo global de chaves em `modelText`
- **Local:** `src/copilot/mcp/registry/presentation.js:7-16` e `29-32`.
- **Evidência exata:**
  ```js
  const privateFields = Object.freeze(['_meta', 'stack', 'stdoutTail', 'stderrTail']);
  const terminalFields = Object.freeze([
      'args', 'command', 'executable', 'env', 'stdin', 'environmentProjection', 'details',
  ]);
  return JSON.stringify(data, (key, value) => {
      if (privateFields.includes(key) || (terminal && terminalFields.includes(key))) return undefined;
      return value;
  });
  ```
- **Impacto no Gemini:** o replacer de `JSON.stringify` é aplicado **recursivamente em todas as profundidades**. Assim:
  1. Em `terminal_session_read`, campos úteis como `command` e `args` desaparecem da descrição de sessão ativa.
  2. Em qualquer tool `terminal_*`, qualquer objeto aninhado com chave `details`, `args`, `command` ou `env` some silenciosamente.
  3. Em qualquer outra tool (ex.: diagnósticos que possuam `stack`, `stdoutTail`, `stderrTail` ou `_meta` aninhados), chaves homônimas somem sem marcador de redação.
- **Correção:** substituir o replacer global por uma função de projeção explícita por schema/caminho raiz (remover `result._meta` e apenas `item.args`, `item.command`, `item.env`, `item.stdin`, `item.environmentProjection` no nível superior de resultados de `terminal_exec`/`terminal_session_control`), preservando `details` legítimos e `command` sanitizado quando desejado em inventário de sessões.

#### `BUG-05` — `owner-consent.js` queima o ticket antes de validar o formato/HMAC do `proof`
- **Local:** `src/copilot/mcp/auth/issuer/owner-consent.js:76-85`.
- **Evidência exata:** `pending.delete(ticket)` ocorre na linha `78`, **antes** de verificar `/^[0-9a-f]{32}$/u.test(proof)` (linha `82`) e antes do `timingSafeEqual` (linha `84`).
- **Impacto no Gemini:** um único espaço extra, colagem incompleta ou caractere incorreto no campo `Confirmação local` invalida definitivamente o ticket e devolve `403 { error: 'access_denied' }` em JSON cru, obrigando o usuário a recomeçar todo o fluxo OAuth em `gemini.google.com`.
- **Correção:** validar formato de `proof` antes de apagar o ticket, manter um contador `attempts` (ex.: máximo `3` tentativas por ticket dentro do TTL de 5 min), e só deletar em `approve` bem-sucedido, `deny` explícito ou esgotamento de tentativas — devolvendo uma página HTML clara com mensagem de erro sanitizada em caso de falha recuperável.

#### `BUG-06` — Rotação estrita de `refresh_token` sem janela de graça nem modo *Persistent Linking*
- **Local:** `src/copilot/mcp/auth/issuer/dev-oauth.js:1380-1391`.
- **Evidência exata:** qualquer reapresentação de um hash presente em `consumedRefreshTokenHashes` dispara imediatamente `revokeRefreshTokenFamily(..., 'refresh-token-reuse')`, apaga todos os refresh tokens ativos daquela família e responde `400 invalid_grant`.
- **Impacto no Gemini:** conforme documentado na própria seção 11.1 do relatório de 26/12, o *Persistent Linking* do Google Connected Apps descreve reutilização de refresh token, e backends distribuídos podem realizar *retries* concorrentes durante timeouts transitórios. Um único retry após queda de conexão revoga **toda** a sessão OAuth e desvincula o Gemini inesperadamente.
- **Correção:** preservar a rotação estrita RFC 9700 como padrão, mas implementar **janela de idempotência/graça curta opcional** (ex.: 15–30 s por hash recém-consumido retornando erro retryável ou resposta cacheada cifrada em memória, sem reabrir replay de longo prazo) **e** validar com testes reais de expiração no Gemini se o Google aceita rotação estrita ou exige política dedicada por cliente verificado.

#### `BUG-07` — Acoplamento frágil de `usesGeminiTextResults` ao emissor dev, DCR e expiração de cadastro
- **Local:** `src/copilot/mcp/auth/issuer/dev-oauth.js:4046-4069`.
- **Evidência exata:** retorna `false` se qualquer uma das condições falhar: `geminiTextResults` false, `!decision.allowed`, `!decision.principal?.verified`, `decision.method !== 'oauth-jwks'`, `!id?.startsWith('mcp_dev_')`, `!isBuiltInDevOAuthEnabled(config)`, `client.source !== 'dcr'`, `isRegisteredClientExpired(client)` ou URI fora do padrão exato `/^https:\/\/oauth-redirect(?:-sandbox|-test)?\.googleusercontent\.com\/[ra]\/user_bound_custom-mcp-[A-Za-z0-9_-]+$/u`.
- **Impacto no Gemini:**
  1. Se o Google mudar o prefixo do caminho de callback (`/r/` ou `/a/`) ou usar subdomínio regional/novo, o servidor volta silenciosamente para resumo textual sem emitir alerta.
  2. Quando o cadastro DCR expirar (`clientTtlSeconds: 30d`), o modo textual (e inclusive o refresh) quebra sem aviso prévio.
  3. Qualquer migração futura para IdP externo (Cloudflare Access / Auth0 / Keycloak / Google OIDC) desativa `usesGeminiTextResults` imediatamente.
- **Correção:** mover a política de apresentação para uma tabela/registro de capacidade por cliente no `registry` (desacoplada de `mcp_dev_`), emitir contador/alerta quando cliente com `redirect_uri` Google cair em fallback de resumo e alinhar `clientTtlSeconds` / renovação deslizante com `refreshTokenTtlSeconds` para clientes com grant ativo.

#### `BUG-08` — Rate limit anônimo contornado por Bearer não verificado e quota por token bruto
- **Local:** `src/copilot/mcp/adapters/http/rate-limiter.js:20-23` e `src/copilot/mcp/registry/runtime.js:531-559, 724-730`.
- **Evidência exata:**
  - `rate-limiter.js`: `if (parseBearerToken(readHeader(req, 'authorization'))) return { allowed: true, retryAfterSeconds: 0 };` — qualquer string `Authorization: Bearer` com token arbitrário escapa do rate limit anônimo antes da verificação criptográfica.
  - `registry/runtime.js`: `consumeToolInvocationBudget` roda na linha `531`, **antes** de `authorize(...)` (linha `554`), e sua chave deriva de `sha256String(String(options.authContext?.bearerToken ?? 'anonymous'))` — portanto rotacionar um refresh token zera a quota do mesmo principal, e requisições não autorizadas consomem memória/buckets.
- **Impacto:** problema de integridade de proteção de recursos (já sinalizado em 26/12 §4.1 e ainda aberto no HEAD `4ff951657`). Sem evidência de exploração ativa, mas relevante antes de expor permanentemente sem rate limit anônimo na borda Cloudflare.
- **Correção:** manter limite pré-auth por IP/origem confiável (via `request-identity.js`), mover `consumeToolInvocationBudget` para **após** autorização positiva e indexar por `authorization.principal` estável (ex.: `clientId` + `sub` / `tenant`).

#### `BUG-09` — `mcp_oauth_friction_audit` reporta 87 tools (54 read-only) e avisos TTL desatualizados
- **Local:** `src/copilot/mcp/tools/oauth-friction-audit.js:90-95` e `178-180`.
- **Evidência exata:**
  - Linha `179`: `.filter((tool) => tool.name !== 'mcp_oauth_friction_audit')` exclui a própria ferramenta, gerando `count: 87`, `readOnlyCount: 54`, divergindo de `mcp_capabilities_summary` (`totalTools: 88`, `readOnlyCount: 55`).
  - Linhas `90-95`: os textos de aviso citam `"default of 24 hours"` e `"default of 30 days"`, mas `src/copilot/mcp/auth/issuer/config.js:16-17` define `accessTokenTtlSeconds: 3600` (1 hora) e `refreshTokenTtlSeconds: 604800` (7 dias).
- **Impacto:** gera confusão em auditorias automatizadas e no próprio operador ao avaliar paridade de catálogo e risco de reautenticação.
- **Correção:** incluir a própria tool (ou expor `selfExcluded: true` + `totalCatalogTools: 88` explicitamente) e interpolar `lifetime.defaults.accessTokenTtlSeconds` / `refreshTokenTtlSeconds` dinamicamente nas mensagens.

#### `BUG-10` — `diagnostics.js` mistura gerações antigas do `cloudflared.log` (1,1 MB)
- **Local:** `src/copilot/mcp/cloudflare/process/diagnostics.js:18, 36-40`.
- **Evidência exata:** o processo atual iniciou em `2026-12-27T16:01:21.446Z`, mas `mcp_tunnel_status` reportou 8 erros em `recentTunnelTransportErrors` datados de **`2026-12-27T16:01:20Z`** (exatamente 1 s antes — encerramento gracioso do processo anterior durante `mcp-reload-26886dbe...`). Igualmente, `originUsesLoopbackIp` e `originUsesLocalhost` varrem os últimos `64.000` bytes sem exigir pertencimento à geração ativa.
- **Impacto:** falsos positivos em `recentTunnelTransportErrors` e `recentBenignOriginCancellations` imediatamente após qualquer restart controlado, mascarando se a geração nova está realmente limpa.
- **Correção:** filtrar linhas por timestamp `>= processStartedAtMs` (expondo `previousGenerationErrorsCount` separadamente) e ler esquema/host ativo da configuração efetiva ou da última linha `Settings:` da geração atual.

#### `BUG-11` — Sonda `status.openai.com` falha por limite de 512 KiB e monitor pós-boot teve 3 timeouts
- **Local:** `src/copilot/mcp/diagnostics/latency/attribution/runtime.js:28, 882-884`.
- **Evidência exata:** nesta coleta, `externalStatus.root.error` retornou `"latency attribution https://status.openai.com/ exceeds 524288 bytes."`; `status.json` e `summary.json` vieram com `sourceUpdatedAt: "2026-12-10T17:49:04Z"` (`freshness: "stale"`); e `openAiEndpointLatency.monitor` registrou no 1º run pós-boot (`16:01:54Z`) `failures: 1, lastError: "endpoint-failures:chatgpt-web,chatgpt-websocket-host,openai-api"`.
- **Impacto:** `openAiAggregateStatus` fica permanentemente `inconclusive` em relação ao HTML raiz, e o primeiro disparo do monitor (30 s após restart) pode gerar ruído transitório.
- **Correção:** remover o download da página HTML inteira (ou usar stream/cabeçalho limitado) confiando em APIs estruturadas/feeds JSON com freshness check, além de retentar/atrasar o disparo inicial pós-boot (`initialDelayMs: 30000`).

### Severidade P2 (transparência, cobertura de smoke e coerência documental)

#### `BUG-12` — `boundTextRead` aplica clamp silencioso de 256 KiB e deixa `repo_read_file` single e `fetch` descobertos
- **Local:** `src/copilot/mcp/registry/presentation.js:38-51`.
- **Evidência:** reduz silenciosamente `maxOutputBytes`, `resultBudgetBytes`, `batchResultBudgetBytes` e `maxBytes` para `256 * 1024`, mesmo quando o chamador especifica explicitamente `512 * 1024` ou `1024 * 1024`. Não trata `repo_read_file` (modo single) nem `fetch` (empresa/docs), que continuam sujeitos a ultrapassar `DEFAULT_MAX_TOOL_RESULT_BYTES` (`2 MiB`) ou sofrer dupla serialização.
- **Correção:** incluir campo informativo `effectiveBudgetBytes` / `budgetClampedFrom` quando houver clamp e documentar/limitar explicitamente `repo_read_file` single com recomendação automática de `repo_read_file_chunks` quando o arquivo exceder ~256–512 KiB no perfil Gemini.

#### `BUG-13` — `oauth-smoke/runtime.js` testa CORS preflight apenas para `chatgpt.com`
- **Local:** `src/copilot/mcp/diagnostics/oauth-smoke/runtime.js:688-700`.
- **Evidência:** `origin: 'https://chatgpt.com'` está *hardcoded*. Se `COPILOT_MCP_ALLOWED_ORIGINS` for definido explicitamente no `.env` substituindo os defaults e omitindo `https://gemini.google.com`, o `mcp_connector_smoke_refresh` continuará passando verde enquanto o Gemini quebra no navegador.
- **Correção:** parametrizar uma matriz obrigatória de origens (`https://chatgpt.com`, `https://claude.ai`, `https://gemini.google.com`) + verificação negativa de origem não autorizada (domínio externo arbitrário → `403`).

#### `BUG-14` — Divergências entre documentação/manifesto e estado real do runtime
- **Locais e evidências confirmadas:**
  - `package.json:1165, 1169`: `engines.node: ">=24.15.0"` e `volta.node: "24.15.0"`, enquanto o container executa **`v24.22.3`**.
  - `src/copilot/mcp/README.md:274`: informa **`76 public aliases` e `45 testing aliases`**, enquanto o verificador real reporta **`83 public aliases` e `46 testing aliases`**.
  - `src/copilot/mcp/README.md:96`: cita apenas persistência da chave `RS256` (`oauth-dev-private-key.pem`), enquanto o default real em `src/copilot/mcp/auth/issuer/config.js:20-21` é **`ES256`** (`oauth-dev-es256-private-key.pem`, mantendo RS256 legado em paralelo).
- **Correção:** alinhar `package.json`/README e criar validação leve de consistência no check de docs/arquitetura.

#### `BUG-15` — Tratamento cru de `Origin: null` e perda de estado em memória no `owner-consent.js`
- **Local:** `src/copilot/mcp/auth/issuer/dev-oauth.js:684-696` e `src/copilot/mcp/auth/issuer/owner-consent.js:34-36`.
- **Evidência:** se um navegador/extensão enviar `Origin: null` no POST de consentimento, `dev-oauth.js` devolve JSON `403 { error: 'access_denied' }` sem orientação ao usuário. Além disso, o mapa `pending` (máximo 200) vive exclusivamente em memória — qualquer restart do MCP durante os 5 min de aprovação invalida o ticket silenciosamente.
- **Correção:** responder HTML amigável em erros de consentimento de navegador (explicando como reiniciar ou verificar extensão bloqueando `Referer`/`Origin`), mantendo resposta JSON apenas para clientes de máquina (`Accept: application/json`).

---

<a id="gaps"></a>

## 5. Gaps estruturais específicos para operação plena com Gemini

Além dos bugs pontuais, a auditoria revelou lacunas arquiteturais (incluindo uma descoberta ao vivo do próprio host Gemini!) que afetam desempenho, observabilidade, sustentabilidade e confiabilidade:

### `GAP-01` — Amplificação de wire de 2,04× a 2,28× (dupla serialização)
No modo Gemini atual (`presentToolResult`), o servidor mantém `structuredContent` completo **e** acrescenta uma cópia JSON escapada em `content[0].text`. Dados reais medidos em `mcp_round_trip_analytics` (`payloadAccounting`) e nesta sessão:

| Ferramenta | Chamadas | `nonTextBytes` | `textBytes` | `resultBytes` total | Fator de amplificação |
| --- | ---: | ---: | ---: | ---: | ---: |
| `mcp_runtime_health` | 18 | 321.420 | 412.948 | 734.368 | **2,28×** |
| `mcp_latency_dashboard` | 5 | 239.404 | 270.123 | 509.527 | **2,13×** |
| `mcp_capabilities_summary` | 13 | 143.221 | 149.462 | 292.683 | **2,04×** |
| `repo_tree` (1 chamada desta sessão) | 1 | ~20.937 | 17.579 (`contentBytes`) | 38.516 | **2,19×** |

Consequências: (a) desperdício de banda intercontinental `GRU → DFW`; (b) o orçamento efetivo de `2 MiB` para leitura de arquivo cai na prática para **menos de 920 KiB**; (c) maior tempo de `JSON.stringify` / parse no cliente. **Solução ideal:** confirmar empiricamente com flag opt-in (`COPILOT_MCP_DEV_OAUTH_GEMINI_TEXT_ONLY=true`) se o Gemini Web funciona plenamente recebendo apenas `content: [{ type: 'text', text: json }]` (omitindo `structuredContent` **exceto** nas 10 tools com `outputSchema` estrito ou quando exigido pelo SDK).

### `GAP-02` — Ausência de `gemini` como `hostClass` na telemetria e na política de retirement
Em `src/copilot/mcp/observability/audit/service.js:40`, `COMPATIBILITY_HOST_CLASSES` é `['chatgpt', 'claude', 'unknown']`. Em `src/copilot/mcp/observability/compatibility/retirement.js:15`, `requiredHostClasses` é `['chatgpt']`. Em `mcp_oauth_friction_audit` desta coleta:
- `clientActivity.byHostClass`: `chatgpt: 11`, `claude: 0`, **`unknown: 179`**
- `grants.byHostClass`: `chatgpt: 11`, `claude: 0`, **`unknown: 63`**

Todo o tráfego real do Gemini é indistinguível de clientes desconhecidos. Se amanhã alguém avaliar remover DCR ou o protocolo `2025-11-25`, o Gemini sequer estará protegido como host obrigatório. **Solução:** incluir `'gemini'` em `COMPATIBILITY_HOST_CLASSES`, classificar clientes com `redirect_uri` Google verificada em `dev-oauth.js:3930-3965` (distinguindo `consumer` vs `diagnostic`) e adicioná-lo a `requiredHostClasses`.

### `GAP-03` — Assimetria semântica entre ChatGPT, Claude e Gemini nas ferramentas
`repo_search_text` contabiliza `308` referências a `chatgpt`, `73` a `claude` e apenas **`21`** a `gemini`. Pontos afetados:
- `readGeminiConnectorProfileReport` devolve `ownerConsentVerified: false` estático (`connection/readiness.js:238`), mesmo após o vínculo real existir no `oauth-clients.json`.
- `mcp_host_block_diagnostics` assume `chatgpt.com` em todas as mensagens e códigos (`LIKELY_STALE_CHATGPT_ACTION_SNAPSHOT`).
- `mcp_connection_readiness` (default), `mcp_tunnel_status` e `mcp_post_restart_readiness` retornam blocos `chatgptForm` / `chatgpt` e ignoram Gemini.
- `mcp_apps_sdk_readiness` valida apenas marcadores OpenAI/Apps SDK (`openai/outputTemplate`, `ui.csp`); não checa adequação textual pura no Gemini.

### `GAP-04` — Incompatibilidade com clientes que exijam `client_secret_basic` / `client_secret_post`
A busca por `client_secret` em `src/copilot/mcp/auth/issuer/dev-oauth.js` retornou **0 ocorrências**. Hoje apenas `none` (com PKCE S256) e `private_key_jwt` são suportados. Embora o DCR atual do Gemini funcione com `none` + PKCE, não há fallback pronto caso algum modo corporativo ou futuro do Gemini Connected Apps exija credenciais confidenciais estáticas.

### `GAP-05` — Churn de sessões stateful e streams SSE (`standalone-get-sse`)
Em apenas ~4 minutos de operação ativa do Gemini, o servidor registrou `5` sessões stateful e `5` streams `standalone-get-sse`, com **`closed: 0` e `terminated: 0`**. A taxa projetada (`11,5 / 256` em TTL 10 min) é confortável hoje, porém em sessões intensas com múltiplas abas/conversas paralelas ou `reconnect` automático do Google, streams SSE zumbis podem acumular descritores e memória até o vencimento do TTL. Adicionalmente, `lastToolsListProtocolVersion` foi `"2025-11-25"` (enquanto `modern2026Requests: 9` e `statefulRequests: 22`).

### `GAP-06` — Ponto cego entre Cloudflare Edge (`DFW`) e Origem (`GRU`)
`cloudflareHttpAnalytics` falhou com `"zone ... does not have access to the field 'edgetimetofirstbytems' from the path"`. Sem essa métrica, o sistema não consegue decompor automaticamente quanto do tempo externo (`DFW → origem`) pertence ao backbone Cloudflare, quanto ao túnel QUIC e quanto ao backend do Google.

### `GAP-07` — Network Control Plane degradado e acúmulo de artefatos `.ai/jobs`
- `mcp_devcontainer_network_posture_audit` reporta DNS local saudável (`127.0.0.1`, `dnsmasq` ok, 6/6 warmup), mas `controlPlane.status: "degraded"` (`blockers=route-artifact-missing,proxy-artifact-missing`, `healthcheck status=degraded`).
- `src/copilot/.ai/jobs` acumula **`794` artefatos (`397` jobs, `2,86 MB`)**, sendo **`314` arquivos (`157` jobs)** além da retenção configurada (`retainNewest: 240`).
- `src/copilot/.ai/cloudflare/cloudflared.log` atingiu `1,1 MB` (abaixo do threshold de alerta de `2 MB`, porém sem rotação automática integrada à geração).

### `GAP-08` — Dívida residual de `typecheck:strict:all` e `devDependencies`
Enquanto `typecheck:strict:src.copilot` está **verde (exit 0)** e produção tem **0 vulnerabilidades**, ainda persistem:
- `422` diagnósticos globais em `typecheck:strict:all` registrados na noite de 26/12 (`142` em scripts, `279` em testes unitários Copilot, `1` em teste legado externo — principalmente `TS4111`).
- `10` alertas em `devDependencies` (`7` moderados, `3` baixos — cadeias `@eslint/markdown`, `@tailwindcss/typography`, `c8`, `nodemon`, conforme registrado em 26/12).

### `GAP-09` — Custo de latência geográfica `DFW ↔ GRU` amplificado por round-trips unitários
Cada `tools/call` do Gemini atravessa `DFW` (EUA) até `GRU` (SP). Embora o RTT do túnel QUIC local seja de apenas `18–23 ms`, o percurso total intercontinental (somado ao tempo de inferência/planejamento do modelo) torna chamadas sequenciais caras. As ferramentas **já** possuem batch (`repo_read_file.batch`, `repo_search_text.batch`, `repo_bulk_inspect`, `repo_apply_patch_batch`), mas não há orientação específica de orçamento/tamanho ideal de lote para Gemini (nem limite diferenciado de `maxResultBytes` na camada de apresentação para lotes grandes).

### `GAP-10` — Consentimento "tudo ou nada" e ausência de gestão declarativa de clientes/tokens
Por decisão consciente de 26/12 (§11.8), omitir `scope` concede `repo:read repo:write repo:validate repo:admin` (incluindo `terminal_exec` irrestrito). Na página `owner-consent.js` não há checkboxes para rebaixar um vínculo para apenas `repo:read` na hora da aprovação, nem comando/tool rápida para listar clientes DCR ativos (`dynamicClientCount: 7`, `tokenCount: 2`), inspecionar última atividade e revogar um cliente específico ou família de tokens.

### `GAP-11` — Versão de `cloudflared` (`2026.5.0`) e incidente `-32603` de 26/12
O binário ativo e o `.devcontainer/Dockerfile:98` estão alinhados em **`2026.5.0`** (`built 2026-05-13-11:24 UTC`). Conforme registro da coleta de 26/12, já existia a release pública `2026.12.2`. Além disso, o incidente `-32603` ocorrido em 26/12 durante execução longa de testes MCP com reconexão QUIC em ~7 s ainda não possui teste controlado reproduzível para diferenciar timeout de host Google vs timeout intermediário vs queda QUIC.

### `GAP-12` — Ausência de perfil `tool_surface` calibrado para Gemini
No `mcp_tool_payload_audit` atual:
- `full`: `88` tools · `142.657 B` · cobertura `100%`
- `latency`: `55` tools · `109.245 B` (`-23,4%`) · cobertura `86,96%` (omite `llmb_live_readiness`, `mcp_reload_schedule`, `mcp_reload_status`)
- `readonly`: `55` tools · `77.443 B` (`-45,7%`) · cobertura `35,87%`
- `research` (`claude`, `safe`): `34` tools · `45.765 B` (`-67,9%`) · cobertura `27,17%`

Nenhuma superfície reduzida atinge o gate de 98% de cobertura, e ainda não existem dados segregados de *quais* das 88 tools o Gemini realmente invoca. Sem `hostClass='gemini'` (`GAP-02`), otimizar o catálogo para Gemini seria especulativo.

### `GAP-13` — Ausência de `outputSchema` em 78/88 tools e inconsistência `search`/`fetch`
Embora omitir schemas de saída genéricos reduza bytes no `tools/list`, ferramentas quentes usadas por agentes autônomos (como `repo_read_file`, `repo_search_text`, `repo_apply_patch_batch`, `repo_tree`) se beneficiam de contrato estável no modo texto. Já `search` e `fetch` (`company-knowledge.js:56, 98`) ignoram `presentToolResult` porque já emitem `JSON.stringify(structured)` — mas `fetch` não possui a proteção de teto `partialText` caso um documento supere 2 MiB.

### `GAP-14` — Bloqueio de pré-chamada no host Gemini para URLs loopback literais (**reproduzido ao vivo nesta sessão!**)
Durante a própria criação deste arquivo via `repo_create_file`, a primeira tentativa foi **interceptada pelo host Gemini antes de alcançar o servidor MCP**, retornando:
- `status_code`: `"PERMISSION_DENIED"`
- `error_message`: `"This website is inaccessible"` apontando especificamente para a URL formada por **esquema HTTPS + IP loopback `127.0.0.1` + porta `3333`** presente no corpo Markdown do argumento `content`.

A chamada de controle imediatamente seguinte (`repo_create_file` com `dryRun=true` e sem a URL loopback literal) passou com `success: true` em milissegundos, **comprovando causalidade direta**: o filtro de segurança do host Gemini inspeciona strings dentro de argumentos de `tools/call` (incluindo conteúdo de arquivos de código ou documentação) e bloqueia a chamada sempre que detecta URLs de loopback/privadas com esquema HTTP/HTTPS explícito.

**Implicações operacionais reais para o Gemini trabalhar neste repositório:**
- Qualquer `repo_write_file`, `repo_create_file`, `repo_apply_patch`, `repo_apply_patch_batch` ou `terminal_exec` cujo texto contenha URL loopback literal (ex.: testes, `README.md`, `config.js`, `diagnostics.js`, `curl` para porta `3333` ou `localhost`) pode ser rejeitado em pré-chamada pelo Google com `PERMISSION_DENIED`, **sem nunca chegar à auditoria do servidor MCP**!
- **Mitigação imediata.** Confira o histórico do MCP e as permissões do aplicativo. Se o host rejeitar a chamada antes do envio, use o editor local. Classifique como bloqueio de loopback apenas com evidência de URL local.

---

<a id="seguranca"></a>

## 6. Análise de segurança, fronteiras de confiança e riscos

| Domínio | Avaliação atual | Risco residual | Mitigação recomendada |
| --- | --- | --- | --- |
| **Autenticação e escopos OAuth** | OAuth `enforcement=all`, ES256/RS256, JWKS, PKCE S256, `resource` e `iss` (RFC 9207) ativos; refresh tokens armazenados apenas como hash SHA-256. | Médio-Alto por política intencional: omissão de `scope` concede `repo:admin` (execução arbitrária via `terminal_exec`). | Manter prova HMAC local obrigatória, adicionar checkboxes de escopo no consentimento (`read-only` em 1 clique) e CLI/tool de revogação rápida por cliente. |
| **Fronteira do `owner-consent.js`** | Cabeçalhos de endurecimento exemplares (`CSP default-src 'none'`, `DENY`, `no-store`, `strict-origin`, `timingSafeEqual`). | Qualquer processo/operador com acesso de leitura a `oauth-clients.json.owner.key` no Dev Container pode aprovar clientes. | Garantir permissão `0600`, rotação simples da chave quando desejado e limite de tentativas por ticket (`BUG-05`). |
| **Exposição de `/mcp` na borda Cloudflare** | Cache bypass e passthrough ativos; rate limit de borda cobre apenas `/oauth/token`. | Ausência de rate limit anônimo em `/mcp` na borda + bypass de rate limit na origem com `Authorization: Bearer` inválido (`BUG-08`). | Corrigir `BUG-08` na origem imediatamente; avaliar regra header-aware na borda se suportada pelo plano Cloudflare. |
| **Proteção de segredos em `content[0].text`** | `presentation.js` tenta omitir `args`, `command`, `env`, `stdin` em `terminal_*`, mas alerta corretamente que `stdout`/`stderr` podem conter segredos. | `BUG-04` remove chaves homônimas em excesso sem resolver vazamento caso um comando imprima um token no `stdout`. | Substituir replacer global por redação estrutural exata e manter política explícita de não imprimir segredos/credenciais no terminal. |
| **SSRF / CIMD / JWKS** | `dev-oauth.js` resolve `jwks_uri` e CIMD com validação DNS pública estrita e limite de resposta (`64 KiB`). | Baixo; manter testes de regressão negativos em toda atualização de SDK. | Preservar suíte `test_mcp_oauth_*` nos gates de promoção. |
| **Filtro de URLs do host Gemini (`GAP-14`)** | Impede o Gemini de submeter argumentos de escrita/comando contendo URL loopback literal. | Falso positivo operacional ao editar código/docs de infraestrutura local. | Documentar a edição local e classificar em `mcp_host_block_diagnostics`. |
| **Estado do workspace e artefatos** | `secret_read_blocked` (`ERR_PATH_DENIED`) validado no smoke; `repo_tree` redige 9 entradas protegidas na raiz. | `cloudflared.log` com permissão `0600` (adequada) em `1,1 MB`; `WORKSPACE_DIRTY` mantém smoke em `degraded`. | Manter `0600` em `.ai/*` e separar mudanças pessoais em branch ou config local quando buscar smoke `ok` estrito. |

---

<a id="roadmap"></a>

## 7. Roadmap verificável (Fases 0 a 4)

Cada item só deve ser marcado `[x]` mediante evidência objetiva (diff, teste, métrica antes/depois ou captura real no Gemini).

### Fase 0 — Correções cirúrgicas imediatas (P0/P1, baixo risco, apenas `src/copilot/mcp`)

Objetivo: eliminar os bugs reais introduzidos em `1e5ebf413` e pequenas incoerências imediatas sem mudar arquitetura nem política de segurança.

- [x] **`BUG-01`:** corrigir `presentToolResult` (`registry/presentation.js:67`) para passar `result` original a `modelText`, preservando mensagens de erro quando `structuredContent.error` estiver ausente. Adicionar caso de regressão em `tests/unit/copilot/mcp/test_mcp_gemini_text.spec.js`.
- [x] **`BUG-02` e `BUG-03`:** mover o gate `if (bytes > limit)` para **após** o ajuste de `page.resultBytes` e garantir que o fallback `partialText: true` reduza também `structuredContent` para respeitar `bytes <= limit` matematicamente.
- [x] **`BUG-04`:** substituir o replacer recursivo global de `modelText` por projeção direcionada por caminho (nível raiz `_meta`, campos específicos de `terminal_exec` / `terminal_session_control`), preservando `command`/`args` sanitizados em metadados de sessão e chaves `details` aninhadas legítimas.
- [x] **`BUG-05` e `BUG-15`:** alterar `owner-consent.js` para validar formato do `proof` antes de remover o ticket, permitir até 3 tentativas dentro do TTL de 5 min e responder HTML amigável em falhas de `Origin`/`proof` no navegador.
- [x] **`BUG-09`:** corrigir `tools/oauth-friction-audit.js` para alinhar contagem (`88` / `55` ou campo explícito `totalCatalogTools` + `selfExcluded`) e interpolar os defaults reais de TTL (`3600s` / `604800s`).
- [x] **`BUG-13`:** ampliar `diagnostics/oauth-smoke/runtime.js:688-700` para validar preflight CORS de `https://gemini.google.com` e `https://claude.ai` (além de `chatgpt.com`) + teste negativo de origem externa.
- [x] **`BUG-10`:** filtrar `readCloudflaredOriginDiagnostics` (`cloudflare/process/diagnostics.js`) pela geração ativa (`processStartedAtMs`), separando erros pré-boot de erros da geração atual.
- [x] **`BUG-14`:** atualizar `src/copilot/mcp/README.md` (`83` public / `46` testing aliases, default `ES256`).
- [x] **`GAP-14`:** adicionar classificação `GEMINI_HOST_LOOPBACK_URL_BLOCK` em `tools/host-blocks.js` e documentar no guia operacional o workaround para patch em arquivos contendo URLs loopback literais.

### Fase 1 — Gemini como host de 1ª classe em identidade, OAuth e observabilidade (P1)

Objetivo: desacoplar Gemini de heurísticas frágeis do emissor dev e dar visibilidade real sobre seu tráfego e ciclo de vida.

- [x] **`GAP-02`:** adicionar `'gemini'` a `COMPATIBILITY_HOST_CLASSES` (`observability/audit/service.js:40`), classificar clientes com callback Google verificada em `dev-oauth.js:3930-3965` e incluí-lo nas avaliações de `retirement.js`.
- [ ] **`BUG-07`:** substituir o acoplamento a `mcp_dev_` / `source === 'dcr'` em `usesGeminiTextResults` por atributo persistente/configurável de capacidade de cliente (`presentationMode: 'text-json' | 'dual' | 'structured'`), com métrica e log sanitizado sempre que um cliente Google cair em fallback textual resumido. Desacoplar sobrevivência de refresh token ativo da expiração isolada de metadados DCR.
- [ ] **`BUG-06`:** implementar **janela curta de graça/idempotência** configurável para rotação de `refresh_token` (mitigando *retries* concorrentes do Google sem desabilitar detecção de abuso de longo prazo) **e** validar empiricamente um ciclo real de expiração de `access_token` (`1h`) + refresh no Gemini Web.
- [x] **`BUG-08`:** corrigir `adapters/http/rate-limiter.js` (não dispensar rate limit com Bearer inválido não verificado) e mover `consumeToolInvocationBudget` (`registry/runtime.js`) para **pós-autorização**, usando `authorization.principal` estável como chave de quota.
- [ ] **`GAP-10`:** adicionar checkboxes de seleção de escopo em `owner-consent.js` (permitindo aprovar apenas `repo:read` com 1 clique quando desejado) e CLI/script de auditoria e revogação seletiva de clientes DCR e famílias de refresh tokens (sem expor segredos ou tokens em claro).

### Fase 2 — Eficiência de wire, orçamento de leitura e observabilidade multi-host (P1/P2)

Objetivo: cortar pela metade os bytes trafegados em `GRU ↔ DFW`, eliminar limites silenciosos e neutralizar o viés exclusivo para OpenAI nos diagnósticos.

- [ ] **`GAP-01`:** executar experimento controlado com flag `COPILOT_MCP_DEV_OAUTH_GEMINI_TEXT_ONLY=true` no Gemini Web verificando 10 tools representativas (`repo_read_file`, `repo_tree`, `repo_search_text`, `repo_apply_patch`, `git_status`, `terminal_exec`, `mcp_runtime_health`, `search`, `fetch` e um erro `isError: true`). Se aprovado, eliminar a duplicação `structuredContent` + `content[0].text` para Gemini — reduzindo wire em ~**50–56%** e dobrando o teto efetivo de payload.
- [ ] **`BUG-12` e `GAP-13`:** tornar `boundTextRead` transparente (`effectiveBudgetBytes` / `budgetClampedFrom`), cobrir `repo_read_file` single e `fetch` com proteção limpa de truncamento orientando `repo_read_file_chunks`, e priorizar `outputSchema` compacto apenas nas tools de alto uso.
- [ ] **`BUG-11` e `GAP-03`:** remover o fetch de HTML `> 512 KiB` em `status.openai.com`, adicionar sondas leves multi-host (Google/Gemini além de OpenAI) e neutralizar rótulos `chatgpt*` nas respostas de `mcp_connection_readiness`, `mcp_host_block_diagnostics` e `mcp_tunnel_status` (mantendo aliases de compatibilidade para não quebrar scripts existentes).
- [ ] **`GAP-07`:** executar `mcp_cleanup_ai_artifacts` (`dryRun=true` → revisão → apply) para podar os `314` arquivos excedentes em `src/copilot/.ai/jobs` e diagnosticar os artefatos ausentes do Network Control Plane (`route-artifact-missing`, `proxy-artifact-missing`).

### Fase 3 — Resiliência de transporte, Cloudflare e sessões stateful (P2)

Objetivo: eliminar instabilidades em tarefas longas, proteger a capacidade de sessões e atualizar `cloudflared` de forma controlada.

- [ ] **`GAP-05`:** instrumentar encerramento/reuso de sessões stateful e streams `standalone-get-sse` por `hostClass='gemini'` (verificar por que 5 sessões foram abertas em ~4 min e implementar *idle stream reap* seguro se o acúmulo escalar sob carga).
- [ ] **`GAP-11`:** planejar e executar atualização isolada de `cloudflared` (`2026.5.0` → release estável mais recente verificada na janela), mantendo `Dockerfile` e runtime sincronizados e rodando teste de reconexão QUIC sob trabalho idempotente longo para encerrar a investigação do `-32603` de 26/12.
- [ ] **Política de borda Cloudflare:** avaliar regra rate-limit anônima em `/mcp` caso o plano Cloudflare suporte filtragem por ausência de cabeçalho `Authorization`; caso contrário, manter mitigação endurecida na origem (pós-`BUG-08`).
- [ ] **Acesso de contingência:** validar continuamente `mcp_reload_schedule` apenas com acesso local garantido no Dev Container, mantendo `mcp_connector_smoke_refresh` como gate único pós-restart.

### Fase 4 — Otimização fina, qualidade global e manutenção (P2/P3)

Objetivo: consolidar longo prazo após dados reais de `hostClass='gemini'` estarem acumulados.

- [ ] **`GAP-12`:** após janela >= 7 dias com `hostClass='gemini'`, usar `mcp_tool_payload_audit` segregado por host para projetar (ou descartar com evidência) uma superfície enxuta `gemini` / `coding` visando >= 98% de cobertura com menor custo de contexto.
- [ ] **`GAP-08`:** zerar os `422` diagnósticos residuais de `typecheck:strict:all` (142 scripts, 279 testes Copilot, 1 legado) e acompanhar as 10 `devDependencies` moderadas/baixas remanescentes em lotes separados.
- [ ] **`BUG-14` (pinagem Node):** alinhar `package.json` (`engines.node` e `volta.node`), `.devcontainer/Dockerfile` e `.github/workflows/ci.yml` na versão efetiva `24.22.3` (com instalação limpa em cópia isolada).
- [ ] **`GAP-04` (condicional):** implementar `client_secret_basic` / `client_secret_post` **apenas** se algum perfil futuro do Gemini Connected Apps exigir cliente confidencial estático.
- [ ] **Documentação:** manter matriz única de compatibilidade de hosts (ChatGPT, Claude, Gemini) no `src/copilot/mcp/README.md`, refletindo o que foi verificado ao vivo em cada cliente.

---

<a id="validacao"></a>

## 8. Protocolo de validação, critérios de aceite e reversão

### 8.1 Bateria de verificação local (antes de qualquer restart)

```bash
git status --short --branch
git rev-parse HEAD
npm run -s check:copilot:boundary
npm run -s check:copilot:dependency-graph
npm run -s copilot:mcp:owner-governance:check
npm run -s copilot:mcp:surface-governance:check
npm run -s typecheck:strict:src.copilot
VITEST_MAX_WORKERS=1 node scripts/ci/run-vitest-copilot.mjs \
  tests/unit/copilot/mcp/test_mcp_gemini_text.spec.js \
  tests/unit/copilot/mcp/test_mcp_connection_profile.spec.js \
  tests/unit/copilot/mcp/test_mcp_oauth_modern_2026_shadow.spec.js \
  tests/unit/copilot/mcp/test_mcp_cloudflare_process.spec.js \
  tests/unit/copilot/mcp/test_mcp_tools.spec.js
```

### 8.2 Critérios objetivos de aceite para "Gemini pleno"

1. **Zero bugs P0/P1 abertos:** `BUG-01` a `BUG-10` e `BUG-13` corrigidos com testes unitários determinísticos.
2. **Paridade e fumaça verde:** `mcp_connector_smoke_refresh` com `ok=true`, `88/88` (ou contagem vigente) descritores idênticos, preflight CORS aprovado para `https://gemini.google.com` (`204`) e negado para origem estranha (`403`).
3. **Ciclo completo real no Gemini Web:**
   - Conexão/aprovação com prova local (testando também erro intencional de digitação sem perder o ticket, pós-`BUG-05`).
   - Descoberta e uso de leitura (`repo_status`, `repo_read_file` single e batch, 2 páginas de `repo_tree` via cursor, `repo_search_text` batch).
   - Leitura de erro controlado (`isError: true` exibindo mensagem textual real, pós-`BUG-01`).
   - Prévia segura (`repo_create_file` com `dryRun=true`, confirmando ausência em disco) e escrita real controlada.
   - Renovação real após expiração de 1h (`access_token`) sem exigir novo login no Gemini (validando rotação + janela de graça de `BUG-06`).
   - Desvinculação no Gemini + confirmação de revogação da família de refresh tokens no servidor + reconexão limpa.
4. **Eficiência e telemetria:** `hostClass='gemini'` registrado nos eventos OAuth/compatibilidade; amplificação de payload reduzida de `~2,2×` para `~1,0–1,1×` caso `text-only` seja aceito pelo Gemini Web; `0` erros de transporte na geração ativa pós-reload.

### 8.3 Estratégia de reversão por camada

- **Camada de apresentação (`presentation.js`):** reversão instantânea por env var `COPILOT_MCP_DEV_OAUTH_GEMINI_TEXT_RESULTS=false` + restart controlado (ou flag `TEXT_ONLY=false` na Fase 2), sem tocar OAuth nem clientes registrados.
- **Camada OAuth / consentimento (`owner-consent.js`, `dev-oauth.js`):** nunca remover `oauth-clients.json`, `oauth-refresh-tokens.json` nem `*.owner.key`. Em regressão de refresh, reverter apenas o commit isolado e manter acesso local direto no Dev Container para recuperação.
- **Camada Cloudflare / `cloudflared`:** nunca misturar upgrade de binário `cloudflared` com mudança de ruleset ou SDK MCP. Criar snapshot (`mcp_cloudflare_edge_backup_create`) antes de qualquer alteração na borda; reverter apenas a camada alterada.
- **Regra de ouro para escritas em transporte incerto:** em caso de timeout ou erro `-32603` após uma chamada de escrita/git/reload, **inspecionar o estado final em disco/Git/processos antes de repetir a operação**.

---

<a id="apendice"></a>

## 9. Apêndice — Snapshot sanitizado de métricas e versões (27/12/2026)

| Categoria | Indicador | Valor |
| --- | --- | --- |
| **Runtime** | Node.js / npm / `cloudflared` | `v24.22.3` / `12.2.3` / `2026.5.0` (`2026-05-13-11:24 UTC`) |
| **Pins `package.json`** | `packageManager` / `engines.node` / `volta.node` / `volta.npm` | `npm@12.2.3` / `>=24.15.0` / `24.15.0` / `12.2.3` |
| **Pacotes-chave** | `@modelcontextprotocol/client` / `server` / `node` | `2.6.0` / `2.6.0` / `2.1.3` |
| **Pacotes-chave** | `zod` / `cloudflare` / `better-sqlite3` / `typescript` / `vitest` | `4.6.7` / `^7.5.0` / `^13.2.0` / `^7.1.2` / `^5.1.2` |
| **Segurança npm** | `audit --omit=dev` / `audit --include=dev` | `0` total / `10` total (`7` moderate, `3` low, `0` high, `0` critical) |
| **Governança MCP** | `owner-governance` / `surface-governance` / `typecheck:strict:src.copilot` | `70 owners, 231 edges, 0 SCCs` / `83 public, 46 testing, 0 violations` / `exit 0` |
| **Superfície** | Total / Read / Index / Write / Git / Validation / Runtime / Conn / SDK | `88` (`16 / 7 / 9 / 9 / 6 / 37 / 3 / 1`) · `55` readOnly, `25` bounded, `8` destructive, `9` openWorld |
| **Envelope `tools/list`** | `full` / `latency` / `readonly` / `research` / `minimal` / `cloudflare` | `142.657 B` / `109.245 B` / `77.443 B` / `45.765 B` / `25.545 B` / `18.081 B` (teto `409.600 B`) |
| **OAuth store** | `dynamicClientCount` / `tokenCount` / rotação | `7` clientes / `2` tokens (apenas hashes) / `one-time-rotating-persistent` |
| **TTL OAuth efetivo** | `accessTokenTtlSeconds` / `refreshTokenTtlSeconds` / `clientTtlSeconds` | `3600s` (1 h) / `604800s` (7 d) / `2592000s` (30 d) |
| **Compatibilidade (audit)** | Observações / Req. protocolo (`2025` / `2026`) / Host (`chatgpt` / `claude` / `unknown`) | `2.214` / `1.950` (`191` / `1.759`) / `11` / `0` / `179` |
| **Grants (audit)** | Total (`authorization_code` / `refresh_token`) / Origem (`cimd` / `dcr`) | `74` (`52` / `22`) / `25` / `49` |
| **Cloudflare** | Conexões HA / RTT QUIC / `requestErrors` (acumulado) / Regras | `4` (`gru13×2`, `gru17`, `gru23`) / `18–23 ms` / `1/65–69` (`1,45%–1,54%`) / `3` rulesets |
| **Índice local** | Arquivos / Símbolos / Imports / Chunks / Stale | `3.027` / `13.946` / `6.788` / `4.860` / `0` (`21,3 MB` indexados) |
| **Artefatos `.ai`** | `jobs` total / excedentes / `cloudflared.log` | `794` arq. (`397` jobs, `2,86 MB`) / `314` arq. (`157` jobs, `676 KB`) / `1,1 MB` (`0600`) |
| **Status globais** | `mcp_smoke_workspace` / `network_posture` / `apps_sdk_readiness` | `degraded` (`WORKSPACE_DIRTY`, 13/13 ok) / DNS `ok`, CP `degraded` / `submissionReady: true` |

*Nenhum segredo, token, chave privada, IP de origem ou URL com parâmetros de autorização foi incluído neste documento.*

## Verificação após as correções

Em 27/12/2026, a auditoria das chamadas recebidas confirmou dois bloqueios do lote de 25 operações em 14 arquivos. Às 16h32min53s UTC, o trecho procurado em `diagnostics/oauth-smoke/runtime.js` não foi localizado e o hash de `test_mcp_gemini_text.spec.js` divergiu. Às 16h34min01s UTC persistiu a divergência de hash. O preflight impediu as escritas. A auditoria permite identificar os alvos pelas chaves de correlação, mas não permite saber qual hash o cliente enviou. A resposta textual de 28 bytes ocultava os motivos.

O perfil Google mantém os canais estruturado e textual. O texto identifica as falhas, operações e alvos disponíveis, o estado da escrita e as opções inativas. Para recuperar, releia com `hashMode=full`, confira o texto atual, use o `sha256` integral e valide com `dryRun=true` sem `confirmBatch`. Aplique com `dryRun=false` e `confirmBatch=true` somente após revisar a prévia. Em execução parcial, reconcilie primeiro os alvos.

As marcações da fase 0 indicam cobertura funcional com duas ressalvas. O terminal pode devolver argumentos e comandos sem sanitização, por isso a projeção textual de sessão os omite. O diagnóstico específico de loopback exige evidência de endereço local. Um bloqueio anterior à entrega depende do aplicativo. A redução do orçamento de leitura ficou explícita. A troca para texto exclusivo, a mudança da rotação de tokens e intervenções no plano Cloudflare continuam fora deste aceite.

Os 132 testes focados passaram. O teste HTTP com registro Google simulado e dois arquivos temporários cobriu ambos os perfis de protocolo, falhas sem alteração dos arquivos, opção inválida, prévia e escrita. A interface Gemini Web ainda requer confirmação pelo próprio cliente.

### Aceite do servidor

A suíte final `mcp-full` passou nos 836 testes de 133 arquivos, com tipagem estrita, lint, arquitetura e contratos de documentação aprovados. O teste de impacto passou a selecionar uma revisão que alterou o escopo indexado, pois a revisão anterior do Model Gateway não o alterava. O diagnóstico do túnel também descarta a primeira linha incompleta de uma leitura limitada para que uma data cortada não reclassifique um erro histórico.

Após a última promoção, o processo 185312 respondeu HTTP 200 local e publicamente. O smoke autenticado coincidiu em 88/88 esquemas. Nos dois endpoints de descoberta OAuth, as origens do Gemini, ChatGPT e Claude receberam 204 com a origem correspondente e o controle externo recebeu 403. Na janela observada, 142 registros anteriores foram separados e houve zero erros atuais de origem, transporte e abertura de métricas. O teste público de origens verifica CORS, sem simular a interface dos aplicativos.
