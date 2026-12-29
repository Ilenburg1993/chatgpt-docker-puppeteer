# WORKSPACE MCP — Tools, Infra/IO e Contratos de Execução

## Reauditoria profunda independente: estado atual, bugs, gaps, oportunidades de upgrade, estado-alvo e roadmap

**Data de referência:** 2026-08-28  
**Escopo principal:** `src/copilot/mcp/**`, com extensão deliberada somente às camadas diretamente necessárias para a correção das tools — sobretudo `src/copilot/infra/io/**`, indexing, process execution, auth, registry, runtime generation, maintenance, validation e Model Gateway.  
**Documento-base integralmente relido:** `src/copilot/docs/WORKSPACE_MCP_TOOLS_CAPABILIDADES_AUTONOMIA_AUDITORIA_PROFUNDA_GAPS_UPGRADES_ROADMAP_2026-08-28.md`  
**Baseline Git auditado:** `main@a797d37809f3a15846bad9407b8bcd3df41ecb02`, igual a `origin/main`, divergência `0/0`.  
**Estado desta rodada:** **auditoria e planejamento concluídos; nenhuma transformação de código realizada**. A única mutação desta rodada é a criação deste documento.

---

# Índice

1. [Propósito e posição deste documento](#1-propósito-e-posição-deste-documento)
2. [Resumo executivo](#2-resumo-executivo)
3. [Método de auditoria e critérios de evidência](#3-método-de-auditoria-e-critérios-de-evidência)
4. [Baseline reproduzível da geração auditada](#4-baseline-reproduzível-da-geração-auditada)
5. [Os três planos que não podem voltar a ser confundidos](#5-os-três-planos-que-não-podem-voltar-a-ser-confundidos)
6. [Inventário quantitativo da surface atual](#6-inventário-quantitativo-da-surface-atual)
7. [Mapa arquitetural atual](#7-mapa-arquitetural-atual)
8. [Invariantes arquiteturais que passam a governar o trabalho](#8-invariantes-arquiteturais-que-passam-a-governar-o-trabalho)
9. [Findings priorizados](#9-findings-priorizados)
10. [F-01 — bypass de rate limiting por bearer não autenticado](#10-f-01--bypass-de-rate-limiting-por-bearer-não-autenticado)
11. [F-02 — quota de tool vinculada ao token bruto, não ao principal](#11-f-02--quota-de-tool-vinculada-ao-token-bruto-não-ao-principal)
12. [F-03 — quarantine persistida não é principal-bound](#12-f-03--quarantine-persistida-não-é-principal-bound)
13. [F-04 — quarantine não possui lifecycle/retention governado](#13-f-04--quarantine-não-possui-lifecycleretention-governado)
14. [F-05 — `repo_move_file` contém branch destrutivo sob autoridade `write`](#14-f-05--repo_move_file-contém-branch-destrutivo-sob-autoridade-write)
15. [F-06 — overwrite por move não possui precondition de destino](#15-f-06--overwrite-por-move-não-possui-precondition-de-destino)
16. [F-07 — budgets internos podem exceder o teto wire externo](#16-f-07--budgets-internos-podem-exceder-o-teto-wire-externo)
17. [F-08 — rejeição de resultado pode ocorrer depois de uma mutação aplicada](#17-f-08--rejeição-de-resultado-pode-ocorrer-depois-de-uma-mutação-aplicada)
18. [F-09 — serializabilidade de resultado falha aberta](#18-f-09--serializabilidade-de-resultado-falha-aberta)
19. [F-10 — output schema é warning, não enforcement](#19-f-10--output-schema-é-warning-não-enforcement)
20. [F-11 — somente 11,4% das tools têm output schema específico](#20-f-11--somente-114-das-tools-têm-output-schema-específico)
21. [F-12 — taxonomia de erro ainda é fragmentada](#21-f-12--taxonomia-de-erro-ainda-é-fragmentada)
22. [F-13 — vinte tools mutantes ainda admitem late completion invisível](#22-f-13--vinte-tools-mutantes-ainda-admitem-late-completion-invisível)
23. [F-14 — cursores não são vinculados a uma geração de dados](#23-f-14--cursores-não-são-vinculados-a-uma-geração-de-dados)
24. [F-15 — o índice conhece freshness, mas não possui generation token](#24-f-15--o-índice-conhece-freshness-mas-não-possui-generation-token)
25. [F-16 — runtime carregado e fonte publicada podem divergir sem um estado explícito de drift](#25-f-16--runtime-carregado-e-fonte-publicada-podem-divergir-sem-um-estado-explícito-de-drift)
26. [F-17 — analytics usa epoch para `current`, mas cohort semântico pede fingerprint/certificate](#26-f-17--analytics-usa-epoch-para-current-mas-cohort-semântico-pede-fingerprintcertificate)
27. [F-18 — tracing de entrada existe; propagação composta ainda não](#27-f-18--tracing-de-entrada-existe-propagação-composta-ainda-não)
28. [F-19 — Apps SDK readiness ainda depende parcialmente de prova lexical](#28-f-19--apps-sdk-readiness-ainda-depende-parcialmente-de-prova-lexical)
29. [F-20 — LLM-B/Model Gateway possui diagnóstico de parity, mas não owner de reconcile](#29-f-20--llm-bmodel-gateway-possui-diagnóstico-de-parity-mas-não-owner-de-reconcile)
30. [F-21 — protocolos assíncronos próprios estão fragmentados](#30-f-21--protocolos-assíncronos-próprios-estão-fragmentados)
31. [F-22 — 88 tools já justificam experimento de progressive discovery](#31-f-22--88-tools-já-justificam-experimento-de-progressive-discovery)
32. [F-23 — duplicação `structuredContent` + text permanece dívida protocolar](#32-f-23--duplicação-structuredcontent--text-permanece-dívida-protocolar)
33. [F-24 — supply-chain maintenance ainda é estreita](#33-f-24--supply-chain-maintenance-ainda-é-estreita)
34. [F-25 — contracts são estáticos onde alguns riscos são dependentes dos argumentos](#34-f-25--contracts-são-estáticos-onde-alguns-riscos-são-dependentes-dos-argumentos)
35. [F-26 — change sessions continuam ausentes](#35-f-26--change-sessions-continuam-ausentes)
36. [F-27 — ergonomia de terminal ainda deixa round trips evitáveis](#36-f-27--ergonomia-de-terminal-ainda-deixa-round-trips-evitáveis)
37. [F-28 — audit sessions incrementais ainda não existem](#37-f-28--audit-sessions-incrementais-ainda-não-existem)
38. [F-29 — semantic/LSP intelligence permanece deliberadamente adiada](#38-f-29--semanticlsp-intelligence-permanece-deliberadamente-adiada)
39. [Questões antigas encerradas ou reclassificadas](#39-questões-antigas-encerradas-ou-reclassificadas)
40. [Estado-alvo arquitetural](#40-estado-alvo-arquitetural)
41. [Modelo-alvo de autorização e identidade](#41-modelo-alvo-de-autorização-e-identidade)
42. [Modelo-alvo de resultados, budgets e receipts de mutação](#42-modelo-alvo-de-resultados-budgets-e-receipts-de-mutação)
43. [Modelo-alvo de cancellation e long-running work](#43-modelo-alvo-de-cancellation-e-long-running-work)
44. [Modelo-alvo de paginação, índice e freshness](#44-modelo-alvo-de-paginação-índice-e-freshness)
45. [Modelo-alvo de observabilidade e geração](#45-modelo-alvo-de-observabilidade-e-geração)
46. [Modelo-alvo de tool surface e discovery](#46-modelo-alvo-de-tool-surface-e-discovery)
47. [Roadmap completo](#47-roadmap-completo)
48. [Faixa 0 — congelar baseline e gates](#48-faixa-0--congelar-baseline-e-gates)
49. [Faixa 1 — corrigir rate limiting e identidade de quota](#49-faixa-1--corrigir-rate-limiting-e-identidade-de-quota)
50. [Faixa 2 — fechar principal-bound quarantine e retention](#50-faixa-2--fechar-principal-bound-quarantine-e-retention)
51. [Faixa 3 — fechar wire-result integrity e budgets](#51-faixa-3--fechar-wire-result-integrity-e-budgets)
52. [Faixa 4 — autoridade dinâmica e overwrite seguro](#52-faixa-4--autoridade-dinâmica-e-overwrite-seguro)
53. [Faixa 5 — cancellation/commit-point semantics](#53-faixa-5--cancellationcommit-point-semantics)
54. [Faixa 6 — generation-bound cursors e index generation](#54-faixa-6--generation-bound-cursors-e-index-generation)
55. [Faixa 7 — runtime drift, certificates e analytics cohorts](#55-faixa-7--runtime-drift-certificates-e-analytics-cohorts)
56. [Faixa 8 — Model Gateway parity recovery](#56-faixa-8--model-gateway-parity-recovery)
57. [Faixa 9 — unificação gradual do modelo assíncrono](#57-faixa-9--unificação-gradual-do-modelo-assíncrono)
58. [Faixa 10 — supply-chain intelligence](#58-faixa-10--supply-chain-intelligence)
59. [Faixa 11 — output contracts e redução de duplicação](#59-faixa-11--output-contracts-e-redução-de-duplicação)
60. [Faixa 12 — progressive discovery experimental](#60-faixa-12--progressive-discovery-experimental)
61. [Faixa 13 — terminal, testes e change sessions](#61-faixa-13--terminal-testes-e-change-sessions)
62. [Faixa 14 — Apps SDK readiness e audit sessions](#62-faixa-14--apps-sdk-readiness-e-audit-sessions)
63. [Faixa 15 — estabilização, racionalização e remoção de redundâncias](#63-faixa-15--estabilização-racionalização-e-remoção-de-redundâncias)
64. [Estratégia de validação](#64-estratégia-de-validação)
65. [Critérios de commit/push e checkpoints](#65-critérios-de-commitpush-e-checkpoints)
66. [Métricas de sucesso](#66-métricas-de-sucesso)
67. [Riscos de implementação e antiobjetivos](#67-riscos-de-implementação-e-antiobjetivos)
68. [Ordem recomendada de execução](#68-ordem-recomendada-de-execução)
69. [Referências externas oficiais](#69-referências-externas-oficiais)
70. [Conclusão](#70-conclusão)

---

# 1. Propósito e posição deste documento

Este documento substitui a necessidade de continuar tratando o roadmap anterior como fotografia suficiente do sistema. O documento-base permanece valioso como histórico e como registro das transformações já realizadas, mas esta reauditoria parte do princípio de que uma arquitetura de tools muda não apenas quando novas tools são adicionadas, mas também quando **contratos transversais passam a compor de maneiras novas**.

O objetivo desta rodada foi, portanto:

1. reler integralmente o documento canônico anterior;
2. reconstruir o estado atual diretamente da fonte no `HEAD`;
3. distinguir fonte, runtime carregado e estado-alvo;
4. procurar bugs de composição entre auth, registry, contracts, IO, stateful handles, persistence, cancellation, output framing, indexing e observabilidade;
5. reabrir questões que a evidência atual demonstre não estarem efetivamente encerradas;
6. separar bug atual, dívida arquitetural e oportunidade de evolução futura;
7. incorporar mudanças recentes do MCP 2026-07-28 e do roadmap oficial sem converter novidade de protocolo em dependência prematura;
8. produzir um roadmap executável, com ordem causal, critérios de aceite e política de validação eficiente.

**Não houve transformação de código nesta rodada.** Isso é deliberado: os findings de maior severidade atravessam múltiplos owners e seria imprudente começar correções locais antes de fixar o modelo-alvo.

---

# 2. Resumo executivo

A surface atual evoluiu muito. O sistema não está em situação de “tools frágeis e sem arquitetura”. Ao contrário: principal identity, bounded IO, write capabilities, source-generation certificates, typed terminal outputs, Git read service, validator ownership, detached LLM-B ownership, audit correlation e diversos limites explícitos mostram um desenho consideravelmente mais maduro.

A nova auditoria, porém, encontrou uma classe diferente de problemas: **bugs entre camadas que individualmente parecem corretas**.

Os quatro achados mais importantes são:

1. **Rate limiting pré-auth pode ser contornado por bearer sintaticamente válido mas não autenticado.** O anonymous limiter deixa passar qualquer request que contenha um bearer parseável; depois, a quota de tool usa hash do token bruto antes da autorização. Churn de token inválido cria buckets novos e evita o amortecimento pretendido.
2. **Quarantine persistida não é principal-bound.** O runtime já carrega `ownerPrincipalKey`, mas o journal de quarantine não persiste ownership. `repo_quarantine_status` opera sobre o conjunto global e `repo_restore_quarantined_file` aceita qualquer `quarantineId` conhecido.
3. **O pipeline de resultado pode transformar uma mutação aplicada em erro ambíguo.** Size validation acontece depois do handler. Se uma mutação for aplicada e seu resultado ultrapassar o limite, o registry devolve `MCP_TOOL_RESULT_REJECTED`, mas não há garantia de um receipt `mutationApplied=true`; uma retry ingênua pode duplicar efeitos.
4. **Há ceilings locais incompatíveis com ceilings externos.** Algumas tools aceitam budgets de 3–4 MiB, enquanto o registry usa default de 2 MiB e essas tools não declaram `maxResultBytes` suficiente. Em Git, payloads ainda podem ser duplicados entre `structuredContent` e text.

A auditoria reabre, portanto, parte da antiga conclusão de “principal-bound state encerrado” e eleva **wire-result integrity** e **mutation/cancellation semantics** ao mesmo patamar de importância de auth.

Ao mesmo tempo, vários itens antigos devem ser atualizados, não repetidos:

- tracing de entrada já existe de forma privacy-bounded;
- runtime source generation e certificates já existem;
- terminal, working set, validator jobs e detached LLM-B já têm ownership/lifecycle consideravelmente melhor;
- analytics já reconhece runtime source fingerprints internamente;
- MCP 2026-07-28 tornou stateless HTTP, `server/discover`, subscriptions e MRTR parte do contexto moderno;
- Tasks foi movido para extensão oficial no protocolo, enquanto o TypeScript SDK v2 removeu o antigo task side-channel experimental e mantém a vocabulary antiga apenas para interoperabilidade;
- progressive discovery e uma única semântica clara de tool result passaram a ser prioridades oficiais do roadmap MCP de 22/08/2026.

A ordem correta de ataque não é “adicionar mais ferramentas”. É:

**auth/anti-abuse → principal isolation → result integrity → authority/preconditions → cancellation → generation/cursors → observability cohorts → recovery owners → async composition → supply chain → output contracts → progressive discovery → ergonomia/novas capacidades → racionalização final.**

---

# 3. Método de auditoria e critérios de evidência

A auditoria combinou:

- leitura integral do documento anterior;
- enumeração da surface diretamente da composição canônica;
- inspeção de semantic contracts;
- inspeção de auth/resource server e registry runtime;
- inspeção de HTTP adapter/rate limiter;
- inspeção de result framing e result-size validation;
- inspeção de repo read/batch, Git service, index registry e pagination;
- inspeção de repo write/quarantine;
- inspeção de principal propagation;
- inspeção de validator jobs, terminal sessions, working sets e detached LLM-B;
- execução de probes somente read-only ou de componentes puros/in-memory;
- comparação com documentação oficial MCP/TypeScript SDK atual.

Classificação de evidência usada neste documento:

- **CONFIRMADO:** diretamente demonstrado por código atual ou reprodução local focada.
- **FORTEMENTE INDICADO:** composição de contratos torna o comportamento inevitável, embora não tenha sido exercitado end-to-end nesta rodada.
- **DÍVIDA:** comportamento conhecido/assumido conscientemente, mas ainda fora do estado-alvo.
- **OPORTUNIDADE:** upgrade que não corrige bug atual e deve ser evidence-gated.
- **ADIADO:** deliberadamente fora do caminho crítico atual.

Severidade:

- **P0:** risco de quebra de isolamento/autoridade ou mutação ambígua com possibilidade de retry insegura.
- **P1:** risco relevante de disponibilidade, consistência, late effects, false-green ou contrato wire quebrado.
- **P2:** dívida arquitetural com impacto de eficiência, diagnósticos, evolução ou manutenção.
- **P3:** oportunidade de ergonomia/otimização sem defeito imediato.

---

# 4. Baseline reproduzível da geração auditada

## 4.1 Git

- branch: `main`;
- `HEAD`: `a797d37809f3a15846bad9407b8bcd3df41ecb02`;
- `origin/main`: mesmo hash;
- divergência: `0/0`;
- árvore inicialmente limpa antes da criação deste documento.

## 4.2 Runtime/toolchain

- Node.js: `v24.15.0`;
- npm: `12.0.2`;
- `packageManager`: `npm@12.0.2`;
- Git: `2.54.0`;
- TypeScript: `7.0.2`.

## 4.3 Surface fonte

- tools canônicas: **88**;
- `CAPABILITIES_VERSION`: **83**;
- `MCP_TOOL_CONTRACTS_VERSION`: **2.19.0**;
- `MCP_TOOL_EXECUTION_LIMITS_VERSION`: **6**;
- protocol projection: `workspace-mcp/0.3.0`.

## 4.4 Descriptor envelope

O audit de payload em memória mediu:

- tools: 88;
- envelope total: aproximadamente **143.222 bytes**;
- budget configurado: **409.600 bytes**;
- headroom: aproximadamente **266 KiB**;
- p50 por descriptor: ~1.222 bytes;
- p95: ~3.833 bytes;
- maiores descriptors: terminal e write/batch tools.

Portanto **não há pressão imediata do teto físico de descriptor**, mas já há pressão cognitiva/tool-choice: 88 tools estão muito próximas do problema de “~100 tools” explicitamente citado pelo roadmap oficial do MCP como motivação para progressive discovery.

---

# 5. Os três planos que não podem voltar a ser confundidos

## 5.1 Plano A — fonte atual

É o código em `HEAD`. Para esta auditoria: 88 tools, contracts 2.19.0, capabilities 83, execution limits 6.

## 5.2 Plano B — runtime carregado

O conector/processo observado durante a auditoria ainda anunciava uma geração anterior, com **84 tools, contracts 2.10.0 e execution limits v2**.

Isso não significa que a fonte esteja errada nem que o processo esteja “corrompido”. Significa que um runtime MCP é uma **geração carregada**, não um reflexo automático do worktree.

## 5.3 Plano C — estado-alvo

É o desenho que queremos implementar. Não deve ser reportado por health/capabilities como se já existisse.

### Regra

Todo documento, teste e diagnóstico deve declarar a qual plano se refere. “Current” sem sujeito é uma palavra perigosa neste sistema.

---

# 6. Inventário quantitativo da surface atual

## 6.1 Por família

| Família | Quantidade |
|---|---:|
| `repo_*` | 30 |
| `git_*` | 9 |
| `mcp_*` | 33 |
| validation | 1 |
| jobs | 3 |
| LLM-B | 4 |
| terminal | 3 |
| delegation | 1 |
| Copilot sessions | 1 |
| Company Knowledge/other | 3 |
| **Total** | **88** |

## 6.2 Por efeito

- `effect=none`: **55**;
- `bounded-write`: **25**;
- `destructive`: **8**.

## 6.3 Por caller scope

- `read`: **54**;
- `write`: **19**;
- `admin`: **13**;
- `validate`: **2**.

## 6.4 Por cancellation contract

- `cancellable`: **24**;
- `bounded-non-cancellable`: **59**;
- `not-applicable`: **5**.

Entre as mutantes/destrutivas há **20** ainda `bounded-non-cancellable`.

## 6.5 Output contracts

- tools com `outputSchema` específico: **10/88**;
- cobertura: **11,4%**;
- tools `intentional-untyped`: **78/88**.

## 6.6 Result ceilings explícitos

Somente seis tools declaram `maxResultBytes` próprio na definição canônica observada:

- `repo_tree` — 1,5 MiB;
- `repo_inventory` — 1,5 MiB;
- `repo_read_file_chunks` — 1,5 MiB;
- `repo_file_outline` — 1,5 MiB;
- `terminal_exec` — 40 MiB;
- `terminal_session_read` — 12 MiB.

O restante herda o teto default do registry quando não há exceção.

---

# 7. Mapa arquitetural atual

## 7.1 Catalog/registry

A composição canônica concentra:

- descriptors;
- semantic contract profile;
- option contracts;
- execution/cancellation contracts;
- surface policy;
- registry-level auth, rate limiting, handler invocation, result size validation, output validation, audit e metrics.

Esse é o lugar correto para invariantes realmente transversais. A nova auditoria mostra, porém, que alguns invariantes ainda vivem como números locais nas tools e não são validados contra o registry.

## 7.2 Auth/principal

Existe `McpPrincipalIdentity` estável, derivada do binding autenticado, projetada no operation context e usada em várias famílias stateful.

Ponto forte: a key deliberadamente não depende de scopes transitórios, permitindo estabilidade sob refresh/narrowing.

Ponto fraco: rate limiting ainda usa token bruto antes da autorização.

## 7.3 Workspace/infra IO

A arquitetura de IO tem:

- resolução governada de paths;
- capabilities mutáveis;
- locks;
- atomic replace;
- bounded reads;
- process owners;
- rollback sidecars opt-in;
- diff engines;
- safe recursive removal com confirmation;
- tracing/metrics internos.

A regra permanece: **não criar FS/process bypass dentro de tool apenas para resolver ergonomia local**.

## 7.4 Repo read/index

A família oferece árvore, inventory, reads, chunks, bulk inspect, text search, symbol/outline, index search/import graph/change impact etc.

O problema atual já não é falta de capability. É consistência temporal entre páginas, budget composition e clareza de completeness/freshness.

## 7.5 Repo write/quarantine

Há write/patch com hash preconditions, grouped patches, batch file operations, move, quarantine, restore e remove.

A maior lacuna nova está na quarantine: o runtime é principal-aware, mas a persistência não é.

## 7.6 Git

Git reads já passam por serviço governado com argv estruturado e cancellation. Git writes têm guards e preconditions relevantes.

O principal gap de Git encontrado nesta rodada é de **result budget/output duplication**, não de arbitrary argv.

## 7.7 Terminal/jobs/LLM-B

- terminal sessions: principal-bound, bounded buffers, lifecycle explícito;
- validator jobs: principal-bound persisted state, legacy ownerless fail-closed;
- detached LLM-B: ownership persistido, retention e timeout mais maduros;
- Copilot SDK sessions: corretamente classificadas como process-global/admin, sem inventar ownership inexistente.

Essas famílias são referência para corrigir quarantine.

---

# 8. Invariantes arquiteturais que passam a governar o trabalho

## I-01 — Bearer não autenticado nunca é identidade

A mera presença de `Authorization: Bearer ...` não pode retirar um request do anti-abuse anônimo/network-level.

## I-02 — Quota autenticada pertence ao principal, não ao token efêmero

Refresh, rotation e narrowing não devem resetar quota do mesmo principal.

## I-03 — Todo handle/journal MCP recuperável precisa de ownership explícito ou classificação process-global deliberada

Não existe “state global por acidente”.

## I-04 — State ownerless legado é fail-closed para acesso MCP

Migração administrativa interna pode existir; adoção implícita pelo caller, não.

## I-05 — A autoridade estática de uma tool nunca pode ser inferior ao branch mais perigoso que ela permite

Se isso gerar over-privilege, a capability deve ser dividida ou a autorização deve suportar risk resolution depois do parse dos argumentos.

## I-06 — Confirmação de intenção não substitui precondition de estado

`confirmOverwrite=true` diz “eu aceito overwrite”, não “o destino ainda é o arquivo que eu revisei”.

## I-07 — Nenhum budget interno pode prometer um payload que o envelope externo rejeita

O teto wire é o teto final; budgets internos são necessariamente menores ou iguais após overhead conservador.

## I-08 — Mutação aplicada nunca pode virar erro retry-safe por uma etapa pós-commit

Result serialization, result-size rejection, audit failure ou output-schema handling precisam preservar um receipt inequívoco de estado aplicado/applied-but-unconfirmed.

## I-09 — Resultado MCP precisa ser serializável por contrato

Falhar aberto ao não conseguir medir/serializar não é aceitável.

## I-10 — Output schema declarado deve ser autoridade, não decoração

Shadow mode é útil durante migração; estado-alvo de uma tool marcada `specific` é enforcement.

## I-11 — Cancellation não pode esconder trabalho mutante sem um handle observável

Ou a chamada drena até terminal state, ou devolve explicitamente uma operação aceita/continuada com identidade consultável.

## I-12 — Cursor pertence a query + snapshot/generation

Cursor sem fingerprint de consulta e geração é apenas posição, não continuação consistente.

## I-13 — Runtime identity não é worktree identity

A geração carregada deve continuar imutável. Drift com a fonte disponível é uma observação separada.

## I-14 — Novidade MCP é experimental até provar compatibilidade real com o host

Tasks extension, progressive discovery e novos result contracts não devem virar hard dependency por entusiasmo protocolar.

## I-15 — Owners novos devem reduzir, não aumentar, surface e duplicação

Sempre avaliar se uma evolução elimina tools/paths antigos.

---

# 9. Findings priorizados

| ID | Severidade | Estado | Síntese |
|---|---|---|---|
| F-01 | P0/P1 | CONFIRMADO | bearer inválido escapa do anonymous limiter |
| F-02 | P1 | CONFIRMADO | quota por tool usa token bruto pré-auth, não principal |
| F-03 | P0 | CONFIRMADO | quarantine persistida é global entre principals |
| F-04 | P1 | CONFIRMADO | quarantine sem TTL/retention owner |
| F-05 | P1 | CONFIRMADO | move overwrite destrutivo sob scope `write` |
| F-06 | P1 | CONFIRMADO | overwrite move sem expected destination precondition |
| F-07 | P1 | CONFIRMADO | inner budgets > outer result ceiling |
| F-08 | P0/P1 | FORTEMENTE INDICADO | post-handler result rejection pode ocultar mutação aplicada |
| F-09 | P1 | CONFIRMADO | result size/serializability falha aberta em stringify failure |
| F-10 | P1 | CONFIRMADO | output schema violation é warning |
| F-11 | P2 | CONFIRMADO | apenas 11,4% output schemas específicos |
| F-12 | P1/P2 | CONFIRMADO | 174 códigos de erro literais sem catálogo comum completo |
| F-13 | P1 | CONFIRMADO | 20 mutantes bounded-non-cancellable |
| F-14 | P1/P2 | CONFIRMADO | cursores não generation-bound |
| F-15 | P1/P2 | CONFIRMADO | index não possui generation token |
| F-16 | P1 operacional | CONFIRMADO | runtime carregado pode ficar atrás da fonte sem drift state explícito |
| F-17 | P2 | CONFIRMADO | `generation=current` analytics = epoch, não cohort semântico |
| F-18 | P2 | PARCIAL | trace ingest existe; propagation composta falta |
| F-19 | P2 | CONFIRMADO | Apps SDK readiness parcialmente lexical |
| F-20 | P1/P2 | CONFIRMADO | Model Gateway parity detectável sem reconcile owner |
| F-21 | P2 | DÍVIDA | validator/terminal/LLM-B têm protocolos async próprios |
| F-22 | P2/P3 | OPORTUNIDADE | 88 tools justificam progressive discovery experiment |
| F-23 | P2 | CONFIRMADO | duplicated result forms ainda custam bytes/contexto |
| F-24 | P2 | DÍVIDA | supply-chain tools ainda estreitas |
| F-25 | P2 | DÍVIDA | risco dependente de args não cabe no contrato estático atual |
| F-26 | P2/P3 | DÍVIDA | change sessions ausentes |
| F-27 | P3 | DÍVIDA | terminal ainda exige waits/reads evitáveis |
| F-28 | P2/P3 | DÍVIDA | audit sessions incrementais ausentes |
| F-29 | — | ADIADO | semantic/LSP intelligence fora do caminho crítico |

---

# 10. F-01 — bypass de rate limiting por bearer não autenticado

**Severidade:** P0/P1 disponibilidade/anti-abuse.  
**Evidência:** CONFIRMADO por código e probe in-memory.

`createMcpAnonymousRateLimiter()` retorna `allowed=true` assim que `parseBearerToken(authorization)` encontra um bearer sintaticamente válido. Isso acontece antes de autenticar/verificar o token.

Foi reproduzido com policy de 1 request/minuto:

- primeiro request anônimo: permitido;
- segundo request anônimo: bloqueado;
- request com bearer inválido sintaticamente válido: permitido;
- outro bearer inválido diferente: permitido.

Isso não é bypass de autorização — a auth ainda pode rejeitar depois. O problema é que o request evita justamente a camada que deveria proteger o sistema **antes** de gastar trabalho de auth/registry.

### Consequências

- churn de bearer inválido contorna limite anônimo;
- attackers podem deslocar custo para auth/JWKS/registry;
- a presença de um header não confiável altera classe de tráfego antes da confiança ser estabelecida;
- combinado com F-02, token churn também fragmenta a quota por tool.

### Estado-alvo

Separar:

1. **network/pre-auth limiter** — não confia em bearer; usa identidade de conexão/IP/proxy governado;
2. **post-auth principal quota** — aplicada somente após autorização positiva, por `principal.key`.

Não reutilizar o bearer bruto como identidade em nenhuma dessas camadas.

---

# 11. F-02 — quota de tool vinculada ao token bruto, não ao principal

**Severidade:** P1.  
**Evidência:** CONFIRMADO.

`consumeToolInvocationBudget()` chama `buildToolInvocationBudgetSubject(options)`, que usa SHA-256 do bearer token. A chamada ocorre antes do trecho de autorização que injeta `McpPrincipalIdentity` no operation context.

Isso conflita com uma decisão arquitetural já correta: `McpPrincipalIdentity.key` foi desenhada para permanecer estável sob refresh/narrowing de token.

### Problemas

- refresh legítimo cria quota nova;
- rotação cria quota nova;
- token churn inválido cria quota nova;
- `MAX_TOOL_INVOCATION_BUDGETS` pode sofrer churn e expulsar buckets úteis;
- métricas de rate limit ficam associadas a credenciais efêmeras, não a uma authority identity.

### Estado-alvo

- limiter pré-auth separado;
- autorização;
- principal-bound quota;
- erro de quota após auth não deve revelar identidade sensível;
- métricas agregadas sem persistir token/hash de token desnecessariamente.

---

# 12. F-03 — quarantine persistida não é principal-bound

**Severidade:** P0 isolamento.  
**Evidência:** CONFIRMADO.

`RepoWriteRuntime` exige `ownerPrincipalKey`, mas `quarantineMetadataSchema` não possui ownership. `listQuarantineMetadata()` enumera todos os journals válidos do diretório. `readQuarantineMetadata()` resolve por ID sem owner check.

### Exposição

`repo_quarantine_status` tem `callerScope=read`. Um principal de leitura pode obter metadata de quarantine produzida por outro principal, incluindo:

- `quarantineId`;
- `originalPath`;
- `quarantinePath`;
- timestamps;
- status;
- hashes/bytes em inspeção;
- restorable state.

`repo_restore_quarantined_file` é `admin`, mas pode restaurar um ID originado por outro principal porque o journal não conhece owner.

### Por que isto reabre uma faixa antiga

Validator jobs, working sets, terminal sessions e detached LLM-B foram corretamente migrados para principal-bound state. Quarantine ficou fora dessa varredura porque ownership existe no runtime, criando uma falsa sensação de fechamento.

### Estado-alvo

`QuarantineMetadata` nova versão:

- schema/version explícitos;
- `ownerPrincipalKey` privado;
- source/runtime provenance opcional quando útil para recovery;
- projections públicas sem expor owner key;
- list/read/restore filtrados pelo owner;
- foreign ID => mesmo `NOT_FOUND` de item inexistente;
- metadata ownerless legada => fail-closed para MCP;
- maintenance administrativa interna pode reconciliar sem “adotar” state para um caller.

---

# 13. F-04 — quarantine não possui lifecycle/retention governado

**Severidade:** P1.  
**Evidência:** CONFIRMADO.

Terminal, working set, validator artifacts e detached LLM-B já possuem políticas de lifecycle mais claras. Quarantine, por definição, precisa preservar recuperação, mas hoje não há política explícita comparável de:

- TTL;
- retain newest;
- limite de bytes/itens;
- pruning de restored records;
- pruning de orphan artifacts;
- tratamento de journal inconsistente antigo.

### Estado-alvo recomendado

Não usar TTL curto para itens ainda `quarantined`. Segurança de recuperação é prioridade.

Política inicial sugerida para experimentar e medir:

- `quarantined`: retenção longa, cap global + cap por principal, nunca apagar automaticamente apenas por idade sem política explícita;
- `restored`: elegível a pruning depois de janela definida;
- journal/data orphan: reconcile antes de delete;
- cleanup sempre bounded;
- data first/metadata last ou ordem equivalente que preserve o ponteiro de recovery até o último momento;
- status reporta retention policy e pressão de capacity.

---

# 14. F-05 — `repo_move_file` contém branch destrutivo sob autoridade `write`

**Severidade:** P1 least privilege.  
**Evidência:** CONFIRMADO.

O semantic contract declara:

- `effect=bounded-write`;
- `callerScope=write`.

Mas o schema permite:

- `overwrite=true`;
- `confirmOverwrite=true`;
- substituição de destino existente.

O próprio descriptor reconhece que destination replacement é destrutivo.

### Comparação relevante

`repo_apply_file_batch`, que também suporta move com overwrite, já é classificada de forma mais conservadora.

### Recomendação preferida

Evitar criar uma nova tool só para overwrite.

Opção arquitetural mais simples e coerente:

- `repo_move_file` fica **estritamente non-overwrite** e continua `write`;
- overwrite permanece disponível em owner administrativo já existente (`repo_apply_file_batch`) ou passa por um mecanismo futuro de authority resolution por args;
- se o batch for usado para single move, ergonomia pode ser melhorada no descriptor/hints, não por duplicação de surface.

Alternativa: elevar `repo_move_file` inteira para `admin`; segura, porém reduz excessivamente a autonomia para rename comum.

---

# 15. F-06 — overwrite por move não possui precondition de destino

**Severidade:** P1 consistency/TOCTOU.  
**Evidência:** CONFIRMADO.

`confirmOverwrite=true` confirma intenção, mas não vincula a operação ao estado revisado.

Faltam preconditions como:

- `expectedDestinationHash`;
- `expectedDestinationAbsent`;
- eventualmente `expectedSourceHash` quando a operação depende de fonte revisada.

### Estado-alvo

Qualquer replacement destrutivo de destino deve poder dizer:

> “substitua somente se o destino ainda for exatamente o que eu revisei”

ou

> “mova somente se o destino continuar ausente”.

Confirmação e precondition são dimensões independentes.

---

# 16. F-07 — budgets internos podem exceder o teto wire externo

**Severidade:** P1.  
**Evidência:** CONFIRMADO.

O registry possui ceiling externo default. Algumas tools possuem budgets internos maiores sem `maxResultBytes` compatível.

Casos observados:

- `repo_read_file` batch: até 3 MiB;
- `repo_search_text` batch: até 3 MiB;
- `repo_bulk_inspect`: até 3 MiB;
- `repo_file_outline`: aceita budgets maiores em certos modos enquanto `maxResultBytes` da tool é 1,5 MiB;
- `git_inspect show(path)`: `maxBytes` até 4 MiB, sem `maxResultBytes` próprio;
- Git read service usa buffer default de 4 MiB.

### O problema conceitual

Um **content budget** não é o mesmo que o **complete tool-result budget**. Há overhead de:

- structured envelope;
- arrays/metadata;
- text projection;
- duplicação eventual;
- SDK framing.

Já existe uma abstração correta: `withBoundedResultPage()` diferencia `contentBudgetBytes` de `budgetBytes` do resultado completo.

### Estado-alvo

- um SSOT por result ceiling;
- derivação automática do content ceiling a partir do outer ceiling;
- gate no catalog que detecta input `maxBytes/resultBudgetBytes` incompatível com `maxResultBytes`;
- evitar números duplicados manualmente em tools.

---

# 17. F-08 — rejeição de resultado pode ocorrer depois de uma mutação aplicada

**Severidade:** P0/P1 protocol integrity.  
**Evidência:** FORTEMENTE INDICADO pelo fluxo do registry.

Sequência atual simplificada:

1. autoriza;
2. executa handler;
3. handler pode aplicar mutação;
4. registry mede resultado;
5. se oversized, retorna `MCP_TOOL_RESULT_REJECTED`.

No branch de result-size rejection não há, por padrão, reconstrução da informação `mutationApplied` que existe no caminho de exceção com mutation state.

### Falha semântica

O caller pode observar:

> “MCP tool result rejected by registry policy”

sem saber se:

- a operação nunca ocorreu;
- ocorreu parcialmente;
- ocorreu integralmente e apenas o receipt foi rejeitado.

Uma retry pode repetir efeito não-idempotente.

### Estado-alvo

Para mutações, o resultado de commit precisa ter um **bounded mutation receipt** cujo tamanho seja garantido por construção.

O detalhe pesado deve ser secundário:

- preview opcional;
- artifact/handle;
- paged diagnostic;
- omitted detail com `detailAvailable=true`.

Se uma etapa pós-commit falhar, o registry deve devolver semântica inequívoca:

- `mutationApplied=true` ou `mutationApplied='unknown'`;
- `retryability='inspect-before-retry'`;
- `recoveryRequired` quando aplicável;
- target correlation bounded.

Resultado rejection nunca pode ser classificado implicitamente como retry-safe após mutação.

---

# 18. F-09 — serializabilidade de resultado falha aberta

**Severidade:** P1.  
**Evidência:** CONFIRMADO.

Quando `stableJsonStringify(result)` falha no size validator, o retorno é essencialmente:

- `strategy='unknown'`;
- `bytes=null`;
- `error=null`.

Ou seja: a proteção de size/serialization deixa passar justamente o objeto que não conseguiu provar serializável.

### Estado-alvo

- result framing só aceita estruturas serializáveis;
- stringify/serialization failure => fail-closed;
- para mutações, aplicar a semântica de F-08;
- teste explícito com cycle, BigInt e valores fora do subset wire permitido;
- idealmente o helper de framing impede construir esses resultados antes do registry.

---

# 19. F-10 — output schema é warning, não enforcement

**Severidade:** P1 para tools marcadas `specific`.  
**Evidência:** CONFIRMADO.

O registry valida `structuredContent`, mas violations geram apenas audit event `tool_call_output_validation_warning`. O resultado continua para o caller.

### Por que isso importa

Um `outputSchema` exposto no descriptor é um contrato com o client/host. Se o server sabe que está violando o próprio schema, responder normalmente transforma contrato em documentação aspiracional.

### Estado-alvo

Dois modos explícitos:

- **shadow**: usado durante migração, não afirmar contrato estável;
- **enforce**: obrigatório para tool `output='specific'` estável.

Para mutações, enforcement pós-commit precisa preservar receipt conforme F-08.

---

# 20. F-11 — somente 11,4% das tools têm output schema específico

**Severidade:** P2.  
**Evidência:** CONFIRMADO.

As dez tools atuais com schema específico incluem repo status, quatro Git reads, três terminal e Company Knowledge search/fetch.

Não é desejável converter 78 tools de uma vez. Isso aumentaria descriptor bytes e risco de regressão.

### Estratégia correta

Escolher 5–8 high-value tools por onda, priorizando:

1. mutation receipts;
2. state-handle status/read;
3. health/readiness;
4. analytics summaries;
5. bounded navigation.

Promover apenas quando:

- schema acrescenta sinal real ao host/model;
- descriptor cost é aceitável;
- runtime enforcement passa;
- não exige union gigantesca que piora tool selection.

---

# 21. F-12 — taxonomia de erro ainda é fragmentada

**Severidade:** P1/P2.  
**Evidência:** CONFIRMADO.

Varredura focada encontrou:

- **174 códigos literais únicos**;
- **221 ocorrências**;
- **35 arquivos** centrais contendo codes.

`registry/result-outcome.js` deliberadamente classifica somente um subconjunto conhecido e envia os demais para `domain-or-unknown`. Essa escolha fail-closed é boa; o problema é o tamanho da dívida não catalogada.

### Estado-alvo

Um catálogo governado por code contendo no mínimo:

- code;
- owner/domain;
- class: shape/config/precondition/conflict/dependency/auth/authorization/cancelled/timeout/domain/integrity/recovery/internal;
- retryability;
- recoveryRequired;
- whether `isError=true` é obrigatório;
- whether negative domain result pode ser normal result;
- deprecation/version metadata.

### Gate

Novo code literal não catalogado deve falhar em teste/validation focada, salvo allowlist temporária explícita.

---

# 22. F-13 — vinte tools mutantes ainda admitem late completion invisível

**Severidade:** P1.  
**Evidência:** CONFIRMADO pelo semantic profile.

Foram encontradas 20 tools mutantes/destrutivas `bounded-non-cancellable`, incluindo famílias de:

- repo writes/moves/quarantine/remove;
- maintenance;
- Cloudflare;
- job/LLM-B controls;
- terminal control;
- connector smoke/diagnostics mutantes.

O registry pode responder cancellation antes do handler terminar e indicar `workMayContinue=true`.

### Regra-alvo

Para **read-only**, late completion bounded pode ser tolerável se nenhum recurso perigoso fica vivo.

Para **mutação**, deve haver somente duas classes:

1. **cancellable + drained** — o caller só recebe terminal response após owned work terminar/abortar;
2. **accepted async operation** — caller recebe handle e sabe que o efeito continua.

“Cancelou a call, mas talvez o arquivo seja alterado depois” não é um contrato final aceitável.

---

# 23. F-14 — cursores não são vinculados a uma geração de dados

**Severidade:** P1/P2.  
**Evidência:** CONFIRMADO.

Há path-keyset cursors, offset cursors e outros formatos, mas eles não carregam de forma geral:

- fingerprint da query;
- generation do source;
- source identity;
- contract version.

Se a árvore ou índice mudar entre página 1 e página 2, o caller pode misturar snapshots.

### Estado-alvo

Opaque cursor envelope assinado/validado localmente, por exemplo conceitual:

```text
cursorVersion
owner
queryFingerprint
sourceKind
sourceGeneration
afterKey/offset
issuedAtMs
```

Não precisa criptografar conteúdo não secreto; precisa impedir aceitar cursor de outra consulta/geração como se fosse válido.

---

# 24. F-15 — o índice conhece freshness, mas não possui generation token

**Severidade:** P1/P2.  
**Evidência:** CONFIRMADO.

O status atual projeta:

- fresh/stale/failed files;
- bytes/symbols/imports/chunks;
- `latestIndexedAtMs`;
- freshness textual.

Mas não há generation id/fingerprint imutável incrementado a cada commit lógico do índice.

### Estado-alvo

Adicionar uma identidade barata de snapshot/index generation, por exemplo:

- monotonic generation id persistido;
- schema generation separada;
- build/update transaction id;
- source barrier/fingerprint quando semanticamente disponível.

Cursors e audit sessions podem então se vincular a essa geração.

---

# 25. F-16 — runtime carregado e fonte publicada podem divergir sem um estado explícito de drift

**Severidade:** P1 operacional.  
**Evidência:** CONFIRMADO durante esta auditoria.

Fonte: 88 tools / contracts 2.19.0 / execution limits 6.  
Runtime conectado: geração anterior de 84 tools / contracts 2.10.0 / execution limits 2.

A runtime source generation atual está correta ao não inferir sua boot identity do worktree mutável.

### O que falta

Uma observação separada, não autoritativa sobre boot identity:

- `loadedGeneration`;
- `availableSourceHead`;
- `sourceDriftDetected`;
- `promotionPending`/`reloadRecommended` quando comprovável;
- caveat quando worktree está dirty.

### Antiobjetivo

Nunca alterar `runtimeSourceGeneration` no meio do processo para “acompanhar” o Git atual. Isso destruiria o significado da geração.

---

# 26. F-17 — analytics usa epoch para `current`, mas cohort semântico pede fingerprint/certificate

**Severidade:** P2.  
**Evidência:** CONFIRMADO.

Internamente o analytics já consegue formar cohorts por `runtimeSourceFingerprint`, com fallback para epoch. Porém a tool `mcp_round_trip_analytics generation=current` filtra pelo `runtimeEpochId` atual.

Isso responde “este processo”, não necessariamente “esta surface/capability generation”.

### Estado-alvo

Permitir escopos distintos e nomeados:

- `current-epoch`;
- `current-source-generation`;
- `current-surface-certificate`;
- `all`.

Não chamar todos de `current`.

---

# 27. F-18 — tracing de entrada existe; propagação composta ainda não

**Severidade:** P2.  
**Estado:** PARCIAL.

A auditoria anterior precisava ser corrigida: já existe leitura privacy-bounded de `_meta.traceparent` W3C v00. O raw trace não é persistido; é convertido em `traceKey` pseudônimo. Audit rows também carregam runtime epoch/source fingerprint e target correlation.

Isso é bom e deve ser preservado.

### Falta

- lineage explícita em composed internal operations;
- `lineageAvailability`;
- child-call relationship quando semanticamente legítima;
- não fabricar upstream lineage quando não existe.

---

# 28. F-19 — Apps SDK readiness ainda depende parcialmente de prova lexical

**Severidade:** P2.  
**Evidência:** CONFIRMADO.

`mcp_apps_sdk_readiness` já usa runtime objects para parte da prova, mas ainda percorre arquivos e procura markers textuais como strings de registrar resource/CSP/meta.

### Problema

- renames/refactors podem gerar false negative;
- comments/dead code podem gerar false positive;
- readiness deveria preferir o registry/resource catalog efetivamente composto.

### Estado-alvo

1. runtime catalog/resource introspection = autoridade;
2. source scan = audit suplementar opcional;
3. diferença entre “declared”, “registered” e “reachable on current surface”.

---

# 29. F-20 — LLM-B/Model Gateway possui diagnóstico de parity, mas não owner de reconcile

**Severidade:** P1/P2.  
**Evidência:** CONFIRMADO por readiness read-only.

Uma leitura detectou mudança de readiness fingerprint durante o build e pediu retry; a segunda convergiu. O estado convergido continha 14 checks, com um problema de SQLite/catalog parity por key mismatch.

O fail-closed de snapshot mudou durante build é defensável. O gap é operacional: há capacidade de diagnosticar parity inconsistente, mas não um owner MCP claramente bounded para planejar/reconciliar esse estado.

### Estado-alvo

Owner único de repair/reconcile:

- `dryRun=true` default;
- lista exata de mutations;
- bounded source of truth;
- nenhum arbitrary SQL/command;
- backup/journal quando necessário;
- apply explicit confirmation;
- pós-check parity;
- audit;
- owner principal quando state do caller estiver envolvido.

Evitar criar várias tools de micro-repair; preferir um owner coerente.

---

# 30. F-21 — protocolos assíncronos próprios estão fragmentados

**Severidade:** P2.  
**Estado:** DÍVIDA.

Atualmente há pelo menos três famílias de long-running state:

- validator jobs;
- terminal sessions;
- detached LLM-B runs.

Cada uma tem identidade, status, leitura, cancellation e retention próprios.

Isso não é necessariamente errado: seus domínios são diferentes. Mas há duplicação conceitual em:

- owner principal;
- timestamps/status;
- terminal states;
- expiry;
- cancellation receipt;
- output/artifact handles.

### MCP 2026-07-28

O protocolo moveu Tasks para uma extensão oficial e introduziu/fortaleceu MRTR/subscriptions. O TypeScript SDK v2, entretanto, removeu o antigo side-channel experimental de Tasks e mantém a vocabulary 2025 como deprecated interop surface; adoção moderna precisa ser explícita.

### Decisão

Não migrar tudo para Tasks.

Fazer um **experimento isolado com validator jobs** somente após verificar suporte real do host. Manter os owners locais funcionando na ausência da extensão.

---

# 31. F-22 — 88 tools já justificam experimento de progressive discovery

**Severidade:** P2/P3.  
**Estado:** OPORTUNIDADE.

Não há problema físico de envelope: ~143 KiB está longe de 400 KiB. O problema é seleção/contexto.

O roadmap MCP de 22/08/2026 reconhece explicitamente que surfaces em torno de cem tools custam contexto e degradam tool selection, e iniciou trabalho de progressive discovery.

### Estratégia

Não reduzir surface arbitrariamente agora.

Primeiro medir:

- tool-choice ambiguity;
- usage frequency;
- co-occurrence por workflow;
- entry tools naturais;
- descriptor bytes por família;
- host support para discovery progressivo quando existir caminho estável.

Um experimento pode começar com catalog families, sem remover a surface tradicional.

---

# 32. F-23 — duplicação `structuredContent` + text permanece dívida protocolar

**Severidade:** P2.  
**Evidência:** CONFIRMADO.

`okResult` gera text via stringify quando não recebe texto específico. Algumas tools ainda repetem conteúdo pesado em duas formas.

Caso claro: `git_diff` coloca diff em `structuredContent.diff` e também em TextContent.

O roadmap MCP atual cita exatamente esse problema: developers não sabem qual representação o client mostrará ao modelo, e o protocolo busca um contrato único mais claro.

### Estado-alvo local enquanto o protocolo evolui

- structured payload como autoridade quando a tool é estruturada;
- text curto, humano, apontando para campos;
- não duplicar blobs grandes;
- metrics de duplicate bytes;
- preservar compatibilidade para clients que ainda dependam de text somente onde evidência exigir.

---

# 33. F-24 — supply-chain maintenance ainda é estreita

**Severidade:** P2.  
**Estado:** DÍVIDA.

Pontos fortes atuais:

- package manager pinned;
- lock resolution com scripts desabilitados;
- final install explícito;
- install-script trust policy;
- stale trusted approvals pruning;
- native smoke;
- rollback de manifests/tree.

Gaps:

- upgrade é essencialmente root-wide/latest;
- sem package allowlist por chamada governada;
- sem patch/minor/within-range policy;
- sem `npm audit` estruturado;
- sem `npm audit signatures`;
- sem SBOM;
- sem `npm explain` governado;
- sem `npm find-dupes`;
- sem ligação dependency change → impacted source/tests.

### Regra

Adicionar inteligência, não arbitrary npm argv.

---

# 34. F-25 — contracts são estáticos onde alguns riscos são dependentes dos argumentos

**Severidade:** P2.  
**Estado:** DÍVIDA arquitetural.

O semantic contract atual é por tool. Isso funciona muito bem quando todos os branches têm mesma autoridade.

Falha conceitualmente quando:

- `dryRun` vs apply;
- non-overwrite vs overwrite;
- read view vs repair view;
- local-only vs external-side-effect branch.

### Opções

1. classificar pela autoridade máxima da tool;
2. separar tools por risco;
3. adicionar `resolveEffectiveContract(parsedArgs)` no registry.

### Recomendação

Não adotar dynamic contracts de imediato. Primeiro remover os poucos mixed-risk branches óbvios por simplificação de surface. Introduzir resolver dinâmico somente se houver vários casos legítimos em que separar tools ou elevar autoridade seja pior.

---

# 35. F-26 — change sessions continuam ausentes

**Severidade:** P2/P3.  
**Estado:** DÍVIDA antiga mantida.

Ainda falta um owner de mudança multi-etapa isolada que possa:

- criar managed worktree/root;
- fixar base HEAD;
- aplicar múltiplas operações existentes;
- executar validators no mesmo contexto;
- calcular promotion diff;
- revalidar preconditions;
- promover de forma journaled;
- fechar/descartar/recover.

Isso não deve ser confundido com “filesystem transaction ACID”. É workflow isolation + verification + explicit promotion.

---

# 36. F-27 — ergonomia de terminal ainda deixa round trips evitáveis

**Severidade:** P3.  
**Estado:** DÍVIDA.

As bases estão fortes, mas permanecem oportunidades:

- `pattern-or-exit` wait;
- exit-code wait;
- head/head-tail projections;
- sanitized purpose/tag;
- filtered session list;
- scoped cleanup.

Esses upgrades devem vir depois das faixas P0/P1.

---

# 37. F-28 — audit sessions incrementais ainda não existem

**Severidade:** P2/P3.  
**Estado:** DÍVIDA.

Para auditorias grandes, falta um stateful audit owner que fixe:

- principal;
- source/index generation;
- inventory accounting;
- findings provenance;
- TTL/storage budget;
- refresh incremental por changed paths.

Isso pode reduzir round trips e repetição de scans sem criar arbitrary analyzer execution.

---

# 38. F-29 — semantic/LSP intelligence permanece deliberadamente adiada

A antiga faixa de TS/semantic project continua válida como oportunidade futura, mas **não pertence ao caminho crítico atual**.

Não implementar agora:

- full TS project service owner;
- references/implementations semânticas;
- type definition intelligence;
- reclassificação de textual usages como semantic owner.

Antes disso há bugs reais de auth, isolation, result integrity e cancellation.

---

# 39. Questões antigas encerradas ou reclassificadas

## 39.1 Principal identity — mantida como arquitetura correta

A identidade central existe e é boa. O finding novo não invalida o modelo; mostra apenas que quarantine/rate limit ainda não o usam corretamente.

## 39.2 Terminal ownership/lifecycle — substancialmente concluído

Principal-bound sessions, retention de closed sessions e process cleanup são referência, não faixa aberta de segurança.

## 39.3 Working set ownership/TTL — substancialmente concluído

Per-principal quota, global hard cap sem foreign eviction e TTL estão adequadamente modelados.

## 39.4 Validator jobs ownership — substancialmente concluído

Persisted owner, public projection sem owner key e ownerless legacy fail-closed estão corretos.

## 39.5 Detached LLM-B ownership/lifecycle — substancialmente concluído

A dívida atual mudou para parity/recovery e composição async, não ownership básico.

## 39.6 Trace ingest — reclassificado de aberto para parcial

Incoming W3C trace correlation existe. Só propagation/lineage continuam abertas.

## 39.7 Runtime source generation — concluído como identidade de boot

O que falta é drift observation separada.

## 39.8 Round-trip generation filtering — parcial

Epoch filtering já existe; cohort semântico/certificate filtering continua aberto.

---

# 40. Estado-alvo arquitetural

O estado-alvo não é “mais tools”. É uma surface em que cada tool tem seis propriedades verdadeiras e composáveis:

1. **authority** — quem pode chamar e qual branch de risco;
2. **state identity** — qual principal/process/global owner possui qualquer handle persistente;
3. **execution lifecycle** — cancellation, timeout, async continuation e cleanup;
4. **data consistency** — preconditions, generation, cursor/snapshot, freshness;
5. **wire contract** — serialização, schema, result ceiling, duplication policy;
6. **observability/provenance** — generation, call/trace correlation, mutation receipt, recovery path.

Uma tool somente é “madura” quando essas propriedades são coerentes entre registry, handler e owners inferiores.

---

# 41. Modelo-alvo de autorização e identidade

Fluxo desejado:

```text
HTTP request
  -> network/pre-auth limiter (não confia em bearer)
  -> parse protocol request
  -> tool lookup + input parse bounded
  -> authentication/authorization
  -> McpPrincipalIdentity
  -> principal-bound quota
  -> effective risk/authority check
  -> operation context com principal
  -> handler
```

### Regras

- bearer bruto não vira subject estável;
- principal key nunca é exposta em tool result;
- foreign state indistinguível de not-found;
- process-global admin surfaces são declaradas explicitamente;
- dynamic authority só se for realmente necessária.

---

# 42. Modelo-alvo de resultados, budgets e receipts de mutação

## 42.1 Resultado de leitura

Deve carregar:

- bounded content;
- page metadata;
- completeness/truncation;
- next cursor vinculado à geração;
- `budgetBytes` do resultado completo.

## 42.2 Resultado de mutação

Deve ter uma camada mínima fixa e pequena:

```text
success
mutationState
operation/targets bounded
precondition outcome
content hash(es) quando aplicável
recoveryRequired
retryability
audit/call correlation bounded
detailAvailable/detailHandle opcional
```

O receipt precisa caber mesmo quando todo detalhe pesado for omitido.

## 42.3 Pipeline

Idealmente:

1. input validated;
2. outer result ceiling conhecido;
3. mutation plan sabe qual receipt mínimo produzirá;
4. apply;
5. bounded receipt;
6. optional details compacted/paged;
7. schema enforce;
8. serialização provada;
9. transport.

Se 7–9 falharem após 4, a resposta deve preservar applied-state.

---

# 43. Modelo-alvo de cancellation e long-running work

Classes permitidas:

### A. Call-scoped cancellable

- AbortSignal chega ao owner real;
- subprocess/process group termina;
- locks/drains fecham;
- handler settle;
- só então registry responde cancellation.

### B. Explicit async accepted work

- operação recebe handle;
- ownership/TTL definidos;
- status/read/cancel existem;
- cancellation da call não significa cancellation da operação;
- receipt diz `accepted=true`.

### Proibido como estado final

- mutação sem handle que pode continuar silenciosamente depois de a call retornar cancelled.

---

# 44. Modelo-alvo de paginação, índice e freshness

Cada owner paginado precisa declarar:

- cursor kind/version;
- query fingerprint;
- source generation;
- ordering invariant;
- what happens on stale generation;
- whether caller may restart automatically;
- completeness limitations.

Para filesystem/git sem snapshot materializado, pode ser necessário declarar `consistency='best-effort-live-view'` em vez de fingir snapshot. Para index, generation token deve ser forte.

---

# 45. Modelo-alvo de observabilidade e geração

Separar quatro identidades:

1. **runtime epoch** — processo;
2. **runtime source generation** — fonte promovida no boot;
3. **tool surface certificate/fingerprint** — descriptors efetivamente registrados;
4. **available repository source** — Git/worktree observado agora.

Analytics deve permitir perguntar explicitamente qual dimensão está sendo usada.

Trace lineage deve continuar privacy-bounded.

---

# 46. Modelo-alvo de tool surface e discovery

Princípios:

- manter owner coeso por função;
- preferir uma tool com modes coerentes quando riscos são equivalentes;
- não esconder admin branch em write tool;
- não criar aliases permanentes;
- progressive discovery só após suporte/benefício medidos;
- descriptors compactos;
- output schemas seletivos, não gigantescos;
- novas capabilities devem poder aposentar antigas.

---

# 47. Roadmap completo

A ordem abaixo é causal. Faixas posteriores não devem ser antecipadas se uma anterior altera invariantes de que dependem.

---

# 48. Faixa 0 — congelar baseline e gates

**Objetivo:** transformar esta auditoria em baseline reproduzível e impedir regressão silenciosa durante as correções.

- [ ] Persistir snapshot da surface fonte de 88 tools, `CAPABILITIES_VERSION=83`, contracts `2.19.0`, execution limits `6`.
- [ ] Persistir descriptor fingerprint e bytes do envelope.
- [ ] Registrar Node/npm/Git/TS baseline.
- [ ] Criar relatório/gate que compare inner result budgets vs `maxResultBytes`/registry default.
- [ ] Criar inventário automático de machine error codes.
- [ ] Criar inventário automático de mutating `bounded-non-cancellable` tools.
- [ ] Criar inventário automático de principal-bound state owners.
- [ ] Manter essas checagens baratas e focadas; não transformar Faixa 0 em validator monolith.

**Aceite:** qualquer mudança futura de surface/contracts/budgets aparece explicitamente no diff de governança.

---

# 49. Faixa 1 — corrigir rate limiting e identidade de quota

## 1A — pre-auth limiter

- [ ] Remover bypass baseado apenas na presença de bearer parseável.
- [ ] Definir network identity owner compatível com proxy policy existente.
- [ ] Garantir bucket bounded e sweep correto sob churn.
- [ ] Não persistir tokens.

## 1B — principal-bound tool quota

- [ ] Mover quota semântica para depois de autorização positiva.
- [ ] Usar `McpPrincipalIdentity.key` como subject.
- [ ] Definir comportamento para public diagnostics/no-auth dev principal.
- [ ] Evitar dupla cobrança incoerente entre limiter HTTP e tool quota.

## 1C — regressões

- [ ] invalid bearer churn não escapa do pre-auth limiter;
- [ ] token refresh do mesmo principal preserva quota;
- [ ] principals distintos mantêm quotas distintas;
- [ ] unauthorized request não ganha bucket privilegiado;
- [ ] max-bucket churn não expulsa unfairly authenticated principal state.

**Aceite:** bearer não verificado deixa de alterar trust class.

---

# 50. Faixa 2 — fechar principal-bound quarantine e retention

## 2A — metadata schema

- [ ] versionar quarantine metadata;
- [ ] persistir `ownerPrincipalKey` privado;
- [ ] public projection sem owner key;
- [ ] validar owner no read/list/inspect/restore.

## 2B — legado

- [ ] ownerless metadata fail-closed para MCP;
- [ ] não adotar state legado para caller automaticamente;
- [ ] definir maintenance/reconcile administrativo interno se necessário.

## 2C — isolation tests

- [ ] principal B não lista quarantine de A;
- [ ] B não inspeciona ID de A;
- [ ] B não restaura ID de A;
- [ ] foreign ID e nonexistent ID têm mesma superfície;
- [ ] owner A continua capaz de recuperar.

## 2D — retention

- [ ] definir cap por principal;
- [ ] definir cap global;
- [ ] política distinta para `quarantined` e `restored`;
- [ ] reconcile de orphans;
- [ ] cleanup bounded;
- [ ] status com pressure/retention metadata.

**Aceite:** nenhuma família stateful MCP recuperável conhecida permanece global por acidente.

---

# 51. Faixa 3 — fechar wire-result integrity e budgets

## 3A — serializabilidade

- [ ] stringify/serialization failure vira fail-closed;
- [ ] testes cycle/BigInt/non-wire values;
- [ ] revisar helpers para impedir valores inválidos cedo.

## 3B — budget SSOT

- [ ] definir outer result ceiling como autoridade;
- [ ] derivar content budgets com overhead conservador;
- [ ] migrar batch read/search/bulk para common bounded result contract;
- [ ] alinhar `git_inspect maxBytes`;
- [ ] revisar `repo_file_outline` batch ceiling;
- [ ] gate detecta input ceiling incompatível.

## 3C — mutation receipt

- [ ] definir receipt mínimo comum;
- [ ] garantir tamanho bounded por construção;
- [ ] result-size rejection pós-mutation preserva `mutationApplied`/retry semantics;
- [ ] output validation failure pós-mutation preserva receipt;
- [ ] transport framing failure testável em seam.

## 3D — output-schema enforcement

- [ ] separar `shadow` vs `enforce`;
- [ ] tools `specific` estáveis passam a enforce;
- [ ] audit warnings permanecem apenas para migration mode.

**Aceite:** não existe caminho em que uma mutação aplicada seja devolvida como erro genericamente retry-safe por causa do envelope.

---

# 52. Faixa 4 — autoridade dinâmica e overwrite seguro

## 4A — simplificar `repo_move_file`

- [ ] decidir e documentar: remover overwrite da tool `write` é a preferência inicial;
- [ ] manter rename/move non-overwrite em `write`;
- [ ] concentrar overwrite em owner admin já existente.

## 4B — state preconditions

- [ ] `expectedDestinationHash` para replacement;
- [ ] `expectedDestinationAbsent` para create/move where useful;
- [ ] avaliar `expectedSourceHash`;
- [ ] conflito => machine precondition code, inspect-before-retry.

## 4C — mixed-risk audit

- [ ] varrer todas as 88 tools por args que mudam effect/network/external side effects;
- [ ] resolver casos por simplificação primeiro;
- [ ] só então decidir se `resolveEffectiveContract(args)` é necessário.

**Aceite:** authority estática nunca fica abaixo do branch executável.

---

# 53. Faixa 5 — cancellation/commit-point semantics

## 5A — classificar as 20 mutantes

Para cada uma registrar:

- owner real;
- commit point;
- AbortSignal reachability;
- rollback/recovery;
- max continuation;
- possibilidade de async handle.

- [ ] repo mutations;
- [ ] job/LLM-B controls;
- [ ] terminal control;
- [ ] maintenance;
- [ ] Cloudflare;
- [ ] connector/network mutation tools.

## 5B — migrar por risco

- [ ] repo write primitives primeiro;
- [ ] cancellation drains owned IO/process work;
- [ ] mutation after abort impossível antes do commit point;
- [ ] after commit => receipt applied/unconfirmed;
- [ ] operações realmente longas migram para accepted handle quando apropriado.

**Aceite:** `bounded-non-cancellable` mutante vira exceção documentada, não default.

---

# 54. Faixa 6 — generation-bound cursors e index generation

## 6A — index generation

- [ ] generation id persistida;
- [ ] incrementada em logical commit de index update;
- [ ] schema generation separada;
- [ ] status expõe generation.

## 6B — common cursor envelope

- [ ] version;
- [ ] owner/tool family;
- [ ] query fingerprint;
- [ ] source generation;
- [ ] position;
- [ ] stale cursor code.

## 6C — migrations

Prioridade:

- [ ] `repo_inventory`;
- [ ] `repo_index_search`;
- [ ] imports/orphans;
- [ ] graph/change impact;
- [ ] tree/search where snapshot semantics are meaningful.

**Aceite:** cursor de outra query/geração não é aceito silenciosamente.

---

# 55. Faixa 7 — runtime drift, certificates e analytics cohorts

## 7A — drift observation

- [ ] health/status projeta loaded runtime generation;
- [ ] observa available HEAD/worktree separadamente;
- [ ] `sourceDriftDetected` sem alterar boot identity;
- [ ] `reloadRecommended` apenas quando evidência suficiente.

## 7B — analytics scope

- [ ] `current-epoch`;
- [ ] `current-source-generation`;
- [ ] `current-surface-certificate`;
- [ ] `all`;
- [ ] unknown cohort accounting.

## 7C — trace lineage

- [ ] preservar incoming trace state existente;
- [ ] child operation lineage quando semanticamente válida;
- [ ] `lineageAvailability`;
- [ ] nunca inventar upstream trace.

**Aceite:** métricas nunca chamam “current generation” algo que é somente process epoch sem explicar.

---

# 56. Faixa 8 — Model Gateway parity recovery

## 8A — definir authority

- [ ] escolher SSOT de provider/model catalog;
- [ ] definir invariantes SQLite/mirror;
- [ ] enumerar mismatch classes.

## 8B — reconcile owner

- [ ] dry-run default;
- [ ] no arbitrary SQL;
- [ ] bounded changes;
- [ ] backup/journal se necessário;
- [ ] explicit apply confirmation;
- [ ] post-check parity;
- [ ] audit.

## 8C — readiness convergence

- [ ] quando snapshot muda durante build, resposta inclui bounded “what changed” se possível;
- [ ] evitar polling cego;
- [ ] retry guidance consistente.

**Aceite:** readiness consegue não apenas detectar parity quebrada, mas apontar um recovery owner seguro.

---

# 57. Faixa 9 — unificação gradual do modelo assíncrono

## 9A — vocabulary interna comum

Sem apagar domain owners, compartilhar conceitos:

- [ ] owner principal;
- [ ] accepted/running/terminal;
- [ ] started/ended/expires;
- [ ] cancellation receipt;
- [ ] output/artifact handles;
- [ ] capacity pressure.

## 9B — MCP Tasks extension experiment

- [ ] verificar suporte real do host;
- [ ] verificar API estável do TypeScript SDK v2 atual;
- [ ] usar validator job como piloto;
- [ ] fallback mantém local job surface;
- [ ] medir round trips e polling;
- [ ] não migrar terminal/LLM-B antes de evidência positiva.

**Aceite:** nenhuma dependência de Tasks é introduzida sem capability negotiation real.

---

# 58. Faixa 10 — supply-chain intelligence

## 10A — audit read-only

- [ ] `npm audit` estruturado;
- [ ] signatures;
- [ ] SBOM SPDX/CycloneDX;
- [ ] explain package;
- [ ] find-dupes.

## 10B — upgrade policy

- [ ] package allowlist;
- [ ] runtime/dev filter;
- [ ] within-range/patch/minor/latest;
- [ ] preview package + lock diff;
- [ ] install-script authority explícita.

## 10C — validation intelligence

- [ ] dependency delta → impacted modules;
- [ ] focused validator profile;
- [ ] native addon smoke where relevant.

**Aceite:** mais inteligência sem arbitrary npm command surface.

---

# 59. Faixa 11 — output contracts e redução de duplicação

## 11A — schema promotion

Escolher 5–8 tools de alto valor:

- [ ] mutation receipts;
- [ ] jobs status/output;
- [ ] LLM-B readiness;
- [ ] runtime health;
- [ ] analytics summary;
- [ ] quarantine status após owner fix.

## 11B — duplication policy

- [ ] medir duplicate text bytes;
- [ ] `git_diff` deixa de duplicar blob quando compatível;
- [ ] text vira summary curto para structured tools;
- [ ] manter compatibility exceptions documentadas.

## 11C — medir descriptor impact

- [ ] tools/list bytes antes/depois;
- [ ] tool-choice impact;
- [ ] output validation failure rate.

**Aceite:** schema acrescenta valor maior que custo de descriptor.

---

# 60. Faixa 12 — progressive discovery experimental

**Não executar como breaking surface change sem host evidence.**

- [ ] mapear famílias naturais;
- [ ] medir usage/co-occurrence;
- [ ] identificar 8–15 entry tools candidatas;
- [ ] acompanhar/usar mecanismo oficial quando estável;
- [ ] manter full surface fallback;
- [ ] comparar task success/tool-choice ambiguity/context bytes;
- [ ] somente promover se evidence-positive.

Potential entry families:

- repository inspect;
- repository mutate;
- Git;
- validation/jobs;
- terminal;
- MCP runtime/diagnostics;
- edge/network;
- Model Gateway.

**Antiobjetivo:** criar uma meta-tool genérica com arbitrary dispatch que apenas esconda 88 tools em um JSON opaco.

---

# 61. Faixa 13 — terminal, testes e change sessions

## 13A — terminal ergonomics

- [ ] session purpose/tag;
- [ ] list filtering;
- [ ] pattern-or-exit;
- [ ] exit-code wait;
- [ ] head/head-tail;
- [ ] scoped cleanup.

## 13B — test intelligence

- [ ] native Node glob/test discovery;
- [ ] source→test mapping;
- [ ] bounded repeated runs;
- [ ] seed/sharding feature detection;
- [ ] validator concurrency benchmarks.

## 13C — change sessions

- [ ] managed root/worktree fora da source tree normal;
- [ ] fixed base HEAD;
- [ ] principal-bound handle;
- [ ] TTL/prune;
- [ ] validators no session context;
- [ ] promotion diff;
- [ ] revalidate primary preconditions;
- [ ] durable promotion journal;
- [ ] close/discard/recovery;
- [ ] declarar explicitamente que não é filesystem ACID.

---

# 62. Faixa 14 — Apps SDK readiness e audit sessions

## 14A — runtime readiness

- [ ] registry/resource catalog como autoridade;
- [ ] marker scan somente suplementar;
- [ ] declared vs registered vs reachable;
- [ ] submission readiness baseada na composição efetiva.

## 14B — audit sessions

- [ ] principal-bound session;
- [ ] source/index generation fixada;
- [ ] inventory completeness;
- [ ] TTL/storage budget;
- [ ] findings provenance;
- [ ] refresh incremental de changed paths;
- [ ] capability-creep review;
- [ ] sem arbitrary analyzer/plugin execution.

---

# 63. Faixa 15 — estabilização, racionalização e remoção de redundâncias

- [ ] executar métricas 24h/7d por generation/certificate;
- [ ] result bytes p50/p95 por workflow;
- [ ] round trips por workflow;
- [ ] terminal escape rate;
- [ ] current-generation failure rates;
- [ ] mutation recovery rate;
- [ ] cursor stale/restart rate;
- [ ] reexecutar payload audit;
- [ ] manter descriptor headroom saudável;
- [ ] revisar tools tornadas redundantes;
- [ ] remover somente com capability coverage provada;
- [ ] evitar aliases/shims permanentes sem consumidores;
- [ ] fechar documento com estado real, não aspiracional.

---

# 64. Estratégia de validação

Esta auditoria mantém uma diretriz operacional importante: **não desperdiçar tempo com validadores amplos em cada microalteração**.

## 64.1 Durante uma subfaixa

Preferir:

1. teste unitário diretamente relacionado;
2. um ou poucos tests de contract/registry relevantes;
3. `npm run typecheck:strict:src.copilot` em checkpoints coerentes — é barato e tem bom signal;
4. lint/testes mais amplos somente quando a mudança cruza owners ou termina uma faixa.

## 64.2 Gates por risco

### Auth/principal

- focused auth tests;
- HTTP limiter tests;
- cross-principal state tests;
- strict typecheck.

### Result integrity

- registry result tests;
- mutation applied-but-result-failed seam tests;
- serialization/schema tests;
- selected wire parity tests.

### IO/write

- owner unit tests;
- exact mutation/recovery tests;
- strict typecheck;
- broader repo-write suite só no fechamento da onda.

### Index/cursors

- generation/cursor deterministic tests;
- stale-generation tests;
- performance microbenchmark se geração introduzir write amplification.

### Protocol experiments

- host capability proof antes de implementação ampla;
- no full migration based only on spec availability.

## 64.3 Validação ampla

Reservar para:

- fechamento de uma ou duas faixas coerentes;
- antes de commit/push importante;
- antes de restart/reconnect para provar nova generation;
- quando um owner transversal muda.

---

# 65. Critérios de commit/push e checkpoints

Não fazer commit a cada alteração minúscula.

Checkpoint recomendado quando:

1. finding tem correção completa;
2. regressões focadas foram adicionadas;
3. strict typecheck passa;
4. documento/roadmap foi atualizado;
5. não há debt temporária escondida;
6. o diff forma uma narrativa arquitetural coerente.

### Ondas naturais de commit

- **Commit A:** Faixas 1–2 — auth/rate limit + quarantine ownership;
- **Commit B:** Faixas 3–4 — result integrity + authority/preconditions;
- **Commit C:** Faixa 5 — cancellation;
- **Commit D:** Faixas 6–7 — generation/cursors/analytics;
- **Commit E:** Faixa 8 — Model Gateway recovery;
- demais faixas conforme tamanho real.

Antes de cada push maior:

- status limpo esperado;
- branch/main sincronismo verificado;
- focused suites relevantes;
- strict typecheck;
- broad validation somente proporcional ao alcance.

---

# 66. Métricas de sucesso

## Segurança/authority

- 0 cross-principal state leaks conhecidos;
- 0 bearer-unverified trust upgrades;
- 100% stateful handles classificados como principal-bound ou explicit process-global;
- 0 destructive branch abaixo do scope declarado necessário.

## Result integrity

- 0 known inner/outer budget contradictions;
- 100% tool results provadamente serializáveis;
- 100% `specific` output schemas enforced;
- 100% mutating result-failure paths com applied-state inequívoco;
- duplicate heavy text bytes reduzidos materialmente.

## Cancellation

- mutating `bounded-non-cancellable`: tendência a zero, salvo exceções justificadas;
- 0 late hidden mutation sem handle/receipt.

## Consistência

- index cursors generation-bound;
- stale cursors rejeitados deterministamente;
- pagination duplicate/omission tests verdes.

## Operação

- runtime drift visível;
- analytics cohort explicitamente identificado;
- Model Gateway parity possui recovery owner;
- fewer blind retries/polls.

## Surface

- descriptor envelope continua com headroom;
- progressive discovery somente se reduzir contexto/tool-choice errors;
- novas owners aposentam redundâncias quando possível.

---

# 67. Riscos de implementação e antiobjetivos

## 67.1 Não transformar cada finding em uma nova tool

Muitos problemas pertencem ao registry, contracts ou owners existentes.

## 67.2 Não criar dynamic authorization framework prematuramente

Resolver primeiro mixed-risk branches com simplificação.

## 67.3 Não usar raw token como pseudo-principal em nenhum cache novo

Usar principal somente depois da auth.

## 67.4 Não fazer quarantine cleanup agressivo

Recovery é a razão de existir da quarantine.

## 67.5 Não esconder mutation result ambiguity com mensagens melhores

É preciso mudar o contrato, não só o texto do erro.

## 67.6 Não tornar output schemas gigantes

Schema ruim pode piorar descriptors e tool selection.

## 67.7 Não migrar tudo para Tasks

O protocolo e SDK estão em evolução; host support decide adoção.

## 67.8 Não implementar progressive discovery como generic dispatcher arbitrário

Isso destruiria observabilidade, schemas, authority e host understanding.

## 67.9 Não confundir current process com current source/capability generation

Nomear cada dimensão.

## 67.10 Não reabrir semantic/LSP antes dos findings P0/P1

A prioridade atual é correctness transversal.

---

# 68. Ordem recomendada de execução

## Prioridade imediata

1. Faixa 0 — baseline/gates mínimos;
2. Faixa 1 — rate limiting/principal quota;
3. Faixa 2 — quarantine ownership/lifecycle;
4. Faixa 3 — result integrity/budgets;
5. Faixa 4 — move overwrite/authority/preconditions;
6. Faixa 5 — cancellation.

Essas seis faixas fecham os bugs com maior risco de isolamento, retry insegura e late effects.

## Prioridade estrutural seguinte

7. Faixa 6 — generation-bound cursors/index;
8. Faixa 7 — drift/certificates/analytics;
9. Faixa 8 — Model Gateway recovery.

## Evolução após correctness

10. Faixa 9 — async composition/Tasks experiment;
11. Faixa 10 — supply chain;
12. Faixa 11 — output schemas/duplication;
13. Faixa 12 — progressive discovery;
14. Faixa 13 — terminal/tests/change sessions;
15. Faixa 14 — Apps SDK/audit sessions;
16. Faixa 15 — stabilization/rationalization.

### Regra de parada

Ao fim de cada faixa, reler este documento e perguntar:

- o finding foi realmente fechado ou apenas deslocado?
- surgiu novo cross-layer invariant?
- o roadmap posterior continua correto?
- alguma nova capability torna tool antiga redundante?
- houve mudança que exige restart/reconnect para testar a geração carregada?

---

# 69. Referências externas oficiais

As referências externas foram usadas para situar oportunidades futuras; **nenhuma delas substitui evidência do código local**.

1. Model Context Protocol — **The New MCP Roadmap**, 22/08/2026:  
   https://blog.modelcontextprotocol.io/posts/mcp-roadmap/

   Pontos relevantes:
   - agentic messaging primitives;
   - Tasks como extensão oficial em amadurecimento;
   - subscriptions/progress;
   - agent identity;
   - standardização de tool result em uma forma clara;
   - progressive discovery para surfaces grandes.

2. MCP TypeScript SDK v2 — **Supporting protocol revision 2026-07-28**:  
   https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/migration/support-2026-07-28.md

   Pontos relevantes:
   - adoção da era 2026 é explícita;
   - `server/discover`/version negotiation;
   - request state e MRTR;
   - subscriptions;
   - Tasks vocabulary antiga permanece deprecated para interoperabilidade.

3. MCP TypeScript SDK — **Upgrading from v1.x to v2**:  
   https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/migration/upgrade-to-v2.md

   Ponto relevante:
   - o task side-channel experimental antigo foi removido do SDK v2; adoção moderna não deve reutilizar a arquitetura experimental antiga.

4. MCP TypeScript SDK — Roadmap:  
   https://github.com/modelcontextprotocol/typescript-sdk/blob/main/ROADMAP.md

   Ponto relevante:
   - v2 implementa a revisão 2026-07-28 e mantém conformance tracking; Tasks experimentais antigos não são servidos como antes.

---

# 70. Conclusão

A arquitetura atual está em um ponto importante de maturidade: os problemas mais valiosos já não aparecem principalmente como “tool que falta” ou “função que não valida input”. Eles aparecem **nas fronteiras entre subsistemas maduros**.

O caso mais representativo é a composição:

- principal identity correta,
- mas rate limit ainda usa bearer bruto;
- repo write runtime principal-aware,
- mas quarantine journal não persiste owner;
- bounded handlers,
- mas outer result policy pode rejeitar receipt depois do commit;
- index freshness existente,
- mas cursor não sabe a qual generation pertence;
- runtime generation correta,
- mas source drift não é uma dimensão operacional explícita;
- output schemas existentes,
- mas violations ainda são warnings;
- rich structured outputs úteis,
- mas parte deles ainda é duplicada em text.

Por isso, a próxima etapa não deve ser uma campanha indiscriminada de novas capabilities. Deve ser uma campanha de **fechamento dos contratos transversais**.

A prioridade arquitetural desta reauditoria é inequívoca:

> **primeiro tornar identidade, state ownership, mutation receipts, cancellation, result ceilings e generations semanticamente impossíveis de contradizer entre camadas; só depois ampliar autonomia e surface.**

Se esse roadmap for seguido nessa ordem, as futuras capacidades — change sessions, supply-chain intelligence, async composition, progressive discovery, audit sessions e semantic intelligence — serão construídas sobre uma fundação em que o caller consegue responder com precisão seis perguntas essenciais:

1. **quem** autorizou esta operação?
2. **de quem** é o state que ela criou?
3. **o que** efetivamente mudou?
4. **a operação terminou** ou ainda pode continuar?
5. **de qual geração** vêm os dados/resultados?
6. **é seguro repetir** esta chamada?

Esse é o critério de maturidade que deve orientar a próxima campanha de implementação.
