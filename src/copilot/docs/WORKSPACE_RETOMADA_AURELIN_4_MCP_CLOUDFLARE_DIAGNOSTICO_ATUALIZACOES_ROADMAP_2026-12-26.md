# Retomada do workspace em 26 de dezembro de 2026

**AURELIN 4, MCP e Cloudflare · diagnóstico operacional e plano de atualização**

> **Estado em 26/12 à noite** · [Mapa arquitetural](WORKSPACE_MAPA_ARQUITETURAL_FRONTEIRAS_COPILOT_MCP_2026-12-26.md) · A seção 11.8 registra a política vigente de escopo e aprovação.
>
> A linha de base das seções 1–10 é histórica. Consulte o [diário de implementação e tutorial Gemini](#andamento) para o estado atual.

| Referência | Valor |
| --- | --- |
| Projeto | Ilenburg1993/chatgpt-docker-puppeteer · main |
| Base examinada | `a797d37809f3a15846bad9407b8bcd3df41ecb02` · 28/08/2026 21h24 BRT |
| Coleta | 26/12/2026 · horários em UTC salvo indicação · 120 dias de intervalo entre datas |
| Fonte operacional | AURELIN 4 reautenticado, dentro do Dev Container. Cópia independente do mesmo commit para inventário estático |
| Escopo | Diagnóstico do repositório, com testes concentrados no conector. Nenhum upgrade aplicado |
| Decisão | Manter o túnel em serviço. Priorizar paridade do catálogo, correções de dependências e recuperação do strict antes de mudanças funcionais amplas |

## Índice

1. [Decisão e limites](#decisao)
2. [Percurso pelo conector](#conector)
3. [Cloudflare e transporte](#edge)
4. [Contratos e identidade](#contratos)
5. [Testes e TypeScript](#testes)
6. [Inventário e ambiente](#inventario)
7. [Dependências e risco](#risco)
8. [Roadmap verificável](#roadmap)
9. [Operação e reversão](#operacao)
10. [Apêndices de versões](#versoes)

<a id="decisao"></a>

## 1. Decisão e limites

É possível trabalhar pelo conector. O diagnóstico inicial encontrou três situações distintas. A autorização do aplicativo exigiu renovação, a evidência local de conectividade estava vencida e o catálogo entregue à sessão diverge do catálogo anunciado. A primeira foi resolvida pela reautenticação aceita pelo usuário. A segunda foi resolvida pela atualização do teste público. A terceira segue aberta.

| Prioridade | Evidência | Consequência prática |
| --- | --- | --- |
| P0 · manutenção | Três pacotes críticos na árvore e três SDKs MCP com alertas altos | Corrigir em lotes isolados. Não fazer atualização automática geral |
| P0 · confiabilidade | Quatro ferramentas ausentes da sessão | Verificar a publicação no host antes de depender das novas operações |
| P0 · validação | 458 ocorrências no strict global, com repetição entre projetos | Fixar linha de base e reduzir os erros sem relaxar o compilador |
| P1 · transporte | Binário ativo diferente do padrão da imagem. Diagnóstico de loopback falha com HTTPS | Tornar a próxima reconstrução previsível e corrigir o indicador |
| P1 · operação | Quota semântica ainda vinculada à credencial e cobrada antes da autorização | Retomar a faixa 1 de agosto com testes de identidade |
| P2 · manutenção | 152 artefatos de jobs além da retenção | Classificar por dono, uso e recuperação antes de qualquer limpeza |

**Preservação.** Antes da coleta já existiam a troca de `workbench.startupEditor` em `.vscode/settings.json:963` e a [reauditoria de agosto](./WORKSPACE_MCP_TOOLS_INFRA_IO_REAUDITORIA_PROFUNDA_ESTADO_ATUAL_ESTADO_ALVO_ROADMAP_2026-08-28.md) ainda sem rastreamento (SHA-256 `4ba0b48be1c01c51f46d17c14b93cc3166d2a7424eb5df11bd57617e12518b40`). Preservar ambos separados do novo relatório. A ausência do segundo arquivo em outro checkout é esperada até sua inclusão deliberada no Git. A [auditoria de capacidades versionada](./WORKSPACE_MCP_TOOLS_CAPABILIDADES_AUTONOMIA_AUDITORIA_PROFUNDA_GAPS_UPGRADES_ROADMAP_2026-08-28.md) continua útil como histórico.

A coleta atualizou o estado operacional do smoke, gerou artefatos de teste e caches normais. Não houve alteração de política remota, reinício, renovação manual de segredo, migração de banco, instalação ou alteração intencional de código. O diagnóstico não abrange medições do Windows, configuração global do WSL, todas as combinações de host nem revisão manual linha por linha dos 6.031 arquivos.

<a id="conector"></a>

## 2. Percurso pelo conector

`ChatGPT → HTTPS público → Cloudflare → túnel QUIC → cloudflared → HTTPS/H2 em loopback → adaptador MCP → OAuth + sessão → registry → ferramenta`

| Passo | O que foi observado | Alcance da conclusão |
| --- | --- | --- |
| Primeira tentativa | O aplicativo pediu reautenticação. Depois do aceite, repo_status retornou o HEAD correto | A sessão atual recuperou acesso. Não há prova da causa da expiração anterior |
| Configuração | mcp_connection_readiness pronto, sem bloqueios. URL permanente validada | Verifica configuração local, não disponibilidade externa |
| Antes | mcp_post_restart_readiness.ready=false, healthReady=true. Ambos os processos vivos, saúde local e pública 200 | O último smoke datava de 27/08 às 22h30 UTC, muito além da validade de 60 min |
| Ação | mcp_connector_smoke_refresh em 26/12 às 19h17min31 UTC. Total 291 ms, descoberta paralela 218 ms, metadados do autorizador 72 ms | Única renovação operacional deliberada. Não exige reiniciar o túnel |
| Depois | ready=true, mcp_runtime_health passou de degraded para ok, sem avisos ou críticos naquele instante | Resultado pontual. Reconsultar a validade antes de outra janela |
| Leitura autenticada | repo_status, repo_read_file, terminal_exec e projeções de saúde responderam | Prova de uso real de operações selecionadas com a credencial do host |

O teste público declarou `authenticated=false`. Saúde e ambos os metadados OAuth retornaram 200. A listagem anônima recebeu 401 com desafio esperado. A verificação de nomes críticos foi pulada, apesar do campo agregado positivo. Não usar esse resultado como prova de listagem autenticada, rotação de refresh token, escrita, retomada de sessão ou compatibilidade de todos os clientes. A verificação TLS local do endpoint de saúde estava explicitamente desabilitada naquele diagnóstico. A política do túnel é avaliada separadamente.

### 2.1 Diferença observada no catálogo

O catálogo detalhado da origem registra 88 nomes únicos anunciados. A enumeração das operações AURELIN 4 disponíveis nesta conversa trouxe 84, todas presentes na origem. Diferença exata:

| Operação ausente | Impacto na retomada |
| --- | --- |
| `git_inspect` | Inspeção Git agregada indisponível nesta sessão |
| `repo_inventory` | Inventário consolidado indisponível |
| `repo_graph` | Sem projeção unificada do grafo |
| `repo_change_impact` | Sem análise consolidada do impacto de uma mudança |

A projeção da origem indicou `not-listed-this-generation`. O servidor não enxerga a aprovação administrativa do aplicativo. Cache, filtragem, política do host e catálogo anterior são hipóteses. A reautenticação sozinha não demonstrou atualização do catálogo. Antes de editar o servidor, comparar a revisão no host após atualização das ferramentas e repetir o conjunto de nomes em nova sessão. Se a diferença persistir, comparar os quatro descritores, permissões e resultado de descoberta autenticada com o que o host aceitou.

A revisão semântica é 2.19.0, capabilitiesVersion 83. Há 55 ferramentas de leitura, 25 de escrita limitada e 8 destrutivas. As 9 classificadas como open-world sobrepõem essas categorias. Há 10 schemas específicos e 78 saídas deliberadamente sem schema específico. A política interna reconhece 88 contratos e metadados de segurança, sem garantir validação estrutural de todas as saídas. O envelope calculado ocupa 143.222 de 409.600 bytes, com 266.378 bytes de margem. Isso reduz a plausibilidade de estouro do orçamento interno, mas deixa os limites do cliente em aberto.

<a id="edge"></a>

## 3. Cloudflare e transporte

| Camada | Estado da coleta |
| --- | --- |
| Endereço | https://mcp.aurelin.org/mcp · túnel permanente nomeado |
| Configuração remota | revisão 3, regra para HTTPS em 127.0.0.1 porta 3333, rota residual 404 |
| Origem | HTTP/2 habilitado, SNI mcp.aurelin.org, noTLSVerify=false. Certificado apresentado corresponde ao hostname, de 31/05/2026 a 27/05/2041. A checagem de nome isolada não valida a cadeia completa |
| Transporte | QUIC ativo, quatro conexões locais e quatro remotas, RTT reportado 24 ms. Quatro conexões do mesmo processo não equivalem a quatro máquinas independentes |
| DNS do container | Cache local efetivo, sem alertas críticos. Resolvedor embutido Docker não detectado pela projeção |
| Política | Auditoria remota sem divergência crítica. Regra de passthrough já satisfeita, sem criação ou atualização proposta |
| Limites | Sem regra explícita detectada para tráfego anônimo de /mcp na borda. A origem declara mitigação. Ver ressalva na seção 4 |
| Visibilidade | bot_fight_mode e zaraz não puderam ser determinados. Avisos globais sobre desafios e transformações de navegador exigem leitura conjunta com a regra por rota |

Não aplicar uma exclusão ampla de WAF ou limite de tráfego. A diferença de política tem um item informativo. Só alterar regra se houver correlação de evento, rota, horário e resposta. Manter o isolamento entre tráfego da API e páginas do domínio.

### 3.1 Erros e latência

Os contadores de processo passaram de 1 erro em 15 solicitações a 2 em 60. A diferença é **1 em 45**. Não atribuir causalidade sem correlação. A amostra seguinte da verificação pós-mudança exibiu 2,9851% acumulados, sem erro de origem acionável posterior ao smoke. Os registros antigos de GOAWAY de agosto não estabelecem indisponibilidade em dezembro. O p95 de RPC de controle foi 1.170 ms em apenas quatro observações iniciais e não representa o tempo de uma chamada do usuário.

O painel de latência marcou degradação com 21 chamadas, 15 ferramentas e zero erros MCP. A maior média foi terminal_exec, 4.841 ms, dos quais 4.839 ms no handler de um comando composto. Os intervalos silenciosos entre requisições tiveram mediana 1.103 ms e p95 24.570 ms. A atribuição separada classificou ausência de degradação local com confiança média. Os sinais medem fenômenos diferentes. O intervalo inclui tempo fora da origem, como leitura e decisão do cliente. Evitar tratá-lo como latência de rede. O maior retorno médio ocupou 54.616 bytes na própria ferramenta de atribuição.

### 3.2 Defeito confirmado no diagnóstico de loopback

Em `src/copilot/mcp/cloudflare/process/diagnostics.js`, a leitura considera os últimos 64.000 bytes e conserva até oito registros por categoria. A expressão de loopback reconhece apenas o esquema HTTP para IPv4. O log contém a origem HTTPS correta, mas a projeção retornou `originUsesLoopbackIp=false`. O valor não contradiz a configuração remota. A recomendação para localhost também fixa HTTP. Corrigir a classificação por URL, preservar esquema e porta, separar evidência atual de registros antigos e testar IPv4, IPv6 e localhost em HTTP e HTTPS. Usar `cloudflare/posture/post-change-gates.js` para a janela pós-smoke.

### 3.3 Incidente observado durante a auditoria

Esta ocorrência altera a avaliação inicial. O túnel se recupera, porém a continuidade de chamadas longas precisa de investigação.

| Hora UTC | Observação |
| --- | --- |
| 19h20min27 | Runner amplo de testes MCP iniciou a pasta `2026-12-26T19-20-27-699Z`. A chamada retornou erro interno -32603. Faltou summary.md |
| 19h22min27 | Quatro falhas de aceitação QUIC, timeouts por inatividade, cancelamento de requisição e encerramentos no log. A projeção mostra até oito linhas, não oito quedas independentes |
| 19h22min28 | Registro de conexão de índice 0 |
| 19h22min34 | Índices 1, 3 e 2 registrados novamente. Aproximadamente sete segundos do primeiro registro de erro à recomposição observada, sem medir o instante da perda inicial |
| Após o evento | Mesmos PIDs dos dois serviços, quatro conexões HA, registros bem-sucedidos acumulados de 4 para 8. Contador de erros chegou a 3 em 82 requisições |
| 19h23min16 | Novo smoke público passou em 306 ms. Verificação remota sem críticos, quatro conexões, aviso residual da taxa histórica |

Não há prova de que o teste, a rede do host, o WSL, um timeout intermediário ou o provedor tenha iniciado a falha. A falta de resposta e a falta de resumo impedem classificar a execução ampla como aprovada ou reprovada. O cgroup tinha zero OOM e pico de 10.339.803.136 bytes (9,63 GiB). Após o evento, a pressão global de memória full avg60 era 5,43%. Isso justifica acompanhar pressão e duração, sem concluir falta de RAM. Não somar contadores obtidos em janelas diferentes.

**Protocolo de investigação.** Registrar em relógio comum os deltas de requisições, falhas, reconexões, RTT, PSI, consumo e progresso do job. Separar um teste local sem chamada longa de um acompanhamento remoto por consultas curtas. Usar trabalho idempotente e comparar a mesma seleção com um e dois workers. Só depois avaliar transporte alternativo em janela controlada, mantendo a mesma origem HTTPS e uma via local de recuperação. Uma operação de escrita de resultado desconhecido exige conferir o estado final antes de nova tentativa.

<a id="contratos"></a>

## 4. Contratos, identidade e autorização

- OAuth em todas as operações protegidas. Emissor, audiência e recurso alinhados na projeção. PKCE S256 anunciado, refresh_token anunciado e JWKS configurado. Perfil inicial amplo com leitura, escrita, validação e administração. A classificação automatizada de baixo risco de reautenticação não explica a autorização solicitada na abertura.
- Modo stateful solicitado e ativo, TTL de 600.000 ms, máximo de 256 sessões, sem fallback stateless informado. TTL de sessão MCP e validade OAuth são grandezas distintas. Verificar retomada após ociosidade sem disparar novo consentimento indevido.
- Versão moderna declarada 2026-07-28, padrão legado 2025-11-25 e suporte adicional a 2025-06-18 e 2025-03-26 em `src/copilot/mcp/protocol/version/contracts/versions.js`. Preservar testes dos dois caminhos nas atualizações do SDK. O protocolo informado pelo smoke não prova qual versão o cliente negociou.
- Apps SDK indicou marcadores de publicação em 398 arquivos examinados. Esse verificador estático não certifica a experiência no cliente. O índice local informou 3.020 arquivos e reconciliação completa em 13.969 ms. O seu universo precisa ser comparado com os filtros do indexador antes de interpretar a diferença para o Git.

### 4.1 Confronto com a reauditoria local de agosto

O documento de 2.207 linhas tem 16 faixas. A leitura do código atual confirma a necessidade de retomar a primeira delas. Em `src/copilot/mcp/adapters/http/handler.js:364` a política anônima é consultada. Em `adapters/http/rate-limiter.js:20–25` a classificação usa a presença de uma credencial sintaticamente reconhecida antes da confirmação de identidade. O estado da borda sozinho não garante cobertura dessa etapa. Trata-se de um problema de contabilização e proteção de recursos. Não foi demonstrado acesso indevido a ferramentas.

Em `registry/runtime.js:528–559` o orçamento da ferramenta é consumido antes da decisão de autorização. Nas linhas 724–747 a chave deriva da credencial, não da identidade estável do principal. Rotacionar uma credencial pode alterar o orçamento da mesma identidade. O endereço de rede de origem já possui um ponto de decisão em `adapters/http/request-identity.js:78`. Evitar um segundo interpretador de cabeçalhos.

**Critério de correção.** Separar proteção de entrada e quota autorizada. Nenhuma requisição ganha tratamento de identidade autenticada sem decisão positiva. Renovação preserva quota do mesmo principal, principais distintos permanecem isolados, expiração limita o estado e eventos não retêm dados sensíveis. Validar por testes locais de contrato. Não fazer testes de carga no endpoint público.

### 4.2 Continuidade das outras faixas

| Faixas de agosto | Dependência para retomar |
| --- | --- |
| 0–1 | Reproduzir baseline, recuperar publicação e revisar identidade conforme acima |
| 2–5 | Quarentena por principal, resultado entregue integralmente, autoridade sobre sobrescrita, cancelamento antes/depois da publicação. Verificar atomicidade e reconciliação após erro de transporte |
| 6–7 | Vincular cursores à geração do índice, distinguir geração em disco, processo ativo e catálogo aprovado. Preservar séries históricas comparáveis |
| 8–9 | Conferir paridade Model Gateway/LLM-B e jobs recuperáveis sem abrir sessões reais pagas como parte da manutenção |
| 10–12 | Incorporar inventário de dependências desta rodada, priorizar contratos específicos em escritas e medir a descoberta antes de ampliar a superfície |
| 13–15 | Terminal, sessões de mudança, Apps SDK e eliminação de duplicação após evidência de adoção |

O mapa organiza a retomada e não marca as faixas históricas como concluídas.

<a id="testes"></a>

## 5. Testes, tipagem e causas

### 5.1 Testes executados

O runner oficial `scripts/ci/run-vitest-copilot.mjs` selecionou inicialmente 31 arquivos com nomes ligados a Cloudflare, OAuth, conector e túnel. Passaram 132 testes, 63 suítes, em 13,9 s, sem pendências nem avisos no resumo `artifacts/test-runs/copilot/2026-12-26T19-18-10-113Z/summary.md`. O incidente posterior está descrito em 3.3.

**Cobertura recuperada.** Os 101 arquivos restantes foram selecionados pelo complemento do filtro inicial e executados sequencialmente em seis lotes com VITEST_MAX_WORKERS=1. Os sete lotes disjuntos somam 132 arquivos e **816 de 817 testes aprovados**. A execução interrompida e as repetições isoladas ficam fora da soma. Os avisos dos dois últimos lotes descreviam falhas simuladas pelos testes.

| Pasta sob artifacts/test-runs/copilot | Arquivos | Passaram | Total |
| --- | ---: | ---: | ---: |
| 2026-12-26T19-18-10-113Z | 31 | 132 | 132 |
| 2026-12-26T19-23-07-522Z | 17 | 87 | 87 |
| 2026-12-26T19-23-29-465Z | 17 | 82 | 82 |
| 2026-12-26T19-24-00-440Z | 17 | 111 | 111 |
| 2026-12-26T19-24-35-525Z | 17 | 87 | 88 |
| 2026-12-26T19-25-27-493Z | 17 | 163 | 163 |
| 2026-12-26T19-26-11-751Z | 16 | 154 | 154 |

**Falha reproduzida.** Em `tests/unit/copilot/mcp/test_mcp_model_gateway_sqlite_fingerprint.spec.js:69`, o caso que cria e reabre o catálogo SQLite levou 32.520 ms no lote. O resumo compacto registrou STACK_TRACE_ERROR. A repetição isolada com reporter verbose revelou timeout de 15.000 ms, duração de 31.428 ms. Com a mesma configuração, mudando apenas TMPDIR para /dev/shm no comando, o caso levou 55 ms e os quatro testes passaram. A razão observada de aproximadamente 571 vezes é de uma comparação pontual, não uma estimativa geral de ganho.

O /tmp está em overlay. O /dev/shm tem 4 GiB. Durante a repetição em disco, PSI de I/O full avg10 chegou a 48,67% e avg60 a 30,79%, enquanto a pressão de memória full avg10 era zero. Há forte evidência de sensibilidade ao armazenamento. O caso inclui criação, inserção e reabertura, portanto ainda não isola qual etapa domina. A execução não demonstrou corrupção ou divergência semântica. Não mover dados reais para tmpfs e não esconder o problema elevando globalmente o timeout.

**Próxima medição.** Cronometrar em separado bootstrap do esquema, commits, fechamento, abertura e leitura da impressão de estado em `src/copilot/model-gateway/catalog/sqlite-catalog-store.js` e `src/copilot/mcp/integrations/model-gateway/sqlite-fingerprint/runtime.js`. Alternar pelo menos cinco execuções em overlay, volume Linux e tmpfs, mantendo SQLite e pragmas iguais. Medir também o tempo de sincronização de disco. Separar testes semânticos rápidos de uma verificação explícita de persistência em disco.

```bash
spec=tests/unit/copilot/mcp/test_mcp_model_gateway_sqlite_fingerprint.spec.js
for dir in /tmp /dev/shm; do
    TMPDIR="$dir" VITEST_MAX_WORKERS=1 node_modules/.bin/vitest run --config vitest.copilot.config.js "$spec" --reporter=verbose
done
```

### 5.2 O strict local e o global respondem a perguntas diferentes

| Verificação | Resultado |
| --- | --- |
| `npm run typecheck:strict:src.copilot` | Exit 0 no projeto isolado |
| `npm run typecheck:strict:all` | Exit 1, 45 referências na raiz. Segunda execução contabilizada por linha de diagnóstico |
| Distribuição | 458 ocorrências em 58 caminhos. 294 em testes, 140 em scripts e 24 em fontes |
| Códigos mais frequentes | TS4111 268, TS7006 47, TS2322 22, TS1804 18 |
| Concentrações | mcp-public-api-cost-config.mjs 64, test_mcp_option_contract_matrix.spec.js 61, test_mcp_option_contracts.spec.js 55, mcp-owner-governance.mjs na pasta lib 36 |

Há repetição de diagnósticos entre projetos. Os 24 nas fontes distribuem-se em seis caminhos do MCP. Em `protocol/catalog/contracts/definition.js` faltam ZodRawShape e output. Há erros relacionados em `registry/runtime.js`, `tools/cloudflare-edge-snapshot.js`, `tools/jobs.js`, `tools/git-write.js` e `tools/restart-control.js`. Não atribuir essas falhas aos upgrades do WSL sem medição anterior equivalente.

### 5.3 Experimento controlado com Zod

Foi criada uma configuração temporária estendendo `config/typing/strict/tsconfig.strict.src.copilot.json`, incluindo `src/copilot/**/*` e uma cópia de `src/types/global.d.ts`, com os tipos instalados no repositório e arquivos incrementais separados. O compilador foi o TypeScript 7.0.2 instalado, com dois checkers.

| Condição | Erros |
| --- | ---: |
| Declaração global completa acrescentada ao recorte | 8 |
| Mesma configuração removendo somente as linhas 187–293 da cópia, o bloco declare module de zod | 0 |

O bloco local descreve parcialmente uma biblioteca já tipada e introduz assinaturas abertas. A diferença reproduz os oito sintomas nesse recorte. O projeto de testes unitários inclui as declarações globais, enquanto o recorte de Copilot não as adiciona explicitamente. A cópia temporária foi descartada. A primeira correção de tipagem deve retirar ou delimitar essa declaração e verificar todos os consumidores com a versão instalada antes de atualizar Zod. Isso não resolve por si só os outros 434 registros em scripts e testes. Não usar casts amplos, supressões ou relaxamento de strict para recuperar o estado verde.

<a id="inventario"></a>

## 6. Inventário e ambiente

| Área | Evidência da base Git ou do container |
| --- | --- |
| Arquivos rastreados | 6.031 no total, 2.628 em src, 1.043 em tests, 296 em scripts, 22 workflows YAML |
| Copilot | 2.128 arquivos, 1.994 JS/MJS/CJS. Infra 527, MCP 401, Model Gateway 204, terminal 202, agent 193, SDK 77 |
| MCP | 60 em diagnostics, 56 em cloudflare, 54 em tools, 37 em workspace, 23 em adapters. Números de arquivos, não de ferramentas |
| Testes | 723 specs unitárias Copilot, das quais 132 em MCP |
| Execução | Debian 12 Bookworm, kernel WSL2 6.18.58.1, 5 unidades de paralelismo disponíveis ao Node, 15 GiB visíveis, swap de 8 GiB |
| Limites | memory.max=max e cpu.max=max 100000 no cgroup observado. Sem teto local explícito, sujeito aos limites superiores |
| Volume do projeto | 98 GiB, 71 GiB livres, 25% ocupados na coleta |
| Ferramentas | Node 24.15.0, npm 12.0.2, TypeScript 7.0.2, ESLint 10.9.1, Prettier 3.9.6 |
| Dependências | npm ls na profundidade zero mostrou 98 entradas e nenhum problema. SQLite em memória via better-sqlite3 retornou 3.53.4 |
| Estrutura | ESM, 558 scripts, 45 dependências e 52 devDependencies na raiz, workspace src/dashboard-ui, lock compartilhado com 1.299 registros incluindo raiz |

O runtime cumpre o piso do manifesto. A imagem usa a tag móvel javascript-node:24-bookworm. O Dockerfile fixa npm 12.0.2 e cloudflared **2026.5.0** por padrão, enquanto CLI e métricas mostram **2026.5.2**. A [release pública observada](https://github.com/cloudflare/cloudflared/releases/tag/2026.12.2) é 2026.12.2. Verificar origem do binário e argumentos de build antes de reconstruir. Fixar versão testada, conferir integridade do pacote e registrar digest da imagem anterior. Não substituir o processo ativo durante uma tarefa que dependa dele.

### 6.1 CI e componentes adjacentes

A configuração `.github/workflows/ci.yml` seleciona a linha Node 24 e roda npm ci. O verificador `scripts/ci/check-node-version.mjs` só confere major >=24. Isso é mais permissivo que engines.node >=24.15.0 e não verifica npm >=12.0.2. Conferir a versão efetiva de npm antes do ci com engine-strict ativo. A consulta de runs push no SHA não trouxe registros. Não há base para declarar CI verde ou quebrada.

O dashboard usa o lock da raiz. O workflow dashboard-build aceita falha no job e na etapa de build. Exigir um build observado diretamente nas atualizações de Vite e Vue. Revisar ainda o alinhamento de @types/node 26 com runtime mínimo 24, sobretudo no uso de novas APIs. Não presumir incompatibilidade apenas pela diferença de major. O teste de SQLite não cobre migração de dados persistentes, LanceDB, node-pty, PM2, navegador externo ou Puppeteer. Não foram feitos rebuild, lint global, testes completos de todos os subsistemas, chamadas LLM pagas ou deploy.

<a id="risco"></a>

## 7. Dependências e risco

As duas contagens de 67 são coincidência. O verificador de versões compara versões declaradas com alvos atuais. O npm audit consulta avisos da árvore resolvida e inclui dependências indiretas. Nenhuma dessas contagens mede incidentes ou vulnerabilidades exploráveis confirmadas no servidor.

| Medição de 26/12 | Resultado |
| --- | --- |
| mcp_dependency_outdated | 67 propostas incluindo o gerenciador npm. Classificação da ferramenta em 16 patch, 38 minor e 13 major |
| npm outdated do dashboard | 26 entradas. Há nomes compartilhados com a raiz. Ver seção 10 |
| npm 12.0.2 audit do lock com dev | 67 pacotes sinalizados, 3 críticos, 37 altos, 22 moderados, 5 baixos |
| Mesmo lock com omit=dev | 46 pacotes sinalizados, 3 críticos, 34 altos, 9 moderados |
| Conferência independente | Cópia do mesmo commit, npm 11.21.3, mesma distribuição por gravidade na árvore completa |

### 7.1 Primeiro lote defensivo

| Pacote | Versão no lock | Decisão e evidência |
| --- | --- | --- |
| proxy-addr | 2.0.7 | [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h). Resolver para versão corrigida ≥2.0.8 na linha compatível. Testar identidade de rede atrás de proxy confiável |
| cross-spawn | 7.0.6 | [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m). O conjunto de alertas alcança inclusive 7.1.0. Verificar todas as cópias após resolução e executar regressões do terminal e cancelamento |
| vite | 8.0.16 na raiz e 7.3.5 no dashboard | [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7). Pisos indicados 8.1.7 e 7.3.8 nas respectivas linhas. Corrigir ambas sem exigir migração imediata do dashboard para 8 |
| @modelcontextprotocol/node | 2.0.0 | [GHSA-f897-62hf-6gxq](https://github.com/advisories/GHSA-f897-62hf-6gxq). Candidato 2.1.3 |
| @modelcontextprotocol/server | 2.0.0 | [GHSA-jm63-cq47-j5jp](https://github.com/advisories/GHSA-jm63-cq47-j5jp) e [GHSA-46jr-4wx8-v453](https://github.com/advisories/GHSA-46jr-4wx8-v453). Candidato 2.6.0 |
| @modelcontextprotocol/client | 2.0.0 | [GHSA-6qxp-vccf-f47h](https://github.com/advisories/GHSA-6qxp-vccf-f47h). Candidato 2.6.0 |

O lock associa proxy-addr a Express, cross-spawn ao cliente MCP e a ferramentas de desenvolvimento, e Vite da raiz a Vitest. O dashboard tem sua própria resolução de Vite. O servidor importa McpServer em `src/copilot/mcp/server/runtime.js`, e o registry consome os contratos de registro. Testar a montagem real do catálogo, além da compilação.

Os links acima são os identificadores retornados pelo audit. Reconsultar intervalos agregados e avisos na data do upgrade. Uma correção de um aviso isolado pode deixar outro aviso aberto no mesmo pacote. `--omit=dev` classifica o grafo de instalação, não demonstra exposição pública de Vite ou uso efetivo de um caminho no MCP. Evitar aplicar recomendações de downgrade automático. O resolvedor também propôs recuos de versão em partes da árvore de tooling.

### 7.2 Inventário da árvore completa por maior severidade de cada entrada

- **Crítica (3)** — `cross-spawn`, `proxy-addr`, `vite`.
- **Alta (37)** — `@huggingface/transformers`, `@lancedb/lancedb`, `@modelcontextprotocol/client`, `@modelcontextprotocol/node`, `@modelcontextprotocol/server`, `@vue/server-renderer`, `axios`, `basic-ftp`, `body-parser`, `brace-expansion`, `browserslist`, `chromium-bidi`, `compression`, `css-select`, `dompurify`, `domutils`, `engine.io`, `engine.io-client`, `es-toolkit`, `follow-redirects`, `get-uri`, `ip-address`, `js-yaml`, `nanoid`, `pac-proxy-agent`, `pm2`, `proxy-agent`, `puppeteer`, `puppeteer-core`, `sharp`, `socket.io-adapter`, `socket.io-parser`, `source-map-js`, `tar`, `vue`, `ws`, `zod`.
- **Moderada (22)** — `@eslint/config-array`, `@hono/node-server`, `@tailwindcss/typography`, `@vitest/mocker`, `baseline-browser-mapping`, `c8`, `css-what`, `dependency-cruiser`, `eslint`, `fast-copy`, `glob`, `hono`, `minimatch`, `moment`, `node-html-parser`, `nodemon`, `postcss-selector-parser`, `protobufjs`, `qs`, `semver`, `test-exclude`, `vitest`.
- **Baixa (5)** — `@eslint/markdown`, `esbuild`, `katex`, `mermaid`, `micromark-extension-math`.

### 7.3 Agrupamento de mudanças

1. Gerar a cadeia de cada ocorrência com npm explain e npm ls --all. Atualizar primeiro o lock dentro de faixas suportadas. Explicar qualquer alteração transitiva extensa. Reservar override para incompatibilidade comprovada, com condição de remoção.
2. Tratar juntos client, server e node do MCP. Verificar exports, compatibilidade de schemas Zod, sessões HTTP, OAuth, cancelamento e descoberta. Atualizar a biblioteca cloudflare separadamente do binário cloudflared.
3. Corrigir a árvore de rede, incluindo axios, ws, Express, compression e PM2. Testar streaming, encerramento limpo, proxy e reconexão. Verificar mudanças maiores de Helmet e dotenv em lotes próprios.
4. Validar a persistência e componentes nativos em ambiente descartável. A mudança de LanceDB 0.37 para 0.42 cruza a faixa permitida por ^0.37, mesmo classificada como minor. Revisar Arrow, sharp e binários nativos. Verificar leitura de cópia e compatibilidade de reversão antes de tocar dados reais.
5. Manter Puppeteer e puppeteer-core sincronizados. Testar conexão ao Chrome externo, proxy, caminho alternativo e encerramento sem fechar o navegador do usuário. Não misturar a major do Vitest com o primeiro lote de Vite.
6. Separar compilador, regras ESLint e formatadores para distinguir mudanças de inferência, estilo e runtime. Não executar um formatador geral junto das alterações de segurança.

<a id="roadmap"></a>

## 8. Roadmap verificável

Marcar uma caixa somente com a evidência indicada. O primeiro ciclo de implementação deve produzir lotes reversíveis com medidas antes e depois. Não aguardar o saneamento de todo o legado para corrigir riscos prioritários.

### Faixa 0 · preservar capacidade de trabalhar

- [x] Confirmar identidade do checkout por SHA, branch, alterações locais e comparação com GitHub.
- [x] Verificar estado local, público, OAuth, catálogo, configuração remota, métricas e certificado apresentado.
- [x] Registrar perda de transporte e recuperação, separando prova de saúde pública de acesso autenticado.
- [ ] Conferir o catálogo após atualização administrativa no cliente. Fechar quando houver paridade dos nomes ou justificativa documentada para cada filtro. Preservar uma via local de operação antes de qualquer restart.
- [ ] Registrar uma referência limpa de latência com pulsos curtos e um trabalho monitorado por ID. Medir tempo interno, duração externa, reconexões e erros em janelas comparáveis.

### Faixa 1 · primeira manutenção do conector e dependências críticas

- [ ] Isolar a lentidão de I/O da seção 5.1 e obter resultado repetível em disco antes de atribuir regressões às novas versões de banco ou runner.
- [ ] Criar checkout isolado do SHA acima, sem incorporar o ajuste do editor nem o documento local. Registrar versões, digest da imagem e árvore npm.
- [ ] Reproduzir com npm 12.0.2. Confirmar dependências críticas por caminho e aplicar correções compatíveis para proxy-addr, cross-spawn e ambas as linhas de Vite em mudanças separáveis.
- [ ] Recuperar a resolução real de Zod no recorte controlado. Confirmar resultados no conjunto global e manter um comparativo por arquivo, código e mensagem.
- [ ] Atualizar coordenadamente os três SDKs MCP. Comparar nomes, descritores, permissões, schemas e comportamento de ambos os protocolos antes e depois.
- [ ] Aceite do lote defensivo exige zero entradas críticas, ausência dos alertas altos identificados nos três SDKs, nenhuma regressão nova no strict, testes MCP aprovados e build do dashboard comprovado. Documentar impedimento se algum requisito não puder ser cumprido.

### Faixa 2 · túnel e confiabilidade operacional

- [ ] Corrigir identificação de origem HTTPS e janela temporal do diagnóstico. Não mudar o esquema da origem para fazer o indicador passar.
- [ ] Alinhar Dockerfile, instalação e versão observada de cloudflared. Comparar a versão atual e a candidata em sequência, sem misturar com mudança do SDK nem alterar regras de borda.
- [ ] Fazer teste controlado de reconexão com acesso local independente. Capturar tempo até primeira resposta, recomposição HA, estado da sessão e resultados já concluídos. Não submeter escrita real a replay.
- [ ] Tornar o estado dos testes longos recuperável por ID e artefato conclusivo mesmo quando o cliente se desconecta. Diferenciar interrompido, falha de teste e resposta perdida.
- [ ] Revalidar proteção antes da autenticação e quota por principal. Cobrir expiração, múltiplos clientes e memória limitada. Retomar a seguir as faixas 2–5 de agosto.

### Faixa 3 · base de desenvolvimento e qualidade

- [ ] Selecionar o patch suportado da linha Node 24. Conferir npm, engines, imagem e CI com instalação limpa isolada. Sincronizar o pin da ferramenta e o manifesto na mesma mudança.
- [ ] Reduzir primeiro a concentração em scripts de análise e matrizes de opções MCP. Tipar fixtures e modelos de dados em vez de fazer substituições mecânicas.
- [ ] Resolver as demais ocorrências até strict global com exit 0. Rodar lint, formatação dos arquivos alterados, unitários Copilot, verificações de fronteiras aplicáveis e build de interface.
- [ ] Tornar explícitos os critérios obrigatórios em CI. Confirmar execução real no SHA alvo antes de declarar paridade entre o container e GitHub.

### Faixa 4 · evolução estrutural

- [ ] Tratar os alertas altos residuais por dependência e produto, com responsável e justificativa para cada pendência.
- [ ] Atualizar serviços de modelo, banco, navegador, dashboard e ferramentas em lotes separados. Testar dados persistentes com cópias.
- [ ] Rever ownership de artefatos antes de limpeza e retomar o plano de agosto na ordem de dependências da seção 4.2.
- [ ] Consolidar documentação da arquitetura e catálogo somente após comparar código, runtime e cliente. Não ampliar a superfície com ferramentas redundantes para compensar publicação incompleta.

<a id="operacao"></a>

## 9. Operação e reversão

### Sequência mínima de verificação

1. No conector, consultar repo_status, mcp_post_restart_readiness, mcp_runtime_health e mcp_cloudflare_metrics_snapshot. Guardar contadores e horário antes de renovar o smoke.
2. Consultar mcp_cloudflare_edge_snapshot com as visões overview, policy-diff, passthrough-diff e post-change. Se o teste estiver vencido ou houver intervenção, executar mcp_connector_smoke_refresh e repetir post-change. Conservar o resultado anterior, pois a mudança de janela pode ocultar erros antigos no resumo.
3. Conferir mcp_capabilities_summary detalhado contra as ferramentas disponíveis no cliente. Executar leitura autenticada conhecida e prévia de escrita em arquivo novo. Não inferir sucesso autenticado apenas pelo 401 esperado.
4. Dentro do Dev Container, na raiz, usar os comandos abaixo conforme o escopo. npm audit e npm outdated podem encerrar com status não zero quando existem achados.

```bash
git status --short --branch
git rev-parse HEAD
node --version
npm --version
cloudflared --version
npm ls --depth=0
npm ls proxy-addr cross-spawn vite @modelcontextprotocol/client @modelcontextprotocol/node @modelcontextprotocol/server --all
npm audit --package-lock-only --omit=dev
npm audit --package-lock-only --include=dev
npm outdated --workspace=src/dashboard-ui
npm run typecheck:strict:src.copilot
npm run typecheck:strict:all
```

Para repetir a cobertura em lotes pequenos pelo Bash, guardar cada resumo e não iniciar o próximo lote antes de conhecer o resultado do anterior.

```bash
mapfile -t specs < <(git ls-files 'tests/unit/copilot/mcp/*.spec.js')
printf 'Arquivos selecionados: %s\n' "${#specs[@]}"
for ((i=0; i<${#specs[@]}; i+=17)); do
    VITEST_MAX_WORKERS=1 node scripts/ci/run-vitest-copilot.mjs "${specs[@]:i:17}" || break
done
```

### Reversão

Para cada lote, registrar SHA inicial, diff, lock anterior, imagem e estado de testes. Se aparecer perda de autenticação, alteração inesperada de ferramentas, erro de migração, perda sustentada de HA ou regressão nova, suspender a promoção. Restaurar apenas o lote isolado e a imagem conhecida. Evitar reset do checkout compartilhado, exclusão de volumes e rollback de banco sem compatibilidade comprovada. Para Cloudflare, distinguir configuração da borda, binário de túnel e serviço de origem. Reverter somente a camada alterada e repetir a sequência de verificação. Se uma operação remota perder resposta, consultar estado, hash e registros antes de repeti-la.

<a id="versoes"></a>

## 10. Apêndices de versões

### 10.1 Raiz e gerenciador

Versões do lock no SHA analisado e candidatos do verificador do AURELIN. A classe é a classificação automática entre as especificações, não uma promessa de compatibilidade. Para npm a referência vem do pin do projeto. Conferir novamente o registro ao executar.

| Pacote | Base | Candidato | Classe |
| --- | --- | --- | --- |
| @babel/parser | 8.0.4 | 8.1.9 | minor |
| @babel/traverse | 8.0.4 | 8.1.8 | minor |
| @babel/types | 8.0.4 | 8.1.8 | minor |
| @eslint/css | 1.4.0 | 2.0.1 | major |
| @eslint/markdown | 8.0.3 | 9.1.0 | major |
| @github/copilot-sdk | 1.0.11 | 1.0.34 | patch |
| @lancedb/lancedb | 0.37.1 | 0.42.1 | minor |
| @modelcontextprotocol/client | 2.0.0 | 2.6.0 | minor |
| @modelcontextprotocol/node | 2.0.0 | 2.1.3 | minor |
| @modelcontextprotocol/server | 2.0.0 | 2.6.0 | minor |
| @types/node | 26.3.0 | 26.6.12 | minor |
| @types/sinon | 22.0.0 | 22.0.2 | patch |
| @types/ws | 8.18.1 | 8.18.2 | patch |
| apache-arrow | 18.1.0 | 21.2.0 | major |
| audit-ci | 7.1.0 | 8.1.1 | major |
| axios | 1.19.0 | 1.23.0 | minor |
| better-sqlite3 | 13.0.3 | 13.2.0 | minor |
| chalk | 6.0.0 | 6.0.1 | patch |
| chrome-devtools-mcp | 1.8.0 | 1.17.0 | minor |
| cloudflare | 7.1.0 | 7.5.0 | minor |
| compression | 1.8.1 | 1.8.2 | patch |
| dependency-cruiser | 18.2.0 | 18.9.1 | minor |
| dotenv | 17.4.2 | 18.0.10 | major |
| eslint | 10.9.1 | 10.17.0 | minor |
| eslint-config-prettier | 10.1.8 | 10.2.0 | minor |
| eslint-plugin-n | 18.3.0 | 18.6.0 | minor |
| execa | 10.0.1 | 10.2.1 | minor |
| express | 5.2.1 | 5.3.0 | minor |
| express-rate-limit | 8.6.2 | 8.7.6 | minor |
| ghost-cursor | 1.4.2 | 1.4.4 | patch |
| glob | 13.0.6 | 15.0.15 | major |
| globals | 17.11.0 | 17.15.1 | minor |
| helmet | 8.3.0 | 9.0.0 | major |
| ignore | 7.0.6 | 7.0.18 | patch |
| jose | 6.2.10 | 6.3.1 | minor |
| js-yaml | 5.4.0 | 5.6.1 | minor |
| jscpd | 5.0.16 | 5.4.4 | minor |
| lru-cache | 11.5.2 | 11.6.8 | minor |
| mermaid | 11.17.2 | 13.0.0 | major |
| minimatch | 10.2.6 | 11.0.27 | major |
| node-html-parser | 9.0.1 | 9.0.23 | patch |
| npm | 12.0.2 | 12.2.3 | minor |
| npm-check-updates | 23.1.0 | 23.1.1 | patch |
| openai | 7.5.0 | 7.82.1 | minor |
| oxlint | 1.80.0 | 1.99.0 | minor |
| oxlint-tsgolint | 7.0.2001 | 7.1.2000 | minor |
| p-limit | 7.3.1 | 7.3.3 | patch |
| pino | 10.3.1 | 10.4.0 | minor |
| pino-pretty | 13.1.3 | 13.2.0 | minor |
| pm2 | 7.0.4 | 7.1.4 | minor |
| prettier | 3.9.6 | 3.10.3 | minor |
| prettier-plugin-packagejson | 3.0.2 | 3.1.0 | minor |
| prettier-plugin-sh | 0.19.0 | 0.20.2 | minor |
| proxy-agent | 8.0.2 | 8.0.4 | patch |
| puppeteer | 25.9.0 | 26.3.0 | major |
| puppeteer-core | 25.9.0 | 26.3.0 | major |
| socket.io | 4.8.3 | 4.8.4 | patch |
| socket.io-client | 4.8.3 | 4.8.4 | patch |
| supertest | 7.2.2 | 7.3.2 | minor |
| turndown | 7.2.4 | 7.2.5 | patch |
| typescript | 7.0.2 | 7.1.2 | minor |
| user-agents | 2.1.163 | 2.1.286 | patch |
| uuid | 14.0.2 | 14.0.3 | patch |
| vitest | 4.1.11 | 5.1.2 | major |
| vscode-jsonrpc | 9.0.1 | 10.0.2 | major |
| ws | 8.21.3 | 8.23.4 | minor |
| zod | 4.4.3 | 4.6.7 | minor |

### 10.2 Dashboard

A coluna permitida reflete o intervalo vigente no momento da consulta. Evitar a troca automática de major.

| Pacote | Instalado | Permitido | Mais recente |
| --- | --- | --- | --- |
| @tailwindcss/postcss | 4.3.0 | 4.3.5 | 4.3.5 |
| @tailwindcss/typography | 0.5.19 | 0.5.20 | 0.5.20 |
| @vitejs/plugin-vue | 6.0.7 | 6.1.2 | 6.1.2 |
| autoprefixer | 10.5.0 | 10.7.1 | 10.7.1 |
| axios | 1.19.0 | 1.23.0 | 1.23.0 |
| chart.js | 4.5.1 | 4.6.4 | 4.6.4 |
| component-emitter | 1.3.1 | 1.3.1 | 2.0.0 |
| lucide-vue-next | 0.563.0 | 0.563.0 | 1.0.0 |
| moment | 2.30.1 | 2.31.0 | 2.31.0 |
| pinia | 3.0.4 | 3.0.4 | 4.1.1 |
| postcss | 8.5.26 | 8.5.35 | 8.5.35 |
| rollup-plugin-visualizer | 6.0.11 | 6.0.11 | 7.3.0 |
| socket.io-client | 4.8.3 | 4.8.4 | 4.8.4 |
| tailwind-merge | 3.6.0 | 3.7.3 | 3.7.3 |
| tailwindcss | 4.3.0 | 4.3.5 | 4.3.5 |
| uuid | 13.0.2 | 13.0.2 | 14.0.3 |
| vis-data | 8.0.4 | 8.0.6 | 8.0.6 |
| vis-network | 10.1.0 | 10.3.14 | 10.3.14 |
| vis-timeline | 8.5.1 | 8.8.3 | 8.8.3 |
| vis-util | 6.0.2 | 6.1.0 | 6.1.0 |
| vite | 7.3.5 | 7.3.8 | 8.4.6 |
| vite-plugin-compression2 | 2.5.3 | 2.5.4 | 2.5.4 |
| vue | 3.5.41 | 3.5.48 | 3.5.48 |
| vue-router | 5.2.0 | 5.7.7 | 5.7.7 |
| vue-tsc | 3.3.10 | 3.4.5 | 3.4.5 |
| xss | 1.0.15 | 1.0.17 | 1.0.17 |

**Próximo marco.** Confirmar o catálogo e executar o primeiro lote defensivo com a base de tipagem registrada. Manter a versão do transporte constante até obter um comparativo confiável.

<a id="andamento"></a>

## 11. Execução de 26/12 · Gemini e atualização do ecossistema

- [x] Revalidar o checkout antes de editar. Preservar os dois arquivos locais preexistentes.
- [x] Consultar o registro e atualizar primeiro o npm global do Dev Container de 12.0.2 para 12.2.3. Node 24.15.0 atende à exigência declarada.
- [x] Verificar metadados públicos do emissor, com HTTP 200, registro dinâmico, autorização por código, renovação e S256.
- [x] Criar cópia isolada do HEAD e calcular candidatos na raiz e no dashboard. A primeira resolução foi recusada porque vis-timeline 8.8.3 exige component-emitter ^1.3.0. Manter a última versão compatível nessa faixa enquanto esse contrato existir.
- [x] Validar a resolução conjunta, os módulos nativos e os testes selecionados no workspace.
- [ ] Publicar no processo ativo e verificar a paridade de esquemas conforme 11.6.
- [ ] Conferir pelo próprio Gemini a aprovação, descoberta, leitura, renovação e revogação.

### 11.1 Tutorial do formulário de Apps Conectados personalizados

> Antes do vínculo, confirme que a geração pública exibe a aprovação local descrita na seção 11.8.

No navegador, abra [Gemini](https://gemini.google.com/), Configurações → Apps Conectados → Apps personalizados → Adicionar. Se a opção não aparecer, procure em Inteligência pessoal. Na ajuda consultada, o Google limita o recurso a contas pessoais, maiores de 18, EUA, inglês e histórico ativo. A presença da caixa em português não comprova elegibilidade de uma conta brasileira. A disponibilidade efetiva depende do Google.

| Campo da captura | Valor para o primeiro vínculo |
| --- | --- |
| URL do servidor do MCP | `https://mcp.aurelin.org/mcp` |
| ID do cliente | Deixar em branco |
| Chave secreta do cliente | Deixar em branco |

1. Pode recolher as configurações avançadas. Clique em **Avançar**. O servidor anuncia registro dinâmico (DCR). Não use ID do ChatGPT, credenciais Google Cloud, token do túnel, senha do emissor ou token de acesso nos dois campos.
2. Confirme o domínio na tela de consentimento. Confira o aplicativo, callback e permissões. O perfil geral do servidor inclui escrita e administração. Se quiser somente leitura e o consentimento não permitir reduzir os escopos, cancele. Pedir leitura no prompt não impõe uma restrição técnica.
3. Conclua a autorização no navegador. O código e o verificador PKCE são intercambiados pelo cliente. Não os envie no chat. Depois do retorno ao Gemini, use @ e selecione o aplicativo. Em modo desenvolvedor, inspecione a descoberta e as mensagens de validação.
4. Teste com “Use apenas repo_status e informe a branch e o HEAD”. Compare com git rev-parse HEAD. Depois peça a leitura das primeiras linhas do README e confira a correspondência. Compare a lista oferecida com o catálogo da origem. Não exija um número fixo para todas as versões.
5. Para testar prévia, solicite repo_create_file com dryRun=true para um caminho novo e confirme pelo Git que nada foi criado. Se o cliente propuser gravação efetiva, cancele. Escritas no Gemini podem exigir confirmação manual.
6. Após o vencimento da sessão MCP, repita a leitura e registre eventual novo login. Isso não testa, por si só, um refresh OAuth. Para testar a desvinculação, use Mais detalhes → Desconectar no aplicativo personalizado e confira as conexões da conta Google. Desligar o seletor de uso não necessariamente revoga o vínculo. Refaça o registro se desejar continuar.

#### Diagnóstico por etapa

- **URL recusada ou descoberta interrompida.** Conferir HTTPS sem redirecionamento para HTML, status público e `/.well-known/oauth-authorization-server` na raiz do emissor. A primeira resposta importa. Verificar também `/.well-known/oauth-protected-resource` e a URL anunciada no desafio 401.
- **Solicitação de credenciais persistente.** Verificar o campo registration_endpoint e o resultado de /oauth/register. Métodos atualmente anunciados são none e private_key_jwt. Não há par estático ID/segredo criado para o Gemini. Se o cliente exigir client_secret_basic ou client_secret_post, a compatibilidade com esse fluxo ainda precisa ser implementada separadamente. Não reaproveitar segredos de outros clientes.
- **Callback recusado.** O Google documenta os hosts oauth-redirect.googleusercontent.com, oauth-redirect-sandbox.googleusercontent.com e oauth-redirect-test.googleusercontent.com com caminhos /r/ e /a/. Nosso DCR aceita HTTPS e confere a URI registrada na autorização. Não registrar curingas, não atribuir confiança por nome e não enfraquecer a correspondência exata.
- **Falha após consentimento.** Conferir método de autenticação escolhido, PKCE S256, recurso e escopos. Registrar apenas hora, estágio, código HTTP e erro sanitizado. Nunca copiar URL de retorno completa, cabeçalhos ou resposta de tokens.
- **Conecta mas não lista ou executa.** Verificar Streamable HTTP, versão negociada, identificação de sessão, paginação, schema das ferramentas e rejeições em modo desenvolvedor. Conferir individualmente quais operações foram aceitas. Um 401 anônimo esperado não valida essas etapas.
- **Renovação.** O Google descreve reutilização do refresh token para Persistent Linking. O emissor atual tem política de rotação. Não alterar a política de outros clientes nem declarar suporte a Persistent Linking sem validação de um perfil próprio. Confirmar revogação e reconexão reais pelo cliente.

Fontes do Google consultadas em 26/12/2026 · [Ajuda do Gemini](https://support.google.com/gemini/answer/17209137?hl=en) · [OAuth e DCR](https://developers.google.com/connected-apps/mcp/oauth) · [Pré-requisitos da plataforma](https://developers.google.com/connected-apps/gpc/prerequisites). Publicação no catálogo do Google e vínculo privado por URL são processos distintos.

### 11.2 Integração em validação isolada

- [x] Reproduzir na origem pública o preflight OPTIONS com Origin https://gemini.google.com antes da mudança. Resposta 403 sem Access-Control-Allow-Origin. A origem estava ausente dos padrões. Um cliente servidor a servidor pode omitir Origin, portanto a reprodução não prova que o Google sempre faça preflight.
- [x] Preparar origem exata, exemplos, perfil local `mcp_connection_readiness(view="profile", client="gemini")` e testes de DCR, PKCE, persistência em reinício lógico, refresh rotativo e revogação com callbacks Google simulados. Não adicionar domínios Google genéricos nem clientes privilegiados.
- [x] Exercitar o conjunto com Git na cópia isolada. Oito arquivos com 147 testes passaram, incluindo as novas variantes. As três falhas iniciais de operações Git na cópia criada por git archive não se repetiram com um clone real. Compilação estrita do recorte de Copilot passou após adaptar Babel, Cloudflare, minimatch e opções do Copilot SDK.
- [x] Testar o build do dashboard com Vite 8 e a importação dos módulos nativos. A resolução limpa levou o audit a zero críticos e altos, 12 entradas totais, 2 em produção. Ainda há ajuste em análise para PM2 e uma incompatibilidade entre o wrapper vue-tsc e TypeScript 7.
- [ ] Validar a árvore instalada no workspace ativo e repetir controles em processo atualizado. Ao configurar COPILOT_MCP_ALLOWED_ORIGINS explicitamente, acrescentar a origem Gemini às já existentes. A variável substitui os padrões.

### 11.3 Segurança do vínculo e critérios para publicação

**Prioridade imediata, inclusive para o serviço existente.** A descoberta pública do emissor respondeu HTTP 200 com registro dinâmico, PKCE S256 e métodos none e private_key_jwt. O formulário não precisa de segredo estático nesse fluxo. A validação de código e de URI pelo emissor interno não identifica sozinha o dono do workspace. O fluxo de `handleAuthorize` em `src/copilot/mcp/auth/issuer/dev-oauth.js` e o conjunto padrão de escopos precisam ser revistos em conjunto. Não houve tentativa externa de obter tokens, nem confirmação de exposição efetiva por trás da borda.

- [ ] Conferir com o administrador a política vigente e os registros de concessões, clientes e revogações. Se a autorização estiver pública sem verificação de identidade, restringir a emissão imediatamente e revisar concessões desconhecidas. Preservar evidências sanitizadas.
- [ ] Exigir identidade do proprietário e consentimento explícito por cliente, URI e escopos antes da emissão. Preferir emissor com autenticação de usuário. Se usar [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) como camada adicional, proteger a rota interativa `/oauth/authorize`, restringir a identidade e exigir MFA. Verificar também caminhos alternativos de origem. Não introduzir desafios HTML nos endpoints de máquina. Access sozinho não fornece consentimento por cliente.
- [x] Substituir a política provisória pela decisão de autorização integral após consentimento descrita na seção 11.8.
- [ ] Depois de satisfazer os requisitos, executar `npm run mcp:stateful:restart-ready` no Dev Container. Só com validações verdes e acesso local de contingência, executar `npm run mcp:stateful:restart` e `npm run copilot:mcp:cloudflare:smoke:refresh`. Conferir descoberta, recusa a anônimos no MCP e OPTIONS de Gemini com origem exata. Rejeitar origens alheias. Conferir se a configuração local explícita substituiu os padrões.
- [ ] Executar 11.1 com a conta elegível. Conferir consentimento, listagem, leitura de repo_status, rejeição de escrita fora de escopo, renovação, desvinculação, token revogado e reconexão. Não anunciar compatibilidade integral enquanto faltarem essas provas.

### 11.4 Aplicação no Dev Container

- [x] Atualizar primeiro o npm para 12.2.3 no container com Node 24.15.0. Alinhar manifesto, Volta, Dockerfile e preparação de CI. Executar resolução e instalação limpa em cópia isolada. Manter TypeScript 7.1.2 na raiz e em Copilot.
- [x] Aplicar o patch verificado de 32 arquivos e trocar os dois diretórios de dependências por renomeação com cópia anterior preservada. Atualizar integração de Babel, SDK, Zod, regras Cloudflare, Vitest e o contrato de glob via picomatch. Testar carregamento de node-pty e better-sqlite3 com SQLite 3.54.1.
- [x] Corrigir dependência direta omitida de WorkflowEditor.vue. A cópia aninhada encontrava cytoscape na antiga instalação do diretório pai. Na árvore ativa limpa o erro TS2307 e quatro TS7006 desapareceram após declarar cytoscape 3.35.1 no dashboard. npm ls --all e typecheck:dashboard passaram.
- [x] Conservar duas exceções verificáveis em npm outdated. O dashboard depende de component-emitter 1.3.1 pela restrição ^1.3 de vis-timeline, e de TypeScript 6.0.3 para vue-tsc 3.4.5, que rejeitou TS7 por peer e falhou ao carregar a API. Remover essa exceção quando vue-tsc admitir TS7 e passar na verificação de templates. Não usar force nem legacy-peer-deps.

### 11.5 Resultados no workspace e reversão

- [x] Atualizar 66 faixas diretas na raiz e 27 no dashboard, além das novas declarações de picomatch, seus tipos, cytoscape e compilador isolado do dashboard. Manter semver de PM2 na versão corrigida. Após a última alteração, npm ci --dry-run indicou árvore atualizada. npm audit --package-lock-only --omit=dev registrou **0** alertas. Incluindo desenvolvimento, restam 7 moderados e 3 baixos, sem críticos ou altos.
- [x] Aprovar typecheck estrito de src/copilot, typecheck do dashboard e build com Vite 8 em diretório isolado. Testar 219 casos em 8 arquivos e 21 suítes, todos aprovados em 30,9 s. Relatório em `artifacts/test-runs/copilot/2026-12-26T19-51-49-892Z/summary.md`.
- [x] Isolar o timeout do teste de reabertura do Model Gateway. O mesmo conjunto de quatro casos passou em tmpfs em 29 ms de testes. No disco, alinhar apenas a criação da fixture aos pragmas WAL e synchronous NORMAL da aplicação. Manter reabertura, observador, asserções e limite de 15 s. Repetir no disco com sucesso. Não generalizar o resultado para a latência real de produção.
- [x] Corrigir três scripts que usavam typescript/unstable/sync, removido da superfície de exports de 7.1.2. Usar typescript/sync. Executar a verificação da base TypeScript. Falha transitória MCP -32603 em chamadas simultâneas durante validação ampla. A descoberta externa foi conferida pelo navegador e as ferramentas voltaram a responder. Sem evento de OOM no cgroup. Causa ainda indeterminada.
- [ ] Reavaliar os alertas de desenvolvimento nas cadeias de @eslint/markdown, @tailwindcss/typography, c8 e nodemon. Separar migrações de pacotes descontinuados, em especial @github/copilot-sdk. Conferir sessões reais do SDK e a opção de CLI --remote antes de depender do comportamento remoto.
- [ ] Revalidar após reconstrução da imagem, conferir inventário publicado de ferramentas e concluir a seção 11.3. Nenhum restart deliberado, mudança de política Cloudflare, commit ou push nesta rodada.

**Reversão local.** A pasta ignorada `.cache/aurelin-update.7OZaoD/previous` preserva node_modules da raiz e de src/dashboard-ui nos caminhos correspondentes. Não limpar o cache antes de concluir. O arquivo `.cache/aurelin-update.7OZaoD/current.patch` contém as mudanças rastreadas desta rodada, excluindo settings.json e os documentos locais. Para reverter, pausar consumidores pela sessão local, preservar mudanças posteriores, rodar `git apply --reverse --check .cache/aurelin-update.7OZaoD/current.patch` e só aplicar o reverso se continuar íntegro. Mover as árvores atuais para uma pasta separada antes de recolocar as antigas. Caso necessário, restaurar npm global 12.0.2 separadamente. Validar os módulos nativos, npm ls e o perfil do conector antes de voltar a servir.

### 11.6 Retomada à noite · estado após a verificação pública

**Decisão operacional.** Manter o acesso local de contingência. Não vincular o Gemini, reiniciar automaticamente nem certificar a geração ativa. O conector respondeu a comandos de leitura e escrita. A verificação completa falhou por divergência de contratos.

| Controle | Evidência mais recente |
| --- | --- |
| Túnel | Permanente nomeado, QUIC. A última verificação estava vencida em 252 minutos de idade quando a consulta foi feita. |
| Saúde e OAuth | Saúde e metadados HTTP 200. Desafio anônimo 401 aceito. Verificação autenticada de saúde e assinatura moderna HTTP 200. |
| Catálogo do servidor | 88 nomes locais e 88 remotos. Sem ausências ou nomes extras. Apenas 79 de 88 definições coincidiram pelo critério tool-wire-sha256-v1. |
| Host desta conversa | 84 ferramentas expostas. O número é uma medida distinta da paridade servidor/registro local. Identificar eventual filtragem no host depois de estabilizar o servidor. |
| Estado após o smoke | `npm run copilot:mcp:cloudflare:smoke:refresh` saiu com código 1. O runtime passou de degraded para failed por Last Cloudflare smoke failed. O indicador de deriva de fontes reportou zero caminhos. Ele não detectou a diferença de contratos. |

As nove diferenças foram em `git_branch_info`, `git_diff`, `git_log`, `git_status`, `mcp_client_latency_evidence`, `mcp_connection_readiness`, `terminal_exec`, `terminal_session_control` e `terminal_session_read`. Há mudança deliberada no perfil Gemini. Atribuir as outras oito somente ao processo antigo seria prematuro. Comparar descrições, esquemas e serialização sob as mesmas versões do SDK e das dependências, inclusive depois de uma partida isolada. O resumo sanitizado está em `.cache/smoke26resume.log`. Não copiar tokens para o relatório.

- [x] Migrar scripts de análise para a API pública typescript/sync com createSnapshot, getConfiguredProject e getRootFileNames. O diagnóstico real do projeto strict.workspace-root completou sem erros. A verificação da base TypeScript passou.
- [x] Recuperar o resultado da execução interrompida, 219/219 testes selecionados em 24,1 s. Completar os campos de integridade da fixture do índice v11 e repetir o arquivo de ferramentas, 75/75 em 16,4 s. Esses resultados se sobrepõem.
- [x] Conferir ESLint e Prettier dos JS/MJS modificados e git diff --check. A declaração global é ignorada pelo ESLint. O patch de reversão atualizado contém 37 arquivos rastreados e passou em git apply --reverse --check. SHA-256 `f5c786e91d9430689b7717aeb7945a9613a0d808c6096f22b84c2bcf79150a42`. Preservados os ajustes pessoais do VS Code e a reauditoria de agosto.
- [ ] Resolver os 424 diagnósticos globais restantes de `npm run typecheck:strict:all` em `.cache/actual26e.log`, sendo 142 em scripts e 282 em testes. Nenhum dos arquivos alterados apareceu na lista final de erros. Há 258 TS4111. Priorizar a validação das estruturas lidas de JSON e as matrizes de opções. Comparar com a linha de base antes de atribuir causas.
- [ ] Concluir 11.3 e repetir o smoke exigindo 88/88 enquanto o inventário permanecer igual. Não desabilitar a comparação para obter aprovação. Se a discrepância persistir, registrar o diff de campos antes de atualizar o catálogo no cliente. Verificar novamente o acesso do ChatGPT e o preflight Gemini após implantação.

### 11.7 Fronteiras, escopos de autorização e paridade local

Consulte o [mapa arquitetural do workspace e das fronteiras do Copilot](WORKSPACE_MAPA_ARQUITETURAL_FRONTEIRAS_COPILOT_MCP_2026-12-26.md) antes de prosseguir. Esta etapa alterou somente o emissor e o perfil em src/copilot/mcp, três testes em tests/unit/copilot/mcp e a documentação do Copilot. As mudanças da rodada de atualização compartilhada continuam na árvore e estão discriminadas nas seções anteriores. O servidor do produto, dashboard, scripts globais, npm e políticas da borda permaneceram intocados nesta etapa.

#### Diagnóstico do conjunto de nove contratos

- [x] Analisar por AST 2.298 fontes rastreados em src. Identificar os dois imports literais do servidor do produto para o Copilot e os três carregamentos computados internos. Conferir SDK, aliases, grafo, extinção de core no Copilot, proprietários e superfície MCP. Os seis verificadores passaram.
- [x] Reproduzir em processos isolados as diferenças de oito descritores ao variar somente Zod 4.6.7/4.4.3. Variar apenas os pacotes MCP não alterou descritores. Os módulos de conexão de HEAD explicam o nono nome com a mudança de perfil do Gemini. A impressão digital cobre a descrição completa e os schemas.
- [x] Reforçar test_mcp_oauth_modern_2026_shadow.spec.js. Comparar todos os descritores recebidos pelo cliente HTTP autenticado com a projeção canônica do mesmo perfil. Paridade **88/88 em loopback**, sem alterar o algoritmo de comparação. Dois casos passaram após acrescentar a asserção.
- [ ] Confirmar a versão carregada no serviço público. Última medição externa **79/88**, anterior à publicação das mudanças. Revalidar em nova geração somente após o controle de autorização e a preparação de reinício. A prova local não substitui o smoke externo.

#### Autorização e vínculo

- [x] Corrigir a concessão implícita de todos os escopos quando scope vinha ausente ou em branco. A normalização de autorização direta e PAR agora usa apenas repo:read se suportado. A renovação rejeita registro sem escopo válido. Foram provados em loopback os casos de autorização direta com omissão, espaços e pedido amplo explícito, inclusive a manutenção do escopo após reabertura e rotação. A alteração não reescreve permissões já concedidas.
- [x] Acrescentar ao perfil do Gemini ownerConsentVerified=false e aviso explícito antes do preenchimento. O perfil é apenas local. Não comprova consentimento.
- [ ] **Pendente prioritário.** Garantir identidade do proprietário e consentimento por cliente antes de emitir o código. Um pedido explícito ainda pode solicitar administração. O conjunto de permissões anunciado pelo desafio inicial continua separado da concessão por omissão. Não concluir o vínculo nem tomar o teste de ampla autonomia como evidência de segurança do emissor público.
- [ ] Testar separadamente PAR com scope ausente, armazenamento de renovação com valor inválido e os casos negativos de consentimento antes de promover. Revisar a compatibilidade do fluxo sintético de smoke com a exigência de identidade sem criar exceção pública para o verificador.

#### Evidências finais e reversão

- [x] O primeiro conjunto teve uma falha no cenário CIMD, com quatro sondagens dependentes em erro. A repetição isolada passou 17/17 e o mesmo conjunto completo passou 113/113 em 7 arquivos e 24 s. Nenhuma ampliação de timeout. Causa da intermitência em aberto. A comparação reforçada de loopback foi verificada posteriormente no próprio arquivo.
- [x] Contratos de arquitetura 264/264, typecheck:strict:src.copilot sem erros, ESLint e Prettier dos cinco JS da etapa aprovados. Sem erros apontando para os arquivos modificados na última execução global.
- [ ] Restam **422 diagnósticos globais**, 142 em scripts, 279 em testes unitários do Copilot e 1 em teste legado externo. O resultado global saiu com código 2. O relatório desta rodada está em `.cache/limits26.TSSGaO/global.log`. Conservar a separação por autoridade na próxima correção.
- [x] Regerar o patch local da seção 11.5 para os 39 arquivos rastreados da campanha e conferir a aplicação reversa em modo de verificação. A impressão atual de `.cache/aurelin-update.7OZaoD/current.patch` é `5749ffc50da537e628b859d7bfe67ca0965b1b979fa2dd3fe7acdb51872bb872`. A cópia da versão anterior está em `.cache/limits26.TSSGaO/previous.patch`. Os documentos não rastreados e settings.json ficam fora do patch. Nenhum commit, push ou reinício nesta etapa.

### 11.8 Autorização integral por omissão e confirmação no Dev Container

Esta decisão substitui a política provisória de leitura das seções 11.3 e 11.7. No emissor HTTPS embutido, o registro dinâmico identifica o cliente. Cada nova autorização exige também uma prova local de posse da chave do workspace. A confirmação atesta acesso à chave, sem identificar uma conta Google. Qualquer operador com terminal irrestrito no mesmo contêiner pode produzi-la. A confiança concedida a esses operadores abrange todo o ambiente.

- [x] Com escopo ausente ou em branco, oferecer todos os escopos de repositório configurados. O perfil padrão inclui leitura, escrita, validação e administração. A solicitação explícita de um subconjunto continua limitada. Não incluir implicitamente escopos de identidade.
- [x] Exibir cliente, retorno, recurso e permissões antes do código. O pedido direto ou PAR fica armazenado no processo por até cinco minutos. O POST de mesma origem só pode confirmar ou recusar a solicitação original. A confirmação é consumida uma vez. A exceção de desenvolvimento HTTP se restringe ao emissor de loopback e não deve ser publicada.
- [x] Renovar apenas permissões válidas já gravadas. Vínculos antigos não recebem ampliação automática. A implantação preserva os tokens anteriores. Revise e revogue vínculos desconhecidos separadamente.
- [x] Validar TypeScript estrito do Copilot, lint, documentação, arquitetura e 822 testes MCP. Comparar os 88 contratos via cliente autenticado em instância isolada com SQLite em memória. Confirmar DCR, PAR, CIMD e compatibilidade legada. A simulação usa transporte local e não comprova a disponibilidade no Google.
- [ ] Concluir o vínculo na conta do Gemini e conferir a descoberta, repo_status, renovação e desvinculação pelo próprio cliente.

Para conectar, use a tabela da seção 11.1. Confira o domínio do emissor e o retorno do Google. Na raiz do Dev Container, execute o comando exibido pela página de autorização. Cole o resultado somente nessa página e escolha **Autorizar**. Não copie a chave local nem a resposta para o chat. Para reconectar o ChatGPT use o mesmo procedimento, conferindo o retorno do ChatGPT.

Em uma instalação nova, gere uma vez a chave local conforme o README do MCP. O teste canônico da Cloudflare usa essa mesma prova exclusivamente para seu próprio desafio PKCE no emissor HTTPS configurado. A CLI de diagnóstico OAuth aceita a opção explícita `--approve-owner`. A validação não dispensa a confirmação de clientes externos.

#### Verificação pública de 26/12, 21h02 BRT

- [x] Reinício QUIC concluído com código zero. Saúde, descoberta e leitura autenticada passaram. O desafio anônimo retornou 401 e a comparação autenticada passou de 79 para 88 contratos coincidentes em 88.
- [x] Preflight da origem do Gemini em /mcp e /oauth/register com HTTP 204 e origem exata reconhecida. Cliente de teste no endpoint público com retorno Google simulado, sem navegar ao Google. Registro 201, aprovação local exigida antes do redirecionamento, quatro escopos por omissão, rotação e revogação bem-sucedidas. A tentativa de renovar após revogação recebeu HTTP 400. O registro de teste fica sujeito ao TTL do cadastro.
- [x] Manter a dependência picomatch restrita ao compilador diagnóstico do scanner. A superfície de produção usa minimatch 11. Contratos de custo e arquitetura aprovados.
- [ ] A confirmação no aplicativo Gemini permanece separada. O teste sintético não verifica elegibilidade regional, interface da conta, catálogo efetivamente exibido pelo Google ou limites de execução do cliente.

### 11.9 Estado opaco do Gemini e envio do formulário

Em 26/12 o navegador chegou à autorização com um cadastro dinâmico Google e recebeu erro de validação de state. A captura não revela o comprimento nem o conteúdo. Reproduzimos o erro anterior com 513 caracteres. A primeira simulação de 40 caracteres não cobria essa condição.

- [x] Aceitar até 12 KiB após codificação de state na autorização e no PAR. Limitar a URL de autorização a 16 KiB, mantendo o limite de 4 KiB nas demais rotas. Recusar controles, duplicação e excesso sem devolver código.
- [x] Corrigir o envio da confirmação. Chromium com no-referrer enviava origem nula. Com strict-origin envia somente a origem, sem parâmetros de consulta. O servidor continua exigindo a origem configurada e a confirmação de uso único.
- [x] Aprovar 24 testes focados, TypeScript estrito do Copilot, ESLint e Prettier nos arquivos alterados. Reiniciar o serviço QUIC e confirmar paridade pública de 88/88.
- [x] Usar Chromium no endpoint HTTPS publicado com DCR de teste, PKCE, resource explícito, retorno Google simulado e 8.167 caracteres de estado. Interceptar o retorno antes de navegar ao Google, comparar o estado integral, trocar o código, renovar e revogar. A renovação posterior falhou como esperado.
- [ ] Iniciar nova tentativa na interface real do Gemini. Não reutilizar URLs de autorização nem compartilhar state, códigos ou tokens.
