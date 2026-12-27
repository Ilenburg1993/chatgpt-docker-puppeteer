# Copilot MCP Server

Servidor MCP canônico para conectar ChatGPT, Gemini e outros clientes ao workspace real do projeto.

## Transportes

HTTP local:

```bash
node src/copilot/mcp/cli/index.js --transport http
```

Endpoint local:

```text
http://127.0.0.1:3333/mcp
```

Stdio local:

```bash
node src/copilot/mcp/cli/index.js --transport stdio
```

## ChatGPT

O ChatGPT deve receber uma URL HTTPS que aponte para `/mcp`. O modo principal deste projeto agora e
Cloudflare Tunnel permanente no dominio `aurelin.org`:

```text
https://mcp.aurelin.org/mcp
```

Cloudflare Tunnel permanente:

```bash
npm run copilot:mcp:cloudflare:doctor
COPILOT_MCP_AUTH_MODE=oauth COPILOT_MCP_AUTH_ENFORCEMENT=all \
  CLOUDFLARE_TUNNEL_TOKEN_FILE=src/copilot/.ai/cloudflare/workspace-mcp-dev.token \
  npm run copilot:mcp:cloudflare:up
```

Em outro terminal:

```bash
npm run copilot:mcp:cloudflare:status
npm run copilot:mcp:cloudflare:remote-audit
npm run copilot:mcp:cloudflare:edge-audit
npm run copilot:mcp:cloudflare:edge-backup-create
npm run copilot:mcp:cloudflare:edge-backup-list
npm run copilot:mcp:cloudflare:edge-policy-apply
npm run copilot:mcp:cloudflare:edge-policy-diff
npm run copilot:mcp:cloudflare:edge-policy-plan
npm run copilot:mcp:cloudflare:edge-snapshot
npm run copilot:mcp:cloudflare:smoke
npm run copilot:mcp:oauth:smoke -- --approve-owner
```

**Resultados no Gemini.** O emissor local consulta o cadastro DCR pelo identificador do cliente
no token verificado. Se todos os retornos registrados seguirem o padrão do Google Connected Apps
`user_bound_custom-mcp-`, o servidor envia JSON compacto em `content[].text` junto com
`structuredContent`. A seleção vale por chamada e preserva os escopos, o proprietário, os
contratos de `search` e `fetch` e as respostas padrão dos demais clientes. O terminal omite
argumentos e ambiente na cópia textual. A própria saída de um comando pode conter dados sensíveis.

Para testar no Gemini, peça uma leitura de `package.json` com `repo_read_file` e confira o valor
exato de `name` nos blocos de texto. Em seguida, peça duas páginas de `repo_tree` com
`maxEntries=1` usando o cursor de continuação. Em páginas e lotes com orçamento ajustável, o
perfil limita os dados internos a 256 KiB. Se aparecer `partialText`, reduza o intervalo de
leitura. Antes de repetir uma escrita, confira o efeito. Para voltar ao formato anterior,
configure `COPILOT_MCP_DEV_OAUTH_GEMINI_TEXT_RESULTS=false` no processo e reinicie o MCP.

**Escritas em lote.** Use `repo_apply_patch_batch` com `dryRun=true` para validar âncoras.
Omita `confirmBatch` na prévia. Para aplicar o lote revisado, use `dryRun=false` e `confirmBatch=true`.
Em `global-preflight`, `preflightBlockedApply=true` indica que nenhuma escrita começou.
Confira `failures[].path`, `index`, `code` e `nextAction`. Em `EEXPECTEDHASH`, releia o arquivo
com `hashMode=full`, revise a diferença e use o `sha256` integral como `expectedHash` do alvo.
O `returnedSha256` identifica apenas o trecho retornado. Em aplicação parcial, confira os arquivos
antes de repetir qualquer operação. Em `PERMISSION_DENIED` com “This website is inaccessible” e
URL local, confira o registro do MCP e as permissões do host. Use o editor local se o aplicativo
impedir o envio. O servidor só pode diagnosticar diretamente chamadas que recebe.

A confirmação local aceita até três tentativas dentro dos mesmos cinco minutos. A recusa, o
sucesso ou o reinício encerram o ticket. O navegador recebe orientação em HTML em caso de erro.

