# Mapa do workspace e fronteiras do Copilot

26/12/2026 · Referência de manutenção · HEAD a797d37809f3a15846bad9407b8bcd3df41ecb02 com alterações locais

**Decisão de escopo.** Manter a evolução do conector dentro de `src/copilot/mcp`. Uma exceção de integração deve identificar o processo consumidor, o contrato cruzado e a prova de necessidade. O fato de o conector operar sobre todo o repositório não torna os módulos desse repositório parte da implementação MCP.

[Índice do runtime](INDEX.md) · [Roadmap operacional](WORKSPACE_RETOMADA_AURELIN_4_MCP_CLOUDFLARE_DIAGNOSTICO_ATUALIZACOES_ROADMAP_2026-12-26.md) · [Visão do produto](../../../DOCUMENTAÇÃO/ARQUITETURA/ARCHITECTURE.md)

## Índice

1. [Processos e responsabilidades](#processos)
2. [Dependências observadas](#dependencias)
3. [Estrutura interna e propriedade](#interno)
4. [Configuração, dados e confiança](#dados)
5. [Experimento de compatibilidade](#experimento)
6. [Validação e manutenção](#validacao)

<a id="processos"></a>

## 1. Processos e responsabilidades

| Unidade | Entrada ou autoridade | Responsabilidade | Validação pertinente |
| --- | --- | --- | --- |
| Produto principal | npm start → index.js → #main → src/main.js | Core, NERV, kernel, orquestração, agentes, missões, driver e infraestrutura do produto | Testes dos módulos do produto afetados |
| API e interface do produto | src/server e src/dashboard-ui | HTTP, controladores, supervisão e UI Vue | Testes de rota, typecheck:dashboard e build do workspace Vue quando tocado |
| Copilot local | npm run terminal:llm-b → src/copilot/terminal/bootstrap.js → boot/runtime-bootstrap.js | Sessões SDK, agente persistente, eventos, terminal, visualização e servidor próprio | typecheck:strict:src.copilot e testes do domínio |
| Servidor de ferramentas | src/copilot/mcp/cli/index.js | Transporte HTTP ou stdio, execução de ferramentas, autorização e ciclo de vida MCP | Testes de protocolo, registro, contratos e políticas |
| Operação pública | npm run mcp:stateful:up → mcp/scripts/stateful-env.js → copilot:mcp:quic:up → mcp/composition/cloudflare-cli/cli.js | Composição do serviço, origem e túnel permanente | Saúde da origem, metadados, desafio, catálogo autenticado e assinatura |
| Automação e validação | scripts, config/architecture, config/typing, tests, .github | Verificar propriedades dos processos e organizar implantações | Separar o domínio verificado do local onde fica o verificador |

O Dev Container contém a árvore de trabalho e a resolução de dependências usada pelo processo Node. Windows, WSL2, Docker, extensão do VS Code, processo Node e Cloudflare têm ciclos de vida distintos. Atualizar o npm no container não atualiza o host. Trocar node_modules não substitui os módulos ESM já carregados em um processo em execução. Reconectar uma aplicação cliente não reinicia a origem.

O pacote da raiz declara somente `src/dashboard-ui` como workspace npm. O Copilot tem autonomia arquitetural, mas usa o manifesto e o lockfile da raiz. Dos 374 aliases declarados na raiz, 353 começam com `#copilot`. O compilador do dashboard isolado para vue-tsc não define a política de compilação do Copilot. O TS 7.1.2 da raiz é a referência desta revisão.

<a id="dependencias"></a>

## 2. Dependências observadas

Foi feita análise sintática com @babel/parser sobre os caminhos rastreados por Git em src, lendo o conteúdo da árvore de trabalho. A amostra cobre JS, MJS, CJS, TS e variantes JSX/TSX, exclui declarações .d.ts e não interpreta templates Vue. Foram analisados 2.298 arquivos, 1.994 em Copilot, sem falha de parsing. Foram examinados imports, reexports, import() e require() com literal. Resolução de aliases via Node e normalização dos caminhos relativos. Os 43 arquivos Vue tiveram busca textual complementar por referências diretas ao Copilot.

| Consumidor | Provedor | Consequência |
| --- | --- | --- |
| src/server/api/controllers/health.js | #copilot/boot/application-events | Import estático. A carga do módulo cria o barramento do processo e registra finalização. O estado observado pertence a esse processo. |
| src/server/api/copilot-hub-router.js | #copilot/conversation-hub | Import sob demanda. O valor textual false em COPILOT_SDK_ENABLED desativa esse caminho. A existência do arquivo não comprova que o roteador esteja montado. |

Nenhum import local literal saindo de src/copilot para outro domínio de src foi encontrado. Nos demais módulos de src, somente as duas arestas acima entraram no Copilot. Em processos separados, uma instância em memória do barramento não é uma leitura remota da outra. Evitar interpretar o endpoint de saúde do produto como prova de saúde do MCP.

**Limites da evidência.** Há três carregamentos computados em Copilot, em config/system-prompt/live-loader.js, observability/otel.js e plugins/plugin-registry.js. A inspeção não resolve todos os valores possíveis de configuração, plugins, processos filhos, scripts operacionais, artefatos ignorados, RPC, arquivos ou bancos compartilhados. O adaptador bridges/nerv-event-bus-adapter.js recebe o barramento por injeção. O grafo de imports sozinho não prova ausência de comunicação. As menções históricas a agent.js e nerv-bridge.js na arquitetura geral não correspondem a esses caminhos na raiz atual do Copilot.

<a id="interno"></a>

## 3. Estrutura interna e propriedade

| Em src/copilot | Papel e fronteira |
| --- | --- |
| boot, runtime, runtime-wiring.js | Construção do processo, configuração e descarte. Evitar inicialização implícita em módulos utilitários. |
| sdk, event-handlers, events, agent | Concentrar o SDK em sdk. Traduzir eventos antes de distribuí-los. O agente do produto em src/agent tem outro ciclo de vida. |
| config, hooks, plugins, tools | Configuração do agente, extensões e ferramentas do SDK. A lista de ferramentas MCP possui registro próprio. |
| conversation-hub, channel, dialog, server, terminal, presentation | Sessões, interação e projeções do runtime local. Separar da API em src/server e de sua interface Vue. |
| model-gateway | Catálogo e escolha de modelos, bindings, elegibilidade e persistência. Distinguir de src/inference_gateway. |
| infra | I/O, cache, SQLite, índices, locks e primitivas do Copilot. Consumir a API pública do domínio. Não importar src/infra por analogia de nomes. |
| audit, observability, bridges | Evidências, métricas, adaptadores e limites de integração. |
| mcp | Servidor e plano de controle do workspace. O conector pode ler o produto como dados sem importar o runtime do produto. |

No MCP, composition/process-config e composition/process-host montam as dependências. adapters/http aplica políticas de transporte. auth/issuer emite credenciais no modo de desenvolvimento. auth/resource-server valida o acesso. registry compõe a superfície. protocol/catalog calcula as impressões digitais. tools contém as operações. connection produz os perfis e diagnósticos. cloudflare e composition/cloudflare-cli cuidam do túnel. diagnostics/oauth-smoke compara o resultado observado com a referência local.

Os manifestos em config/architecture registram 70 proprietários MCP, 25 entradas de escopo de estado e 15 imports dinâmicos literais no grafo MCP. O verificador encontrou 230 dependências diretas entre proprietários, sem divergências declaradas ou componentes cíclicos. A verificação da superfície registrou 83 aliases públicos e 46 de teste, sem violações. Esses números não representam a contagem de ferramentas. Um novo consumidor entre domínios deve passar pela API pública declarada. Exports de teste ficam nos testes.

<a id="dados"></a>

## 4. Configuração, dados e confiança

- **Arquivos e bancos.** Cada processo deve construir seus próprios serviços por meio da composição canônica. Usar os adaptadores e concessões de I/O de Copilot. Não tratar um banco de catálogo do Model Gateway como banco de missões do produto. Não abrir credenciais ou bancos reais para reproduzir falhas de teste.
- **Identidade.** O registro dinâmico identifica uma aplicação. O consentimento deve associar o proprietário autenticado àquela aplicação, retorno e conjunto de permissões. O mecanismo de desafio inicial em auth/resource-server/service.js anuncia escopos para o cliente. Separá-lo da concessão pelo emissor e da autorização de uma chamada de ferramenta.
- **Transporte.** O túnel nomeado usa QUIC na conexão com a rede Cloudflare. A configuração de origem usa HTTP/2 sobre TLS em loopback. O URL público do MCP é `https://mcp.aurelin.org/mcp`. A origem HTTP do navegador, URI de retorno OAuth e recurso protegido são controles diferentes. Autorizar uma origem CORS não comprova identidade.
- **Exposição.** As definições de ferramentas podem estar disponíveis em memória mesmo se o cliente filtrar parte delas. Distinguir registro local, projeção publicada por tools/list, lista oferecida ao host e permissões do usuário autenticado. Uma resposta HTTP 200 não prova equivalência de contrato.
- **Segurança da retomada.** O emissor local é descrito no fonte como desenvolvimento. Para uso público, exigir comprovação da autenticação do proprietário e consentimento por cliente. O perfil do Gemini é orientação de preenchimento, sem teste de identidade. Não conceder um novo vínculo público até concluir a seção 11.3 do roadmap.

Quando scope é omitido ou em branco em uma nova autorização local, a alteração desta rodada restringe a concessão a repo:read se suportado. Um registro de renovação sem escopo válido deve falhar. Escopos expressamente solicitados continuam sujeitos ao fluxo já existente. A mudança isolada não limita pedidos explícitos de administração nem revoga concessões anteriores. Ver [RFC 6749 §3.3](https://www.rfc-editor.org/rfc/rfc6749#section-3.3) e [RFC 9700 §2.3](https://www.rfc-editor.org/rfc/rfc9700#section-2.3).

<a id="experimento"></a>

## 5. Experimento de compatibilidade

A última comparação pública encontrou os mesmos 88 nomes e somente 79 descritores idênticos. Para separar efeitos, processos Node descartáveis carregaram a API pública do registro e calcularam buildMcpToolWireDescriptorSnapshot(getCanonicalMcpTools()). A referência usou a árvore instalada. Cada variante mudou a resolução de pacotes só naquele processo ou leu de HEAD os três módulos de conexão. As comparações por nome incluem descrição e esquemas completos. Nenhum serviço precisou reiniciar.

| Variação em relação à árvore atual | Descritores alterados | Evidência |
| --- | ---: | --- |
| Apenas Zod 4.6.7 → 4.4.3 | 8 | Forma de representar tipos alternativos e padrão de data |
| Apenas pacotes @modelcontextprotocol da árvore anterior, server 2.6.0 → 2.0.0 | 0 | Mesmo catálogo neste ensaio |
| Apenas módulos de conexão em HEAD | 1 | Descrição e enum client de mcp_connection_readiness |
| Três variações juntas | 9 | Exatamente o conjunto de nomes divergentes no smoke |

Exemplos de campos que mudaram no ensaio com Zod

| Ferramentas | Caminhos relativos ao schema |
| --- | --- |
| git_status, git_diff, git_log, git_branch_info | Saída branch.oid, path, base e upstream, respectivamente |
| terminal_exec, terminal_session_control | Entrada env.additionalProperties |
| terminal_session_read | Saída sessionId |
| mcp_client_latency_evidence | Entrada observedAt.pattern |

A reprodução confirma causas locais suficientes para alterar os mesmos nove nomes. Ela não prova a versão exata residente no servidor. Não estabelecer equivalência semântica apenas pela aparência de type e anyOf, sobretudo quanto ao padrão de data. Preservar a comparação estrita. Um processo atualizado e uma nova captura autenticada ainda são necessários para confirmar a paridade pública. Não rebaixar Zod nem modificar a impressão digital para silenciar a diferença.

<a id="validacao"></a>

## 6. Validação e manutenção

### Roteiro para uma nova sessão

1. Usar o terminal do Dev Container na raiz. Conferir git status -sb e git rev-parse HEAD. Separar mudanças pessoais, documentação e código do ciclo atual.
2. Identificar o processo que apresenta o defeito e a API que ele consome. Consultar os READMEs do domínio e o código que efetivamente faz o boot. Verificar as regras de config/architecture antes de criar novos imports.
3. Comparar os contratos com o processo local em isolamento. Reproduzir falhas de credenciais apenas com diretório temporário e loopback. Não copiar segredos, URLs de autorização com parâmetros ou conteúdo de bancos para o diagnóstico.
4. Executar os verificadores do domínio. Confirmar de forma independente a saúde do servidor, do túnel e do cliente. Um validador global pode incluir arquivos externos ao runtime que passou em seu próprio projeto strict.
5. Para uma mudança compartilhada de pacote, testar instalação limpa isolada, módulos nativos e consumidores externos necessários. Separar no relato as alterações do produto das mudanças do conector.
6. Antes de implantar, verificar o critério de reinício do repositório e o acesso local de contingência. Nunca usar o próprio conector como único caminho de recuperação. Após publicar, validar o catálogo antes de atualizar os clientes.

### Comandos de leitura e validação por domínio

```bash
git status -sb
git rev-parse HEAD
npm run -s check:copilot:boundary
npm run -s check:copilot:dependency-graph
npm run -s check:copilot:package-imports
npm run -s check:copilot:core-extinction
npm run -s copilot:mcp:owner-governance:check
npm run -s copilot:mcp:surface-governance:check
npm run -s typecheck:strict:src.copilot
node scripts/ci/run-vitest-copilot.mjs tests/unit/copilot/mcp/test_mcp_connection_profile.spec.js
```

Os seis primeiros comandos npm passaram no levantamento anterior às edições. O projeto strict de src/copilot inclui o código sob esse diretório. O projeto strict.tests.unit inclui todos os testes unitários e declarações globais. A contagem de 424 erros do relatório anterior inclui 142 em scripts, 281 em testes unitários de Copilot e um em tests/legacy/node. Distinguir localização de responsabilidade. Scripts de governança externos podem validar Copilot sem integrar o seu runtime.

### Quando ampliar o escopo

| Situação | Próxima verificação |
| --- | --- |
| Mudança em SDK, OAuth ou registro | Suíte local específica, tipagem de Copilot, ciclo de autorização, renovação e revogação, comparação dos descritores |
| Mudança em contrato consumido pelo servidor principal | Testes dos dois lados da integração e verificação do ciclo de vida de cada processo |
| Mudança em pacote da raiz ou em declarações compartilhadas | npm ls, auditoria de dependências, compilação e testes dos consumidores impactados |
| Mudança no dashboard | typecheck:dashboard, build e testes Vue próprios |
| Proposta de atualização geral ou publicação | Verificações globais, preservação das mudanças do operador e plano de reversão separado por camada |

A dívida residual de tipagem deve ser trabalhada por contrato. Começar pelos testes de opções MCP e pelos modelos lidos de JSON. Tratar separadamente a automação de outras áreas. Não desativar noPropertyAccessFromIndexSignature, não introduzir supressões e não modificar o produto para satisfazer uma fixture de teste.