**Gemini e ChatGPT no emissor HTTPS embutido.** Ao cadastrar `https://mcp.aurelin.org/mcp` com
registro dinâmico, deixe o ID e o segredo em branco. Confira a URI de retorno e os escopos. A
omissão de `scope` concede todas as permissões de repositório após aprovação, inclusive administração.
Execute o comando exibido pelo emissor na raiz do Dev Container e informe a resposta somente
na página original. A prova vale por cinco minutos e uma tentativa. O acesso ao terminal e à
chave local equivale à autoridade de aprovar clientes. O HTTP de loopback é exclusivo para desenvolvimento.

Na primeira instalação, crie a chave ao lado do arquivo de clientes. O comando preserva uma chave
existente. Use o mesmo caminho de clientes no servidor e na CLI. Mantenha os dois fora do Git.

```bash
(umask 077; set -C; openssl rand -hex 32 > "${COPILOT_MCP_DEV_OAUTH_CLIENT_FILE:-src/copilot/.ai/mcp/oauth-clients.json}.owner.key")
```

`status` mostra a URL permanente `https://mcp.aurelin.org/mcp` para colar no ChatGPT. O modo
canônico de autenticação é `OAuth`; `none-dev` fica apenas como fallback controlado. O issuer OAuth
dev embutido usa ES256 por padrão com a chave em `src/copilot/.ai/mcp/oauth-dev-es256-private-key.pem`
e mantém a chave RS256 legada em `src/copilot/.ai/mcp/oauth-dev-private-key.pem` para evitar
relinking desnecessário após restart. Os refresh tokens rotativos tambem persistem, mas somente como
hashes SHA-256, em `src/copilot/.ai/mcp/oauth-refresh-tokens.json`; isso preserva o linking do
ChatGPT durante restarts sem gravar refresh token em claro. Clientes DCR publicos ficam em
`src/copilot/.ai/mcp/oauth-clients.json`, tambem ignorado por git, para que um `client_id` emitido
antes do restart continue valido quando o ChatGPT repetir o fluxo OAuth. Replay de DPoP e
`private_key_jwt` também sobrevive a restart no `copilot.sqlite`: somente SHA-256 da chave de replay
é persistido, separado por namespace e com expiração/limite por namespace. A runtime do issuer é uma
única geração explícita: request budgets, response policy e DPoP são sub-runtimes instance-owned
criadas uma vez por `createDevOAuthRuntime()`, sem caches/`WeakMap`s mutáveis em module scope. Use
`COPILOT_MCP_DEV_OAUTH_ROTATE_KEY=true` apenas quando quiser forçar rotação da chave. Use
`npm run copilot:mcp:cloudflare:remote-audit` para comparar a config remota Cloudflare contra o
estado canônico local sem imprimir tokens. O perfil remoto canônico do tunnel usa
`https://127.0.0.1:3333`, `http2Origin=true` e `originServerName=mcp.aurelin.org`. O endpoint
`http://127.0.0.1:3333` acima continua sendo uma superfície local/manual de compatibilidade e não
deve ser confundido com o origin atual do Cloudflare Tunnel. Use
`npm run copilot:mcp:cloudflare:edge-audit` para auditar, quando o token permitir, rulesets da zona
que possam interferir em MCP/OAuth: cache, WAF, rate limit e transform rules. Se o token atual ainda
nao tiver `Zone:Read`/`Zone Rulesets:Read`, o comando retorna estado parcial com permissoes
faltantes em vez de expor segredos. Use `npm run copilot:mcp:cloudflare:edge-policy-plan` para gerar
a proposta canonica plan-only de rulesets Cloudflare antes de qualquer alteracao manual ou futura
automacao de mutacao. Use `npm run copilot:mcp:cloudflare:edge-policy-diff` para comparar o estado
real da edge com essa proposta canonico sem aplicar nenhuma alteracao. Use
`npm run copilot:mcp:cloudflare:edge-snapshot` para capturar tunnel, DNS, rulesets e diff em um
unico JSON antes de qualquer mudanca Cloudflare. Use
`npm run copilot:mcp:cloudflare:edge-backup-create` para persistir esse snapshot em
`src/copilot/.ai/cloudflare/edge-snapshots/`, ignorado pelo Git, antes de mudar cache, WAF ou rate
limits. Use `npm run copilot:mcp:cloudflare:edge-backup-list` para localizar o backup mais recente
antes/depois de uma alteracao operacional. Use `npm run copilot:mcp:cloudflare:edge-policy-apply`
para dry-run do aplicador com backup obrigatorio. Aplicacao real exige chamar o CLI com
`edge-policy-apply --apply --confirm-apply` ou a tool MCP com `dryRun=false` e `confirmApply=true`.
Quick Tunnel continua disponivel como fallback explicito:

```bash
COPILOT_MCP_CLOUDFLARE_MODE=temporary-quick npm run copilot:mcp:cloudflare:quick
```

## Semântica de conexão e reconexão

No runtime atual, **reconnect** não é um único fenômeno. Diagnóstico e operação devem distinguir:

1. **continuidade do access token OAuth** — uma nova conexão HTTP pode continuar autorizada enquanto
   o JWT ainda estiver válido;
2. **refresh OAuth** — após expiração do access token, `refresh_token` rotativo cria nova family
   member; `offline_access` é anunciado e o issuer persiste somente hashes;
3. **compatibilidade 2025** — GET/SSE, `Mcp-Session-Id` e `Last-Event-ID` pertencem exclusivamente à
   era legacy e não provam continuidade MCP 2026;
4. **subscription MCP 2026** — notifications usam `subscriptions/listen`. Se a stream termina
   remotamente, o owner do client precisa abrir uma nova `listen()`; o SDK não transforma isso em
   replay legacy implícito;
5. **snapshot administrativo do ChatGPT** — tools/actions aprovadas pelo host possuem lifecycle de
   `Refresh`/revisão próprio. `server/discover`, `tools/list`, TTL ou `list_changed` no origin não
   provam que esse snapshot administrativo foi atualizado.

O smoke canônico usa **MCP 2026-07-28 pelo SDK oficial v2** e CIMD. O caminho stateful/SSE 2025 e
DCR são compatibilidade opt-in e devem ser rotulados como tal. `mcp_runtime_health` e
`mcp_capabilities_summary view=status` expõe `descriptorObservation`, cujo scope é somente o que
esta geração do origin observou; `chatgptActionSnapshot.observableFromOrigin=false` é intencional.

Depois de mudar descriptors/actions, use o fluxo de **Refresh/review do app no ChatGPT** quando o
host precisar reaprender a surface. Reiniciar ou reconectar o MCP, por si só, não é evidência de
refresh administrativo.

### Tool surface e discovery

`COPILOT_MCP_TOOL_SURFACE=full` permanece o default do conector geral. As surfaces `latency`,
`minimal`, `cloudflare`, `readonly` e `research` são advertisement profiles estáticos e opt-in;
`claude` e `safe` são aliases explícitos do profile canônico `research`. MCP 2026 `server/discover`
descobre versões/capabilities do servidor, enquanto `tools/list` entrega o catálogo de descriptors;
nenhum dos dois cria progressive tool discovery no ChatGPT. Uma projeção que resulte acidentalmente
em zero tools falha na inicialização; zero advertised tools exige
`COPILOT_MCP_TOOL_SURFACE_ALLOW_EMPTY=true`.

## Claude

O mesmo endpoint remoto tambem pode ser usado em Claude custom connectors:

```text
Name: Repo DevContainer MCP
Remote MCP server URL: https://mcp.aurelin.org/mcp
OAuth Client ID: deixar vazio
OAuth Client Secret: deixar vazio
```

O servidor publica metadata OAuth raiz e path-specific em
`/.well-known/oauth-protected-resource/mcp`. Veja também:

- `src/copilot/docs/CLAUDE_MCP_CONNECTOR_RUNBOOK.md`
- `src/copilot/docs/INVESTIGACAO-CLAUDE-MCP-OAUTH-CLOUDFLARE-STDIO-2026-06-11.md`

## Superfície operacional

O registry atual expõe leitura, escrita controlada, Git governado, reload do próprio MCP, control
plane LLM-B, manutenção e diagnóstico. `mcp_capabilities_summary` é a autoridade para a lista
completa; os itens abaixo destacam as superfícies centrais, não um inventário exaustivo.

- `repo_status`
- `repo_tree`
- `repo_read_file`
- `repo_read_file_chunks`
- `repo_diff_files`
- `repo_search_text`
- `repo_find_symbol_usages`
- `repo_symbol_search`
- `repo_file_outline`
- `repo_index_status`
- `repo_index_build`
- `repo_index_search`
- `repo_find_imports`
- `repo_graph`
- `repo_change_impact`
- `repo_find_orphan_imports`
- `git_status`
- `git_diff`
- `git_log`
- `git_branch_info`
- `git_stage` (`dryRun=true` for preview)
- `git_commit` (`dryRun=true` for preview)
- `git_push` (`dryRun=true` for configured-upstream preflight)
- `mcp_reload_status` / `mcp_reload_schedule` (`dryRun=true` for reload preview)
- `llmb_live_readiness` (`readiness|runs`)
- `llmb_live_test_plan` / `llmb_live_test_run`
- `project_doctor`
- `run_copilot_validator`
- `job_get_output`
- `job_cancel`
- `mcp_connection_readiness` (`readiness|profile|url-check|current-url|auth-profile`)
- `copilot_sessions`
- `repo_write_file`
- `repo_create_file`
- `repo_apply_patch`
- `repo_move_file`
- `repo_remove_file`
- `mcp_capabilities_summary`
- `mcp_cleanup_ai_artifacts`
- `mcp_smoke_workspace`
- `mcp_tunnel_status`
- `mcp_runtime_health`

### Arquitetura e governança de surfaces

A API interna do MCP é deliberadamente separada por audience. Imports de produção usam apenas
aliases exatos `#copilot/mcp/public/...`; white-box tests usam `#copilot/testing/mcp/...`, sempre
apontando para uma membrane física `testing/`. Não existe aggregate root público implícito e a mera
existência de um `index.js` não cria surface de package.

Snapshot arquitetural atual: **83 public aliases** e **46 testing aliases**. O valor não é uma meta
a ser preservada: `copilot:mcp:surface-governance:check` exige, em uma única varredura, target na
membrane correta, consumer real, owner MCP concreto, consumer operacional para public e ausência de
testing leakage para runtime. `copilot:mcp:owner-governance:check` deriva e ratcheta ainda
audiences, authority classes, policy hooks e o grafo direto owner→owner; ciclos e divergência do
manifest v2 são falhas arquiteturais. Aliases sem consumer são removidos/demovidos, não mantidos por
compatibilidade inercial.

Workspace identity também é uma authority explícita, mas não é filesystem authority nem config
ambiental. `MCP_WORKSPACE_ROOT` deriva da localização física de `workspace/contracts/root.js`;
`resolveMcpWorkspaceIdentityPath` ancora paths configurados relativos nessa identidade. O manifest
`config/architecture/copilot-mcp-workspace-identity.json` ratcheta os consumers desses exports e o
baseline MCP proíbe `process.cwd()`. Factories que recebem paths já autorizados/absolutos os
rejeitam quando relativos em vez de reinterpretá-los silenciosamente pelo diretório de lançamento.

Custos de public import são governados separadamente por `copilot:mcp:public-api-cost:check`:
closure estática, módulos, source bytes, external packages, tier e import purity transitiva.
Cold-import wall/RSS existe como benchmark versionado, mas é um gate raro; a baseline estrutural
barata participa do architecture barrier. Rebaseline só é aceitável quando a mudança de
surface/custo é intencional e explicada no roadmap arquitetural.

Dependencies runtime não podem ficar invisíveis ao grafo. `import(expr)` computed é proibido; lazy
loading usa somente `import('<literal>')` e precisa constar em `copilot-mcp-dynamic-graph.json` com
source owner, target owner/membrane quando MCP, audience, load policy e expected count. O mesmo
manifest governa subprocessos: cada launcher declara
executable/cwd/env/credential/signal/terminality, completion/cancellation/process-group e bound,
sempre associado ao owner mais profundo existente.

Validator job tools accept optional `timeoutMs` between 1000 and 3600000. Job records include the
command, args, timeout, exit code, signal and `timedOut` flag.

## Operação automática e limites

- `mcp_smoke_workspace` é agendado uma vez após o HTTP subir, sem bloquear startup. Configure com
  `COPILOT_MCP_STARTUP_SMOKE_ENABLED` e `COPILOT_MCP_STARTUP_SMOKE_DELAY_MS`; o estado aparece em
  `/health`.
- O JWKS remoto de autorização é pré-aquecido sem fabricar token, dois segundos após o listener
  subir por default. Configure com `COPILOT_MCP_JWKS_WARMUP_ENABLED` e
  `COPILOT_MCP_JWKS_WARMUP_DELAY_MS`; o estado aparece em `/health.authJwksWarmup` e o cache
  `oauth-remote-jwks` aparece nas métricas TTL de `mcp_runtime_health`.
- State de quick tunnel só é removido automaticamente quando o JSON é válido, o PID está morto e a
  idade excede `COPILOT_MCP_CLOUDFLARE_STALE_AFTER_MS`.
- `mcp_cleanup_ai_artifacts` aceita apenas artefatos `.json/.log` com nome UUID estrito em
  `src/copilot/.ai/jobs`, usa dry-run por default e limita cada aplicação a 500 arquivos.
- Headers de proxy são confiados apenas de peer loopback por default. Use
  `COPILOT_MCP_HTTP_TRUST_PROXY_HEADERS=true|false|loopback`; `X-Forwarded-For` requer ainda
  `COPILOT_MCP_HTTP_TRUST_X_FORWARDED_FOR=true`.
- O registry avisa antes do teto de tools por `COPILOT_MCP_REGISTRY_TOOL_COUNT_WARN_PERCENT`
  (default 80%).
- Handoffs pendentes expiram por default em cinco minutos; ajuste com
  `COPILOT_HANDOFF_PENDING_TTL_MS`.

## Copilot SDK / LLM-B

The LLM-B chat can opt into this MCP server without depending on it:

```bash
COPILOT_MCP_SERVERS=copilot-local npm run terminal:llm-b
```

The `copilot-local` server is registered as a stdio MCP config that launches:

```bash
node src/copilot/mcp/cli/index.js --transport stdio
```

By default `COPILOT_MCP_SERVERS` remains empty, so LLM-B boots normally when the MCP server is
offline. `copilot_sessions action=list` continua descrevendo apenas sessões SDK registradas **no
processo MCP atual**; o terminal externo é outro processo. Para evidência operacional desse runtime
separado, use o control plane allowlisted:

- `llmb_live_readiness view=readiness`: executa somente o readiness canônico, sem provider/model
  turn. Fresh calls usam subprocesso supervisionado call-scoped; cancellation/timeout encerram o
  process group e aguardam `close`, inclusive quando o child está dentro de trabalho nativo
  `better-sqlite3`. Operational cache é bounded a 30 s e só aceita snapshot estável; a security
  redaction proof tem identity/lifetime independente, context/fingerprint-bound. O wire default é
  task-first e compacto; use `includeDetails=true` apenas quando precisar da árvore diagnóstica
  completa;
- `llmb_live_readiness view=runs`: chama diretamente o fixed read-only persisted-runs command e lê o
  histórico live persistido no SQLite + detached manifests; não executa o readiness path;
- `llmb_live_test_cancel`: cancela somente um run detached pelo `runId` estrito depois de verificar
  em `/proc` que o PID ainda pertence ao harness e ao `out-dir` registrados, evitando o risco de PID
  reciclado;
- `llmb_live_test_plan`: mostra script, cenário, transporte e se pode haver AI Credits/quota
  externa;
- `llmb_live_test_run`: usa exclusivamente
  `scripts/model-gateway/commands/model-gateway-terminal-llm-b-live-test.mjs`; o default é
  `control-only`; turn/provider real exige `confirmModelUsage=true`.

O contrato canônico do harness é `--control-only`. `--no-pr` existe apenas como alias deprecated
para automações anteriores ao billing usage-based de 2026.

A autoridade especializada vigente para essa fronteira é
`src/copilot/docs/WORKSPACE_LLMB_MCP_TASKGROUP_READINESS_AUDITORIA_PROFUNDA_ESTADO_ATUAL_ESTADO_ALVO_ROADMAP_2026-08-26.md`.
Ela registra os fault tests de cancellation, environment authority, proof reuse, SQLite v14/latest,
retention e o rebaseline hash-bound. No conjunto final local de publicação de 26/08, fresh
operational proof-reuse ficou em p50 ~6,382 s, p95 ~6,552 s e max ~6,569 s em N=20, com lifecycle 27
created/27 terminated/current=0; o SLO local de acceptance permanece p95 <=7,0 s. O barrier pré/pós
benchmark cobriu os 79 arquivos modificados/untracked e permaneceu byte-identical. Esses números não
substituem a acceptance host-real depois de publish/reload.

### Git governado

Git mutation não é um shell Git. `git_stage` aceita apenas paths relativos explícitos e rejeita `.`,
globs, pathspec magic e valores option-like. `git_commit` opera somente sobre o index já staged, com
precondition de HEAD e identidade Git configurada. `git_push` não aceita remote/refspec/force:
resolve exclusivamente o upstream existente da branch, executa `push --dry-run` antes do push real e
exige `expectedHead`, `expectedUpstream` e `confirmPush=true`.

### Reload do próprio MCP

`mcp_reload_schedule` agenda um helper detached allowlisted e devolve a resposta JSON-RPC **antes**
do restart. O helper aceita somente os perfis `quic`, `h2` ou `auto`, reutiliza o restart
stateful/Cloudflare canônico e persiste o estado em `src/copilot/.ai/mcp/mcp-reload-state.json`. Não
existe argumento de shell, comando, path ou env arbitrário. Após a reconexão, consulte
`mcp_reload_status` e `mcp_post_restart_readiness`.

As ferramentas usam a política de path existente e permanecem sob a raiz do workspace. As tools de
escrita controlada retornam diff unificado, suportam `dryRun` quando aplicável e gravam metadados de
auditoria MCP sem persistir o texto editado no log. Operações destrutivas exigem confirmação
explícita nos argumentos.

As tools MCP de leitura espelham o plano de IO usado pelas tools locais da LLM-B:

- `repo_tree` aceita `path=""` como default `src/copilot`; use `path="."` para a raiz real.
- `repo_tree` com `path="."` redige caminhos protegidos na listagem e retorna `blockedEntriesCount`.
- `repo_search_text` aceita `contextLines` de 0 a 48, `cursor` retornado por `nextCursor` e separa
  `returnedMatchCount`, `returnedLineCount`, `totalMatchCount` e `totalLineCount`.
- `repo_read_file` retorna `sha256` e `returnedSha256` para permitir read -> apply/write com
  `expectedHash`.
- `repo_read_file_chunks` pagina arquivos grandes por linhas e separa `returnedLineCount`,
  `lastScannedLine`, `fileTotalLines` e `fileTotalLinesKnown`.
- `repo_bulk_inspect single={op:"stat",args:{...}}` usa o stat canônico de IO e pode calcular
  `sha256` sob limite de bytes; `operations=[...]` mantém o modo heterogêneo/batch.
- `repo_diff_files` usa o diff canonico de IO para comparar dois arquivos do workspace.
- `repo_find_symbol_usages` espelha `find_symbol_usages` para analise de impacto textual com busca
  whole-word por padrao.
- `repo_symbol_search` espelha `workspace_symbol_search` para navegacao por declaracoes, usando o
  indice simbolico compartilhado como fast path e `rg` como fallback de completude quando
  necessario.
- `repo_file_outline` espelha `workspace_parse_file` para symbols/imports/exports/outline sem expor
  runtime da LLM-B.
- `repo_index_status`, `repo_index_build`, `repo_index_search`, `repo_find_imports` e
  `repo_find_orphan_imports` reutilizam a mesma engine FTS5/simbólica compartilhada.
- `repo_graph` e `repo_change_impact` usam os mesmos file/import facts já persistidos nesse índice;
  não reparseiam source nem fazem traversal adicional. A resolução relative/package-import é única em
  `infra/indexing/module-resolution`, enquanto SCC, reachability, shortest path e reverse closure são
  algoritmos puros em `infra/indexing/graph`.

Erros recuperaveis usam contratos estaveis em `structuredContent`:

- `code`: identificador estavel, por exemplo `ERR_EMPTY_PATH`, `ERR_PATH_DENIED`,
  `ERR_INVALID_CURSOR`.
- `error`: mensagem humana.
- `hint`: orientacao curta de recovery quando disponivel.
- `details`: metadados especificos da tool, preservando compatibilidade com chamadas existentes.

A LLM-B continua independente do MCP server. Ela pode consumir MCP por opt-in, mas o chat local nao
passa a depender do servidor MCP para boot ou uso normal.

## Perfil do conector ChatGPT

Com o servidor HTTP local em execução:

```bash
curl http://127.0.0.1:3333/chatgpt-connector.json
```

O endpoint retorna nome, descrição, URL pública esperada, checklist de túnel e prompts de smoke test
para preencher o formulário em ChatGPT > Settings > Connectors > Create.
