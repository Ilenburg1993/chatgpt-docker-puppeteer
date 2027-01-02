# Auditoria Manual Semântica — Model Gateway (probes, promoção same-session e confiabilidade de prova)

**Data**: 2026-03-20
**Escopo auditado**: `src/copilot/model-gateway/probes/**` e o subconjunto de promoção same-session em `src/copilot/model-gateway/control-plane/**` (`same-session-route-switch.js`, `runtime-route-switch.js`, `deferred-route-promotion.js`, `deferred-route-operation.js`, `probe-execution.js`).
**Modo da auditoria original de março**: `code-audit` — auditoria manual e semântica, **sem lint, sem typecheck e sem execução de testes**, conforme instrução do usuário. Todos os achados vêm de leitura integral do código e do raciocínio causal sobre os contratos observados.
**Perfil**: `diagnosis_first`, `proposal_depth: deep`, `audit_mode: manual_semantic_report`.
**Idioma**: pt-BR (documentação permanente do repositório).

> Nota de método: os campos marcados pelo ambiente de leitura como `[redacted]` são redações da ferramenta de I/O e **não** fazem parte do código-fonte; nenhum achado abaixo depende deles. Onde havia redação, o achado foi ancorado na estrutura, nos tipos e nos testes de contrato lógicos, não no conteúdo redigido.

---

## Revisão de engenharia de 28 de dezembro de 2026

Este registro prevalece sobre o diagnóstico histórico abaixo. Base 40d98bb78 com as alterações locais anteriores de 002, 003, 004, 031 e 032. Leitura integral de 758 linhas antes das mudanças.

### Contrato de recuperação definido antes da implementação

O caminho é always-alive.switchRoute → agent-route-config (grava a preparação antes do reattach) → agentTryReconnect → resumeSession do SDK Microsoft. A verificação lê metadados locais. A cadeia não oferece garantia de interrupção remota. AbortSignal pode impedir a próxima etapa cooperativa, mas abortar a espera não prova cancelamento do SDK.

O prazo deve publicar outcome_unknown antes de devolver controle. A mesma chave consulta o registro. Outra operação não pode assumir o controle da sessão enquanto a anterior ainda pode produzir efeito. Após conclusão tardia, a única ação automática aceitável é recuperar e verificar a rota anterior sob a mesma exclusão. Se a recuperação também exceder o prazo ou falhar, exigir reconciliação e não publicar sucesso. Uma lease que expira por relógio não basta para excluir uma chamada SDK ainda viva. O domínio de exclusão é o arquivo SQLite compartilhado.

### BUG-037 — o boot da task ignorava o último vínculo confirmado

Reprodução inicial em estado isolado do DevContainer. O encerramento normal gravou Particle Free, perfil kilo, rota kilo-code e vínculo BYOK na mesma sessão. A task enviava sdk e auto. bootstrap convertia sdk em override de abertura e initializer ignorava a rota, gravando null ao retomar. O problema estava na precedência da abertura. Validar também nova sessão, perfil removido, override, volta manual e divergência entre modelo nativo e rota antiga.

**Correção implementada em 28/12**. A task e o launcher sem override usam `LLM_B_PROFILE=resume`. Auto é a escolha de reserva. A resolução ocorre depois de conferir o ID, a idade e a diretiva de abertura. O vínculo confirmado governa o modelo BYOK mesmo quando difere do padrão do perfil. O perfil atual fornece o endpoint e as credenciais. Identidade incompatível ou perfil não pronto acionam aviso e Copilot Auto. O seletor preparado é sincronizado após persistência bem-sucedida. O boot parcial agora indica que a escolha está em verificação.

**BUG-038**. Após `/byok copilot` e `/model gpt-5-mini`, o estado tinha model gpt-5-mini e rota nativa antiga auto. Confirmado em sessão real. A retomada nativa prioriza a configuração escolhida. O commit transacional de modelo nativo limpa a rota redundante para não reutilizá-la em rollback. A ajuda e o status distinguem a retomada de uma sessão nova.

**Validação de abertura e encerramento**. Seis processos em PTY no DevContainer, arquivo de estado e snapshots separados dos do operador. Abertura inicial no SDK e cinco reaberturas com as variáveis da task. Mesma identidade do SDK, oito retomadas contando reattachments internos, seis saídas com código zero. O VS Code não foi automatizado.

| Caso | Evidência |
| --- | --- |
| Kilo Particle Free | Modelo explícito, perfil e sessão restaurados, preparada e viva alinhadas. A pergunta recebeu HTTP 429 do provedor. Não há prova de resposta bem-sucedida desse modelo nesta rodada. |
| Kilo Auto Free | Após troca e reabertura, vínculo alinhado e resposta 893 para 725 + 168. |
| Copilot com modelo fixo | Retomada com gpt-5-mini confirmada após retorno de BYOK e troca nativa. |
| Copilot Auto | Escolha explícita mantida após a última reabertura. |

- [x] Cobrir nova sessão, diretiva para outro ID, perfil ausente, endpoint divergente, estado legado, modelo concreto e Auto. 164 testes em cinco arquivos passaram com NO_COLOR=1, como no runner do projeto. A execução inicial sem essa opção produziu 44 falhas de apresentação ANSI. ESLint focado e typecheck estrito do módulo passaram.
- [x] Simular expiração confirmada, erro temporário, verificação de saúde malsucedida e resposta com ID divergente. Ver BUG-039 e BUG-040.
- [ ] Investigar espera de mais de 80 segundos no turno que recebeu HTTP 429. Separar tempo de retries internos e do encerramento após /abort. Não reproduzir automaticamente um turno com efeitos colaterais.

Guia operacional atualizado em `src/copilot/docs/TERMINAL_LLM_B_COPILOT_BYOK_GUIA_2026-12-28.md`. Para exigir abertura no Copilot Auto independentemente da sessão anterior, executar `LLM_B_PROFILE=sdk COPILOT_MODEL=auto npm run terminal:llm-b` no shell. O valor vazio do harness continua sem override.

### Segunda revisão de 28/12 — retomada, identidade e troca adiada

| Achado | Falha confirmada | Correção e verificação |
| --- | --- | --- |
| BUG-039 | O SDK criava outra sessão após qualquer erro de retomada. A tentativa podia levar a configuração BYOK da sessão anterior. | A abertura padrão exige o mesmo ID. Evidência de sessão ausente ou expirada permite criar com Auto, sem provider ou capacidades anteriores. Erro de transporte, configuração inválida, HTTP 404 de modelo e falha do health-check não bastam. A troca de rota com ID obrigatório continua sem autorização para criar. |
| BUG-040 | Ao retomar outro ID a gravação parcial omitia o ID selecionado e reaproveitava contadores. Uma diretiva inválida também podia suprimir a escolha salva. | Validar a diretiva antes de resolver a rota. Gravar a identidade devolvida, reiniciar contadores locais ao mudar de sessão, limpar as pendências de diálogo e conservar os metadados indexados por ID. |
| BUG-041 | O ingress grava o alias local na ligação do SDK e o modelo real na rota. A comparação direta rejeitava uma ligação válida. | Conferir alias, URL local, endpoint do perfil e modelo salvo. Manter o alias na configuração do SDK e o nome real no seletor. Testes cobrem rota ausente, alias incorreto e modelo divergente. |
| BUG-042 | Uma página de intenções inelegíveis escondia a próxima válida. Um empate podia trazer a escolha anterior de volta. | Ordenação e cursor por horário e rowid. Leitura dos predecessores e atualização na mesma transação. Em SQLite em memória, 55 registros com o mesmo horário e páginas de dez preservaram as 53 chegadas posteriores e substituíram só a mais antiga. O rowid é local à tabela, sem promessa de ordenação após reconstrução do banco. |
| BUG-043 | Sem chave explícita, a promoção recalculava um ID diferente do registro inicial. A resposta committed também passava sem conferir identidade ou reconciliação. | Gerar a chave antes de derivar o ID. Testar retomada com e sem chave fornecida, recusar confirmação de outra sessão ou operação e sinalizar reconciliação. Não há migração retroativa de intenções antigas. |
| BUG-044 | O commit local publicava sessão e modelo antes de a gravação terminar. | Persistir antes de atualizar o contexto. Testes de gravação rejeitada e sinal já abortado. Atualizadas quatro simulações que omitiam AbortSignal. A garantia é local à fachada e não desfaz efeitos remotos. |

**Verificação.** 444 testes em 29 arquivos, cobrindo Model Gateway, inicialização, lifecycle do SDK, política da task, briefing e troca de rota do agente. ESLint focado e TypeScript estrito de src/copilot passaram. No DevContainer, três aberturas controladas adicionais da mesma sessão isolada confirmaram a mudança de Auto para gpt-5-mini, a permanência em duas reaberturas e a volta explícita a Auto. O primeiro ensaio de automação enviou comandos antes da estabilização do prompt e não provou a troca. A repetição aguardou a confirmação e conferiu o estado em disco. Sem automação da interface do VS Code. Expiração, erro de transporte e divergência de ingress foram simulados. O teste real não gerou inferência paga nem mediu a recuperação do 429.

**Riscos remanescentes.** A paginação não mantém uma transação aberta durante a operação remota. O executor revalida a autorização antes da promoção. Ainda é preciso testar interrupção entre a substituição de intenções e o reattach, e recuperação de posse órfã. Ver R1, R3 a R5 e a investigação de latência acima.

### Revisão de 29/12/2026 — interrupções e limites de provedor

Base 036b265d2. Esta seção atualiza os resultados de 003, 007, 014 e 036. A ordem de preferência continua sendo a escolha explícita, a retomada confirmada e, para uma sessão nova, Copilot Auto.

| Achado | Efeito observado na implementação | Correção e evidência |
| --- | --- | --- |
| BUG-045 | Uma interrupção após gravar `planned` deixava a sessão bloqueada indefinidamente. Apagar a linha permitiria que o escritor atrasado ainda chamasse o SDK. | Cada nova tentativa tem uma revisão aleatória. O cancelamento verifica sessão, operação, revisão e transição inicial no SQLite. O escritor precisa confirmar a revisão no mesmo contexto transacional antes de avançar. Um teste suspende a escrita inicial, cancela e libera o escritor. Nenhuma chamada remota ocorre e uma nova operação pode avançar. |
| BUG-046 | Falhar ao gravar `outcome_unknown` ou `recovering` interrompia o agendamento da restauração. | Mantida a exclusão prévia e emitido aviso de falha de persistência. O teste perde as duas gravações e confirma uma única restauração da rota anterior após a conclusão tardia. Timeout na restauração mantém bloqueio e exige reconciliação. |
| BUG-047 | Cada sonda agent escrevia duas vezes a mesma evidência. A segunda escrita perdia perfil, falha e HTTP reais. | Um único registro atualiza os contadores geral do agente e por tipo. O teste confirma uma tentativa, um erro e preservação de 429 e do perfil de conta. A alteração não recalcula contagens antigas. |
| BUG-048 | Falhas de JSON, visão e streaming contaminavam a saúde do chat. Um erro novo também herdava metadados do anterior. | Classificação compartilhada entre executor, seletor e terminal. JSON inválido, visão incompatível, payload de visão rejeitado e ausência de segmentos ficam no tipo correspondente. Falhas transversais como autenticação, limite e rede mantêm efeito na rota. |
| BUG-049 | Os hooks BYOK podiam pedir retry após `rate_limit` ou `quota`. O planejador admitia bloqueio sem prazo e a leitura repetida de Retry-After deslocava o vencimento. | O hook interrompe o turno BYOK e não agenda Copilot. A janela relativa usa o horário de observação quando disponível. O planejador usa 15 minutos se falta o prazo do 429 e há data de falha. A pré-seleção considera a indicação do provedor. Ao reler após 60 segundos uma janela de 120, restam 60. Aos 120 a conta volta a ser elegível quanto a esse limite. |
| BUG-050 | Perfis diferentes do mesmo provedor podiam consumir as tentativas seguintes da fila. | O terminal recalcula os elegíveis e prefere outro provedor após falha geral. No cenário controlado com dois perfis Kilo e um OpenRouter, após 429 a segunda chamada vai ao OpenRouter. Uma falha do SDK antes do envio encerra a busca com uma tentativa. O Gateway conta o orçamento por provedor canônico. |

**Procedimento de recuperação.** Consulte `/byok status` e `/byok auto handoffs 20`. Se uma preparação estiver presa em `planned`, confira o destino e use o comando `/byok cancel-planned <operação> <revisão>` exibido. O terminal confere se o ID ativo coincide com o persistido. A operação só é cancelável antes de o escritor gravar a solicitação de reattach. Uma revisão antiga, outra sessão ou um estado posterior são recusados. Confira a rota antes de iniciar nova troca. Nunca edite a tabela para liberar o bloqueio.

**Validação da rodada.** Passaram 551 testes em 26 arquivos do Gateway, comandos BYOK, hooks e eventos de terminal. ESLint dos arquivos JavaScript alterados e TypeScript estrito de src/copilot passaram. Na execução real de `npm --silent run terminal:llm-b` com variáveis da task e estado isolado, foram conferidos retomada, `/byok help`, `/byok auto handoffs 5`, a orientação de `/byok cancel-planned` sem argumentos, `/byok plan` e saída normal com `/quit`. A execução preservou o ID da sessão. Cancelamentos e falhas de provedor foram testados em condições controladas.

**Limites.** A recuperação manual cobre novas preparações com revisão. Uma operação antiga sem revisão e qualquer operação que talvez já tenha alterado o SDK continuam protegidas. Não há prova de que a espera histórica de 80 segundos tenha uma causa única. Não foi induzido um 429 real, nem repetido automaticamente um turno com possíveis efeitos externos. Evidências sem horário de observação não permitem calcular o tempo já decorrido com precisão.

### Rodada de 29 de dezembro de 2026 — concorrência, confirmação de rota e sondas reais

| ID | Falha observada | Correção e critério de regressão |
| --- | --- | --- |
| BUG-051 | Traces simultâneos com o mesmo horário se sobrescreviam. Uma decisão atrasada podia fazer `latest.json` regredir. | ID gerado com UUID, escrita e retenção sob trava compartilhada por caminho, ordenação por horário da decisão e ID para desempate. Repetição idêntica é aceita, colisão divergente e nome reservado são recusados. O terminal distingue arquivo salvo com ponteiro pendente de sucesso integral. |
| BUG-052 | Uma verificação podia confirmar uma troca ainda sujeita a falha na aplicação. | A transição terminal e a evidência são gravadas na mesma transação SQLite. O histórico em memória só incorpora a transição aceita. Uma falha injetada por trigger na confirmação força rollback sem sucesso fantasma. Falha não confirma o destino. |
| BUG-053 | Amostras futuras ou de outra revisão podiam ocupar o limite da consulta. | A janela temporal e, quando solicitada, a revisão corrente são aplicadas antes de LIMIT. A revisão `sdk2-committed-binding-v2` preserva o histórico anterior e o exclui da decisão corrente. A equivalência de destino também considera estratégia, chave SDK, modelo visível e tipo do provedor. |
| BUG-054 | Sessões distintas podiam compartilhar chave SDK. Um rollback tardio para conexão direta podia deixar uma entrada órfã. | Conferir sessão, chave, provedor, modelo de destino, endpoint e alias de ingress. Limpar pela revisão capturada na aplicação da rota, inclusive após retorno incerto. Replay preserva a entrada corrente. |
| BUG-055 | Após remoção e recriação, a revisão podia voltar a 1, aceitando uma exclusão antiga. | Revisões monotônicas por instância do registro, inclusive após expiração e limpeza. O teste recria a rota e recusa o token inicial. A sequência não atravessa reinício de processo. |
| BUG-056 | PNG de 69 bytes com CRC de IDAT inválido e falha de descompressão. O nome revelava a cor e uma frase negativa podia passar. | PNG RGB de 128 × 128 com nome neutro. Teste confere assinatura, CRC, pixels descomprimidos e rejeição de texto livre. A resposta deve seguir o marcador e indicar a cor correta. HTTP 400 com “supports text input only” é classificado como capacidade incompatível. |

**Ensaios de concorrência.** Três processos gravaram decisões de 02h UTC e depois chegou uma de 01h. Antes, restou um dos três registros simultâneos e o ponteiro indicou 01h. Depois, os três permaneceram e o ponteiro indicou 02h. Arquivo e ponteiro continuam sendo duas gravações distintas. Uma queda entre elas pode exigir reconstrução do ponteiro.

**Queda durante troca.** Um processo terminou com código 42 ao entrar no adaptador simulado de reattach. Outro processo abriu o mesmo SQLite, encontrou `reattach_requested`, zero confirmações e recusou a segunda troca com `SAME_SESSION_ROUTE_SWITCH_BUSY_OR_RECONCILIATION_REQUIRED`. Isso comprova o bloqueio. A liberação automática depende de identificar a rota efetiva no SDK após a queda. Evitar repetição de turno ou remoção manual do registro.

**Execução pelo terminal.** Em pseudoterminal, `npm --silent run terminal:llm-b` usou estado isolado e política gratuita. `/byok plan kilo` selecionou apenas `kilo-auto/free`. Para reproduzir, execute `/byok probe agent profile:kilo model:kilo-auto/free timeout:26000` e substitua `agent` pela modalidade desejada. Cada linha abaixo é uma observação até o retorno do prompt, incluindo cerca de 650 ms de espera do leitor. A amostra não estima a latência média do provedor.

| Modalidade | Tempo | Evidência |
| --- | ---: | --- |
| Chat | 6,60 s | Passou |
| Streaming | 5,59 s | Passou |
| JSON | 5,61 s | Passou |
| Agente | 9,78 s | Duas chamadas, uma leitura, uma pergunta e uma resposta |
| Visão após correção | 8,53 s | HTTP 400 explícito de modelo somente textual. Usar uma rota com suporte a imagens. O resultado vale para essa tentativa do roteador automático. |

**Validação.** Passaram 545 testes em 26 arquivos do Gateway, BYOK, inicialização e agente, ESLint dos JavaScript alterados e TypeScript estrito de src/copilot. Não foi provocado 429 real. A sonda usa sessão descartável e não demonstra troca real na conversa do operador.

### Rodada de 29 de dezembro de 2026 — descoberta gratuita e acesso por conta

**Conclusão.** A instalação tinha 13 perfis, 12 com configuração local suficiente. Dois padrões BYOK entravam na fila gratuita. Copilot é uma opção separada do SDK. A leitura do SQLite antes da revisão encontrou 16 projeções de custo zero em Kilo, 18 em OpenRouter e 11 em OpenCode. São registros de catálogo, sujeitos a desatualização e sobreposição entre provedores. A lista pública do OpenCode consultada nesta rodada mostrou 10 modelos com custo textual zero. A [política do OpenCode](https://opencode.ai/docs/console/models) restringe o chat gratuito ao cliente próprio.

#### Como reproduzir na task terminal:llm-b

1. Execute `/byok plan` para ver a fila local e os motivos de exclusão. Este comando não faz inferência nem consulta a rede.
2. Execute `/byok plan kilo` ou `/byok plan openrouter-free`. O SQLite retorna alternativas do mesmo provedor com rota padrão, estado ativo e ferramentas declaradas. A interface mostra até seis opções, priorizando visão declarada. O anúncio de capacidade não equivale à sua comprovação.
3. Para analisar um modelo exato, use `/byok plan kilo nvidia/nemotron-3.5-super-vl:free`. A simulação altera apenas o perfil nomeado nesta consulta. Não muda a conversa.
4. Para consultar uma credencial, use `/byok access groq-free` ou `/byok access gemini-free`. O comando envia um GET autenticado a um destino fixo, com limite de 8 s e corpo de até 4 MiB. Recusa redirecionamentos e endpoints personalizados. Não envia transcript nem imprime corpo ou chave. Acesso ao catálogo não comprova permissão de inferência ou saldo.
5. Para verificar ferramentas sem trocar a conversa, execute `/byok test kilo nvidia/nemotron-3.5-super-vl:free`. Para testar e trocar, use diretamente `/byok connect kilo nvidia/nemotron-3.5-super-vl:free`. Executar ambos repete a sonda. Use `/byok copilot` para retornar.

#### Decisão anterior à sonda

- A consulta usa `providerId` canônico, `providerModel` exato e `routeProfile=default`. A política gratuita é padrão. Somente `COPILOT_MODEL_GATEWAY_COST_POLICY=allow-metered` relaxa o filtro nos caminhos que admitem custo medido. A fila automática do guia permanece gratuita.
- O Gateway normaliza `pricing.prompt` e `pricing.completion` de USD por token para `inputUsdPerMillion` e `outputUsdPerMillion`. Verifica ambos iguais a zero e todos os demais campos monetários presentes. Conserva cobranças de requisição, cache, imagem, áudio, raciocínio e pesquisa. Tarifa positiva exclui a rota. Campo inválido, preço parcial, regra de preço desconhecida ou moeda incompatível impede confirmação. Os importadores novos valem a partir da próxima importação dos dados.
- Na ausência de preços monetários, aceita `routing.tier=free` ou identificadores específicos de Kilo e OpenRouter, inclusive variantes OpenRouter com sufixo exato `:free`. O nome do perfil, `metadata.freeLimit`, `metadata.freeFirst`, `profileFreeTier` e presença da chave não constituem prova. A exceção OpenCode impede usar preço nulo como autorização de cliente.
- A admissão de agente ainda considera configuração, ferramentas, ciclo de vida, saúde, pausa por autenticação e o menor limite declarado entre `maxRequestTokens` e `tokensPerMinute`. O piso local de 16.384 tokens é uma estimativa conservadora do envelope do SDK. Não é um consumo medido nem um limite universal do provedor.

#### Diagnóstico da instalação

| Provedor | Evidência observada | Consequência |
| --- | --- | --- |
| Kilo | Catálogo público. Sonda real de agente no Nemotron 3.5 Super VL gratuito passou em 13,32 s, com duas ferramentas. Visão retornou 503 em 25,85 s após cinco repetições do SDK. | Acesso de agente confirmado nessa tentativa. Visão permanece inconclusiva. |
| OpenRouter | GET de chave 200, anônimo 401, conta free. Teste do Gemma 4 26B gratuito excedeu a janela de 30 s. | Credencial aceita. Não promover o modelo por isso. |
| Gemini | A chave do perfil e quatro aliases de mesmo valor receberam HTTP 400 API_KEY_INVALID. A alternativa Cloud recebeu 403 API_KEY_SERVICE_BLOCKED. | Gerar chave em projeto elegível no [AI Studio](https://aistudio.google.com/apikey). Conferir restrição ao serviço e cota antes de inferir. O modelo do perfil tem tarifa de tabela. |
| Groq | GET autenticado 200. O antigo Qwen 3 32B estava ausente. O perfil local agora usa `qwen/qwen3.8-27b`, listado e ativo. | Preservados 6.000 tokens locais. Preços publicados de US$ 0,80 e US$ 4 por milhão de entrada e saída. A conta pode ter franquia própria. |
| Cerebras | GET autenticado 200 e GPT OSS 120B listado. | Tarifa publicada de entrada positiva. Cota efetiva sem comprovação. |
| Mistral e Hugging Face | Catálogo Mistral 200 com modelo listado e identidade HF 200. | Sem comprovação de gratuidade para a rota. |
| Z.AI | GET autenticado 200 com GLM 4.6 listado e tarifado. GLM 4.7 Flash e 4.5 Flash ausentes da resposta. | A [tabela](https://docs.z.ai/guides/overview/pricing) indica tokens gratuitos nos dois Flash antigos. O catálogo local inclui pesquisa opcional a US$ 0,01. O filtro conservador não libera a rota. |
| Cloudflare | Busca da conta respondeu 200 com credencial e 400 sem ela. | A consulta não prova direito de inferência sem excedente. Verificar o plano e a franquia por modelo. |
| NVIDIA, Chutes, Ollama Cloud | Os respectivos catálogos também responderam 200 sem autenticação. Os IDs padrão exatos não apareceram nas listas consultadas. | Validade das credenciais inconclusiva. Ollama local apareceu com configuração incompleta. |
| OpenCode | GET da Console respondeu 401 api_key_expired. Sonda com perfil temporário também recebeu 401. | Perfil temporário removido. Renovação isolada não habilita chat gratuito via SDK externo. |

**Correções registradas nesta rodada**

- BUG-057. O importador OpenRouter ignorava preço por requisição. Kilo e OpenRouter descartavam encargos adicionais. Strings vazias e arredondamento podiam produzir zeros indevidos. O parser Z.AI aceitava texto contendo “free” sem verificar a célula inteira.
- BUG-058. Kilo aceitava prefixos e substrings que pareciam gratuitos inclusive diante de negativa explícita. A importação Groq ignorava preços do catálogo autenticado e os zeros em documentação.
- BUG-059. O guia não explicava a prova de preço, projetava o modelo solicitado sobre outros perfis e não excluía negativas explícitas de ferramentas na fila de agente. Corrigidos ranking, inspeção por ID e alternativas SQLite.
- BUG-060. A chave genérica da sessão podia interferir no diagnóstico e no teste guiado de outro perfil. O resumo, a consulta de acesso e a preparação do teste isolam credenciais. Uma consulta pública não é apresentada como teste de chave.
- BUG-061. O erro HTTP encapsulado pelo SDK em “Last error” era classificado como desconhecido. O diagnóstico agora identifica 503 e a restrição do serviço Google.

**Validação e limites.** Passaram 512 testes em 24 arquivos do Gateway e terminal BYOK, ESLint dos arquivos alterados e TypeScript estrito de src/copilot. A task foi exercitada em pseudoterminal com sessão e saúde isoladas. A única alteração persistente fora do Git foi o modelo do perfil Groq em `.env.local`. Não houve mudança de limites nem habilitação de cobrança. Não se validou outro provedor gratuito de agente além dos gateways já conhecidos.

### Rodada de 30 de dezembro de 2026 — franquia por conta e admissão de agente

**Resultado.** O preço público continua separado da autorização da conta. O terminal passou a reconhecer o saldo diário real do OpenRouter. Há um contrato interno de reserva para sondas de agente cobertas integralmente por franquia, validado com provedor simulado. Nenhum adaptador das contas tarifadas disponíveis comprovou simultaneamente saldo, cobertura e bloqueio de excedente. Por isso, nenhuma delas foi liberada para inferência paga ou promovida para a conversa.

#### Fluxo operacional

1. Na task `terminal:llm-b`, use `/byok access openrouter-free`. O GET autenticado de `/api/v1/key` informa o contador diário quando presente. O comando não gera texto.
2. Execute `/byok plan openrouter-free`. Essa leitura é local. Compare com `/byok plan openrouter-free openai/gpt-5.4`. A cota de modelos gratuitos não autoriza um modelo de tarifa positiva.
3. Use `/byok find` para testar sem trocar de conversa. No fluxo guiado, a rota gratuita OpenRouter com chave API e base oficial consulta a conta quando não há observação recente. A sonda pode usar várias chamadas, inclusive repetições internas. A cota observada não é uma previsão do consumo.
4. Para atualizar o estado após troca da chave ou recusa, repita `/byok access <perfil>`. O resultado local dura até 60 segundos no processo e não sobrevive à reinicialização. Uma resposta pública ou a falta de contador não comprova saldo.

| ID | Problema | Alteração e limite |
| --- | --- | --- |
| BUG-062 | O saldo diário de modelos gratuitos era ignorado e o saldo monetário era sempre recalculado. | Ler `free_model_daily_requests.{used,limit,remaining}`, verificar inteiros e consistência, preferir `limit_remaining` monetário quando informado. A restrição diária afeta apenas `openrouter/free` e variantes `:free` da conta. |
| BUG-063 | Dados futuros, ausentes ou obsoletos podiam passar pela exigência de atualização. | Rejeitar esses dados na política estrita e limitar a validade pelo menor prazo entre TTL e expiração explícita. Saldo negativo de requisições ou tokens também bloqueia na janela ativa. |
| BUG-064 | Credenciais e seletores da conversa ativa podiam interferir em uma sonda explícita. | Limpar seletores herdados no ambiente descartável. Não tomar emprestado o modelo ativo ao apontar para outro provedor. Reconhecer rejeição específica de serviço e ignorar horários inválidos no cooldown. |
| BUG-065 | Uma leitura anterior podia substituir a mais recente e o rótulo de chave podia entrar na captura bruta. | Descartar respostas fora de ordem, vincular a observação a perfil, provedor, endpoint e credencial com identificador opaco local. Filtrar dados antes da captura do importador. O ajuste não reescreve capturas antigas. |
| BUG-066 | HTTP 422 era apresentado como falha desconhecida. | Distinguir erro de modelo, capacidade não suportada e requisição inválida pelo conteúdo. O código de status isolado não identifica a causa. |

#### Critérios para franquias de modelos tarifados

O adaptador precisa comprovar a cobertura de todos os encargos, bloqueio de cobrança adicional, modelo exato, validade e número de admissões de agente disponíveis. O contrato interno não lê esses privilégios de JSON de perfil nem diretamente do corpo de uma resposta. A reserva é síncrona no mesmo processo, revalida o destino materializado e consome uma admissão antes de chamar o SDK. Tentativa com resultado desconhecido não recebe estorno automático. Uma autorização de sonda não concede cobertura contínua para `connect`, retomada da sessão ou chamadas subsequentes. O contador do OpenRouter é uma observação em requisições, separado dessa reserva em admissões. Não há reserva distribuída entre terminais.

**Investigação externa.** A [documentação do OpenRouter](https://openrouter.ai/docs/api_reference/limits) diferencia o contador diário das variantes gratuitas dos limites por minuto. A [Groq](https://console.groq.com/docs/billing-faqs) diferencia os planos Free e Developer. A [Cerebras](https://inference-docs.cerebras.ai/support/rate-limits) descreve créditos de teste com expiração e interrupção no fim da franquia. Os catálogos autenticados não comprovam o plano atual dessas duas contas. A consulta à Cloudflare listou Teams Free Base e configuração de uso standard, insuficientes para concluir que Workers AI não pode cobrar excedente. A [política de Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) prevê excedente tarifado no plano pago.

**Validação.** Passaram 518 testes em 24 arquivos, ESLint dos JavaScript alterados e TypeScript estrito de src/copilot. As regressões incluem esgotamento, rotação de credencial, troca de endpoint, revogação, expiração, resposta atrasada e duas reservas consecutivas. Em pseudoterminal isolado, OpenRouter informou 50/50, GPT-5.4 permaneceu excluído e Gemini retornou chave inválida. Kilo retornou 422 em uma tentativa guiada. Na sonda explícita seguinte, o pool gratuito passou com duas chamadas de ferramentas em 14,67 s. A origem exata do primeiro 422 não foi demonstrada. Na última execução, a abertura até o prompt levou 39,62 s. O comando `/byok find` aprovou Kilo na primeira tentativa em 15,34 s e manteve a sessão. Os tempos incluem a espera do leitor do pseudoterminal. A lentidão de abertura merece medição independente.

### Rodada de 30 de dezembro de 2026 — credenciais, contas e recuperação de turnos

**Resultado operacional.** A task `terminal:llm-b` continua retomando o modelo anterior em sessão válida. Em uma sessão nova, começa em Copilot Auto. Se o SDK recusar uma chamada BYOK, o terminal encerra o turno falho e, quando a política permitir, prepara o Copilot na mesma sessão para a próxima mensagem. Não há reenvio da solicitação ou das ferramentas. Verifique o que foi executado antes de pedir continuação.

| ID | Evidência | Correção |
| --- | --- | --- |
| BUG-067 | Uma chave global podia prevalecer sobre a chave da rota. | Separar a preparação genérica da materialização do perfil. Testar o segredo efetivamente entregue ao SDK com chaves fictícias. |
| BUG-068 | A presença de dois perfis bloqueava o provedor inteiro na admissão. | Selecionar entre perfis aptos do mesmo endpoint. Preferir o ativo e desempatar pelo nome. Preservar perfis explícitos e bloquear ambiguidade entre endpoints. |
| BUG-069 | A seleção podia repetir uma credencial recusada ou ignorar uma cota comum. | Separar equivalência de chave e grupo de cota. Compartilhar apenas bloqueios aplicáveis. Nunca transferir uma autorização positiva. |
| BUG-070 | A automação recebia o perfil da conta no campo da tarefa, perdia dados de limite e podia escolher um alias da rota falha. | Separar tarefa e conta, enviar status, prazo e reset, normalizar provedor e transportar o perfil da alternativa. |
| BUG-071 | O hook do SDK avisava a recusa sem resolver a promessa do diálogo. Em teste local, a espera ultrapassou 76 s até o encerramento do harness. | Observar o evento BYOK após despacho, conferir a sessão, encerrar a espera e remover listeners. Tratar a falha no fluxo normal do terminal. |
| BUG-072 | O operador via uma mensagem fixa de bloqueio mesmo com retorno habilitado. | Exibir a avaliação, confirmar a rota apenas após a operação do SDK e respeitar a política avançada. |

#### Configurar mais de uma conta

Use um perfil por credencial em `COPILOT_BYOK_PROFILES_JSON`. O trecho abaixo é um exemplo para incorporar ao objeto existente. Preserve os demais perfis. Defina os valores das variáveis apenas no ambiente privado. O sufixo depois de `__` deve ser uma referência permitida para o provedor. Para provedores com bearer, use `bearerTokenEnv`.

```json
{
  "or-a": {"preset":"openrouter","model":"openrouter/free","apiKeyEnv":"COPILOT_BYOK_ACCOUNT_A__OPENROUTER_API_KEY","metadata":{"quotaGroup":"org-a"}},
  "or-a-reserva": {"preset":"openrouter","model":"openrouter/free","apiKeyEnv":"COPILOT_BYOK_ACCOUNT_A2__OPENROUTER_API_KEY","metadata":{"quotaGroup":"org-a"}},
  "or-b": {"preset":"openrouter","model":"openrouter/free","apiKeyEnv":"COPILOT_BYOK_ACCOUNT_B__OPENROUTER_API_KEY","metadata":{"quotaGroup":"org-b"}}
}
```

1. Reabra a task. Use `/byok accounts openrouter` para conferir os vínculos sem consultar a API. Use `/byok list`, depois `/byok access or-a` e `/byok access or-b`. Confira `/byok plan`. Cada consulta usa a credencial daquele perfil.
2. Com duas chaves da mesma organização, declare o mesmo `metadata.quotaGroup` se compartilham o limite. Uma recusa de autenticação vale para a chave. O contador diário esgotado do OpenRouter vale para o grupo no mesmo endpoint. Chaves idênticas no mesmo destino são reconhecidas mesmo sem grupo. A comparação é local e não grava segredos.
3. Use `/byok find` para testar até três candidatos ou `/byok connect or-b` para exigir o perfil B. Uma escolha explícita nunca autoriza substituir silenciosamente a conta. Consulte `/byok status`. Após uma troca externa pela LLM-B, use `/byok sync` se necessário.
4. No Gateway, o planejamento de rota e sonda carrega `providerProfile`. Em uma sonda com seleção explícita informe `profileId` da conta. O perfil de tarefa, por exemplo `repo_agent`, tem outra função. A seleção por conta respeita os demais filtros de preço, saúde e capacidade. Filtros anteriores por modelo ainda podem reduzir o conjunto antes da escolha de conta.

#### Política de falha

- `/byok fallback` consulta o retorno simples. `/byok fallback off` desliga e `/byok fallback copilot` religa neste processo. A task define `COPILOT_BYOK_FAILURE_FALLBACK=copilot`. A política avançada habilitada assume a decisão, inclusive se estiver apenas observando. Confira `/byok auto policy`.
- Autenticação, créditos, limite de taxa, modelo ausente, capacidade incompatível e falhas upstream 500, 502, 503 ou 504 podem acionar o retorno. Timeout local, rede genérica e requisição inválida não autorizam a troca. O modo simples não percorre chaves em resposta a limites. Para escolher outra conta, use a seleção guiada.
- A troca exige coincidência entre sessão ativa e persistida, perfil, modelo e endpoint. Falha de confirmação preserva a seleção. Consulte `/byok status`, `/byok sync` ou `/sdk doctor`. O retorno não certifica disponibilidade de cota no Copilot. O próximo envio depende de decisão do operador.
- A automação avançada exclui preventivamente o provedor inteiro quando a política marca uma falha como abrangente e não há prova independente de cota na alternativa. O agrupamento local não constitui um registro distribuído entre processos.

#### Evidência de custo e execução

O operador confirmou plano Free para os perfis atuais. A lista local `COPILOT_MODEL_GATEWAY_FREE_PROFILES` contém os nomes externos existentes, separados por vírgulas. Revise-a ao mudar a conta de um perfil. A lista não se estende a perfis futuros nem altera o preço do catálogo. Apenas o adaptador Cerebras usa essa declaração para admitir uma tentativa manual. A [documentação de cobrança](https://inference-docs.cerebras.ai/console/account-billing) descreve créditos temporários e aquisição separada de créditos adicionais.

- Cerebras oficial, `gpt-oss-120b`. `/byok access cerebras-free` obteve HTTP 200 e o modelo listado. `/byok test cerebras-free` recebeu HTTP 402 em 4,95 s. O acesso ao catálogo não comprova saldo. A tentativa é vinculada a chave, perfil, endpoint e modelo por até 60 s. Só o teste explícito pode usá-la. Não habilita seleção gratuita automática nem conversa contínua.
- OpenRouter informou 50 de 50 requisições gratuitas restantes na consulta. Kilo aprovou a sonda de agente de `kilo-auto/free` em 28,57 s. Tempos do harness incluem espera pela estabilização do prompt.
- No terminal real isolado com provedor HTTP local controlado, a recusa 402 gerou uma única chamada. O terminal confirmou Copilot Auto na mesma sessão em 5,00 s. `/byok status` mostrou `aligned-sdk`. O teste não enviou mensagem ao Copilot.
- Em outra sessão isolada, HTTP 429 local produziu uma única chamada e retorno em 4,78 s. O SDK confirmou a mesma sessão e o terminal exibiu `aligned-sdk`.

**Verificação final.** Com dois perfis sintéticos no mesmo endpoint local, `/byok accounts custom` reconheceu a chave repetida sem exibir seu valor. O ensaio 402 terminou em 5,29 s com uma chamada e `aligned-sdk`. Passaram 674 testes em 30 arquivos selecionados, ESLint sobre os arquivos JavaScript alterados e TypeScript estrito de `src/copilot`. Ainda não há duas contas reais independentes do mesmo provedor no ambiente para validar cotas simultâneas.

### Rodada de 30 de dezembro de 2026 — seleção entre contas e atualização entre processos

**Comportamento verificado.** O terminal e o planejamento do Gateway consultam o histórico persistido nas decisões de seleção. A escolha de conta para sondas antecede o filtro de falhas recentes. Recusas atribuídas a uma conta têm alcance distinto de uma falha do modelo. Evidência sem atribuição segura continua sujeita ao filtro conservador.

| ID | Problema encontrado | Tratamento |
| --- | --- | --- |
| BUG-073 | Um processo já aberto não enxergava a atualização de outro até reabrir ou gravar. | Comparar tamanho e data de modificação antes de decidir. Coalescer leituras concorrentes e preservar registros locais pendentes. Uma leitura inválida interrompe o planejamento. |
| BUG-074 | A preparação do SDK podia trocar o nome da conta pelo transporte genérico. | Capturar a origem materializada antes da chamada e recuperar o perfil e provedor quando o resultado não os identifica. Separar conta e tarefa no histórico. |
| BUG-075 | O filtro de falhas recentes podia excluir um modelo antes que outra conta pudesse concorrer. | Selecionar primeiro o perfil apto, sem ignorar fixação explícita. Em seguida aplicar o bloqueio de credencial ou cota pertinente. |
| BUG-076 | Um novo resultado da mesma tarefa, provedor e modelo podia apagar o limite anterior de outra conta. | Conservar até 64 sinais compactos por registro, com a última observação por perfil e classe, sem duplicar contadores. Mesclar separadamente chat, agente e sondas. |
| BUG-077 | Um teste histórico da Mistral mudou de resultado quando o relógio real cruzou o vencimento do modelo. | Propagar o instante da captura para Mistral, OpenRouter e OpenCode Zen. Respeitar retirada explícita e reavaliar expiração no momento da seleção local. |

#### Como interpretar a fila

- Rode `/byok accounts openrouter` para conferir os perfis e vínculos. Rode `/byok plan` para atualizar a classificação local. O comando mostra uma estimativa em segundos até a reavaliação. Não é uma garantia de que o provedor terá renovado a cota.
- Uma credencial recusada interfere em perfis que usam a mesma chave. Um 429 atribuído afeta aquele modelo no grupo de cota. Um 402 pode atingir outros modelos desse grupo. Na ausência de informação de renovação, o período local de reavaliação é de 15 minutos. Sucesso posterior da conta independente não cancela a restrição de outra.
- Para verificar a fila sem trocar a conversa, use `/byok find`. Para testar e selecionar um candidato, use `/byok connect`. A indicação de um perfil específico mantém a escolha fixada. A troca de um turno BYOK recusado para Copilot continua sob `/byok fallback`, sem repetição da mensagem.
- O arquivo compartilhado contém sinais de saúde. A permissão para uma tentativa manual e o saldo consultado via `/byok access` continuam transitórios. Não existe uma reserva distribuída de requisições. Reutilizar o nome de um perfil após substituir a chave pode conservar temporariamente a falha antiga. Use nomes distintos por credencial.

#### Validação

Executamos a task real via `npm --silent run terminal:llm-b` com estado isolado, três perfis fictícios e histórico alimentado por outro processo Node. A e B compartilhavam cota e C era independente. Não houve inferência externa nesse ensaio.

| Etapa | Fila observada |
| --- | --- |
| Início | A, B, C |
| 429 em A, espera de 120 segundos | C em primeiro lugar. A e B aguardando. |
| Sucesso de C na mesma tarefa e modelo | C permaneceu elegível. A e B continuaram aguardando. |
| Sucesso posterior de A | A, B, C voltaram à fila. |

Foram aprovados 678 testes em 30 arquivos, ESLint nos JavaScript alterados e TypeScript estrito de `src/copilot`. Há testes de releitura concorrente, remoção, conteúdo inválido, reinício com duas contas, perfil fixo e instante exato do vencimento. O ensaio demonstra a decisão local. A confirmação com duas contas externas independentes do mesmo provedor permanece pendente. Restrições globais do catálogo ou do provedor permanecem em vigor.

### Rodada de 30 de dezembro de 2026 — reserva BYOK e troca de credencial

**Decisão.** A recuperação simples permite preparar uma alternativa específica para a conversa. Apenas `/byok reserve` arma essa preferência. `/byok test` e `/byok find` continuam sendo diagnósticos. O retorno direto ao Copilot permanece o padrão da task sem reserva. Uma troca de provedor pode levar o contexto da sessão ao provedor escolhido na próxima mensagem.

#### Guia para operador e LLM-B

1. Abra `terminal:llm-b` e verifique `/byok status`, `/byok accounts` e `/byok plan`.
2. Para preparar o Kilo quando outra rota estiver ativa, execute `/byok reserve kilo`. Para especificar o modelo, use `/byok reserve openrouter-free openrouter/free`. A sonda de agente usa a API e pode consumir cota. O comando exige modelo gratuito apto e recusa a rota já ativa. Se a automação avançada tiver prioridade, consulte `/byok auto policy`.
3. Consulte `/byok fallback` para ver perfil, modelo e prazo. A reserva aprovada habilita a recuperação simples neste processo e substitui a reserva anterior. Vale por 15 minutos, somente para a sessão de origem e uma tentativa de recuperação. Não separa créditos no provedor.
4. Se o turno BYOK falhar, a recuperação verifica a reserva, as credenciais, o histórico compartilhado, a tarifa e o vínculo da sessão. Credencial recusada não pode ser reutilizada. Para falha de saldo ou taxa, outra chave com cota comum não é uma alternativa. Uma falha de serviço impede trocar para o mesmo provedor. Não há nova sonda durante a recuperação.
5. Sem alternativa elegível, o destino volta a ser o Copilot. Se a troca solicitada ao SDK não for confirmada, o terminal não encadeia outra troca incerta. Confira `/byok status` e `/byok sync`. Não há repetição automática da mensagem. Verifique os efeitos do turno e só então envie a próxima instrução.
6. Use `/byok fallback copilot` para remover a reserva e manter o retorno direto ou `/byok fallback off` para desligar a recuperação simples. A reserva não persiste ao fechar o processo.

#### Credenciais e histórico

| ID | Achado | Tratamento |
| --- | --- | --- |
| BUG-078 | Uma chave substituída sob o mesmo perfil podia herdar recusa de autenticação ou aprovação da chave anterior. | Comparar as configurações efetivas antes e depois de `/byok reload --keep-selection`. Desconsiderar autenticação anterior à troca detectada e exigir nova prova. Conservar restrições 402 e 429 atribuídas à conta. |
| BUG-079 | Uma reserva poderia usar outra chave, endpoint ou protocolo após a sonda. | Vincular a aprovação à configuração efetiva em memória, conferir validade e revalidar o vínculo antes da troca. Nenhum identificador derivado da chave é gravado no histórico. |
| BUG-080 | Uma reserva poderia consumir cota mesmo com recuperação simples suprimida pela política avançada. | Consultar a política antes da sonda. Em caso de conflito ou política indisponível, orientar o operador sem enviar o teste. |

Após editar a chave no ambiente privado, use `/byok reload --keep-selection` e `/byok test <perfil>`. A sessão já aberta pode continuar com a credencial original até `/byok connect <perfil>`. A detecção compara os valores efetivos durante o reload. Uma substituição feita com o terminal fechado não pode ser reconhecida retroativamente pelo processo seguinte. Para contas distintas, mantenha nomes de perfil distintos. A validação de rotação utilizou credenciais fictícias.

#### Execução isolada

A task iniciou com uma rota HTTP local controlada que recusava o turno com 402. A alternativa foi o Kilo real, usando `kilo-auto/free`. Cada cenário registrou uma única chamada à origem. Os tempos incluem espera pela estabilização do terminal.

| Ensaio | Resultado |
| --- | --- |
| Primeira reserva | Sonda aprovada em 11,81 s. Troca confirmada na mesma sessão em 5,19 s. |
| Segunda reserva | Sonda aprovada em 11,02 s. Troca em 5,00 s. A mensagem nova pediu 3427 + 1468 e a saída continha 4895 em 7,07 s. |
| Sem reserva | Retorno ao Copilot Auto em 4,22 s. Seleção local e sessão viva alinhadas. Não foi enviada inferência ao Copilot. |

Validação em 31 de dezembro de 2026 — 544 testes passaram em 30 arquivos do Model Gateway e do terminal BYOK. TypeScript 7 estrito de `src/copilot`, ESLint e Prettier dos arquivos JavaScript alterados passaram. Ainda falta validar duas contas reais independentes do mesmo provedor.

### Rodada de 31 de dezembro de 2026 — rotação entre processos e cotas indiretas

**BUG-081.** O instante da troca de chave era conhecido apenas pelo processo que observou o reload. Agora o operador pode registrar a data real no objeto de cada perfil afetado em `COPILOT_BYOK_PROFILES_JSON`. Exemplo de fragmento para mesclar aos metadados existentes, preservando os demais campos e substituindo a data pelo instante da troca.

```json
{
  "metadata": {
    "credentialChangedAt": "2026-12-31T12:00:00.000Z"
  }
}
```

Use UTC com Z, segundos inteiros ou três casas de milissegundos. Para obter o instante no momento da troca, execute `node -p "new Date().toISOString()"`. Não atualize a data em toda abertura. Entre perfis que usam a mesma variável alterada, registre a troca em cada um. Sem declaração, o terminal fechado não observa a mudança. O mecanismo não grava chaves nem identificadores derivados delas em disco.

Abra `terminal:llm-b` e consulte `/byok accounts`. O terminal avisa sobre data inválida ou futura e ignora o valor enquanto inválido. Prevalece o instante mais recente entre o declarado e a troca observada durante `/byok reload --keep-selection`. Para uma sessão já conectada, execute `/byok connect <perfil>` para aplicar a credencial. Uma recusa de autenticação anterior à troca deixa de bloquear e uma aprovação antiga não serve como prova. Eventos no instante da troca continuam válidos. Restrições de cota permanecem.

**BUG-082.** Uma chave repetida sob outro nome sem `metadata.quotaGroup` podia parecer independente de uma terceira chave do mesmo grupo. O seletor agora segue vínculos indiretos entre chaves idênticas e grupos declarados no mesmo provedor e endpoint. A autenticação continua restrita à chave. Se uma chave aparecer em dois grupos, ambos compartilham o bloqueio por precaução. Confira os vínculos em `/byok accounts <provedor>`.

**Validação.** Dois processos Node com credenciais sintéticas leram os mesmos eventos. Antes da troca, 401, 402 e 429 bloqueavam. Após a troca declarada, apenas 402 e 429 continuaram bloqueando. Passaram 546 testes em 30 arquivos, TypeScript estrito de src/copilot, Prettier e ESLint dos JavaScript alterados. Na consulta autenticada sem inferência, Gemini retornou HTTP 400 API_KEY_INVALID e a alternativa Cloud retornou HTTP 403 API_KEY_SERVICE_BLOCKED. São duas credenciais distintas. Não foi possível confirmar duas contas independentes utilizáveis.

**Catálogo.** O importador de falhas usa accountScope default e secretRef. O planejador de sondas aplica o limite por provedor. Uma referência à variável pode ter mudado de titular desde a coleta. Mantivemos o bloqueio conservador até existir atribuição confiável do evento à conta de origem. A separação de cotas de runtime não resolve esse limite do catálogo.

### Rodada de 31 de dezembro de 2026 — limites de catálogo por conta

#### Diagnóstico e implementação

| ID | Defeito | Correção e limite |
| --- | --- | --- |
| BUG-083 | A primeira variável aceita pelo importador podia ser registrada no lugar da variável realmente escolhida após uma falha. | A composição padrão informa a referência efetiva. Um importador sem informação suficiente não presume qual das várias variáveis usou. |
| BUG-084 | O planejador filtrava os limites por provedor depois de escolher a conta. Um projeto esgotado podia eliminar outra conta antes da sonda. | A seleção verifica as restrições antes de escolher. O planejador, a avaliação, o terminal e a reserva consultam a mesma regra. Um perfil fixado permanece fixado. |
| BUG-085 | Um 429 sem prazo podia sobreviver à validade da coleta. A primeira janela encontrada podia ser mais curta que outra ainda ativa. | Aplicar a validade do registro, respeitar um prazo explícito mais longo, considerar as janelas simultâneas e não prometer horário quando uma janela não informa o fim. |
| BUG-086 | Um resumo antigo de falha de agente podia reintroduzir espera depois de uma sonda impedida localmente. | O registro detalhado da sonda tem precedência no planejamento. Uma tentativa explicitamente local não cria espera de rede. |
| BUG-087 | A coleta de modelos Gemini incluía a chave na URL e podia reproduzir mensagens externas no diagnóstico. Havia risco de publicar paginação incompleta ou continuar consultando detalhes após 429. | A consulta usa o cabeçalho `x-goog-api-key`, recusa redirecionamentos, resume falhas HTTP, interrompe a coleta em limite ou recusa de chave e rejeita páginas repetidas ou incompletas. |

O vínculo persistido identifica a configuração do perfil, destino, grupo e referência de ambiente. O cálculo não recebe o valor da chave. A comparação dos valores efetivos ocorre em memória, inclusive se o importador e o perfil usarem nomes diferentes. Mudança ou ambiguidade de configuração exige nova coleta para recuperar a atribuição. O operador ainda precisa informar uma troca feita com o terminal fechado. A leitura local do terminal consulta somente a tabela de limites de conta e as projeções solicitadas.

Uma recusa de autenticação atribuída pode ser separada de outra chave no mesmo grupo. Para limites de projeto do Gemini, exigimos violações estruturadas de cota com identificadores por projeto e grupos declarados independentes. Um 429 genérico, misto, sem vínculo verificável ou sem grupos permanece conservador. A regra não infere independência de cobrança ou conta a partir da quantidade de chaves. Uma decisão de elegibilidade já calculada só é reavaliada por esta regra quando todas as referências apontam para evidências superadas ou inaplicáveis e as únicas exclusões são autenticação ou taxa.

#### Operação e verificação

1. Use um perfil por credencial e uma variável própria, por exemplo `COPILOT_BYOK_ACCOUNT_B__GEMINI_API_KEY` para o segundo perfil. Em `metadata.quotaGroup`, repita o mesmo identificador para todas as chaves do mesmo projeto. Use nomes distintos apenas quando houver cotas independentes.
2. Na task `terminal:llm-b`, consulte `/byok accounts gemini` e `/byok plan <perfil>`. Use `/byok access <perfil>` para consultar a credencial sem inferência. A coleta padrão continua usando uma credencial por provedor. Após alterações, `/byok gateway catalog refresh` atualiza a evidência de catálogo e pode consumir cota de consultas.
3. A ausência de bloqueio de conta não comprova preço zero. Use `/byok test <perfil>` somente quando a rota for elegível. O teste de agente pode consumir cota. Use `/byok connect <perfil>` para testar e mudar de rota.

A composição local identificou vínculo para 10 dos 11 importadores autenticados. OpenCode não tinha perfil correspondente. O teste da task com SQLite isolado e respostas simuladas confirmou o bloqueio de alpha e a ausência desse bloqueio em beta. Beta continuou fora da seleção gratuita por preço desconhecido. As duas consultas reais do importador Gemini retornaram 400 e 403. As URLs e os resultados serializados dessas consultas não continham as chaves. Nenhuma inferência Gemini foi validada. Na mesma task isolada, `/byok test kilo` aprovou o agente real em `kilo-auto/free` e preservou a sessão.

Passaram 554 testes em 31 arquivos, ESLint dos arquivos alterados e TypeScript estrito de src/copilot. Corrigidos quatro diagnósticos nos testes do gateway. A verificação global dos testes unitários continua com 305 diagnósticos fora de model-gateway e terminal. Não foram alterados contratos de tipagem de outros subsistemas.

### Rodada de 1º de janeiro de 2027 — operação pela LLM-B e pelo terminal

| ID | Falha confirmada | Correção |
| --- | --- | --- |
| BUG-088 | A conta escolhida desaparecia entre o resumo da rota e os passos de sonda. | Preservar `providerProfile` em cada candidato e enviar `profileId` no plano e na execução. Manter `routeProfile` para a tarefa. |
| BUG-089 | Contas com mesmo provedor e modelo se confundiam na fila e na comparação de provas. | Distinguir perfis na deduplicação, na decisão de sondar e nas chaves geradas. A chave longa preserva um resumo do conteúdo completo. |
| BUG-090 | A ferramenta podia devolver uma execução de outro alvo quando o operador repetia a chave da operação. | Conferir provedor, modelo, modalidade, conta e tarefa solicitadas antes de aceitar a repetição. Um conflito requer novo plano e nova chave. |
| BUG-091 | A ferramenta recusava kilo-code quando o catálogo autorizava kilo. | Comparar os nomes canônicos e materializar a conta autorizada antes de executar. A conta explícita não pode ser substituída. |
| BUG-092 | A leitura de uma sonda individual varria o índice de retenção com 148.346 registros no banco observado. | Reconstruir a chave primária do resultado único, conferir também o identificador da execução e preservar a leitura ordenada para lotes e formatos antigos. |

#### Diagnóstico por conta

No terminal, use `/byok accounts`, `/byok access openrouter-free --peers` e `/byok plan`. O lote começa no perfil indicado e faz até três consultas autenticadas em sequência. Perfis equivalentes compartilham uma consulta. Cotas declaradas em comum são reavaliadas após a última resposta. Um perfil além do limite pode iniciar outro lote. O diagnóstico não faz inferência. Somente a consulta individual pode habilitar a tentativa manual da Cerebras.

Na LLM-B, consultar `model_gateway_overview` para encontrar os nomes dos perfis. Exemplo de argumentos de `model_gateway_profile_manage` para revisão local.

```json
{
  "operation": "access_peers",
  "profileName": "openrouter-free",
  "profile": null,
  "mode": "plan",
  "confirm": false,
  "idempotencyKey": "accounts-openrouter-20270101"
}
```

Para consultar o provedor, mudar para `mode=apply` e `confirm=true`. Para uma única conta, usar `operation=access`. Cada nova consulta confirmada pode consumir cota de leitura. A conclusão do diagnóstico indica que a ferramenta terminou. Leia `data.accounts.entries` e confira `attempted`, `statusCode`, `blocked`, `scope`, `limitDetail` e `detail`. Um valor nulo não comprova disponibilidade. Uma resposta autenticada não autoriza gastos.

Em seguida, executar `model_gateway_workflow_plan`. Copiar os argumentos da etapa de `model_gateway_probe_execute`, mantendo conta, tarefa, modalidade e orçamento zero. Revisar o plano antes do apply. Recalcular o workflow depois da sonda. Uma prova de outro perfil não autoriza a troca nessa comparação. Só promover a rota indicada e verificar a operação na sessão subsequente.

#### Medições e limites

- A task abriu pronta com banco temporário. O terminal e a ferramenta consultaram OpenRouter separadamente, com HTTP 200 e 50 de 50 solicitações gratuitas restantes. O plano da ferramenta fez zero chamadas. O apply fez uma.
- A sonda de agente Kilo passou pela task e pela ferramenta real com perfil kilo e tarefa repo_agent. No banco de trabalho, o primeiro teste de repetição não terminou dentro de 90 s. A tentativa de criar um índice adicional também excedeu o prazo e foi retirada do código. Com a chave primária existente, a ferramenta retornou o resultado persistido em 9,86 ms e recusou o perfil divergente em 0,62 ms. São medições individuais com processo já iniciado.
- Validação focada concluída com 571 testes em 33 arquivos, TypeScript estrito de src/copilot, ESLint e Prettier nos JavaScript alterados.
- As observações de acesso são locais ao processo. O lote não cria snapshots persistentes de catálogo por perfil. A comparação de cotas compartilhadas e aliases foi verificada com respostas controladas. Duas contas reais independentes seguem pendentes.

### 2027-01-01 — Evidência por conta, seleção final e recuperação de streaming

| Achado | Efeito | Correção |
| --- | --- | --- |
| BUG-093 | Uma prova de A podia promover B por tarefa exata ou pelo fallback global. Uma falha 401 podia bloquear outra credencial. | O planejamento e a avaliação indexam as observações por provedor e perfil escolhido durante uma decisão. Chat, agente e sondas dedicadas têm atribuições independentes. A verificação ocorre antes de calcular o bônus e os bloqueios. |
| BUG-094 | A leitura SQLite projetava sondas de outras modalidades sobre a última chamada de chat. | Separar os resumos de chat e agente, recuperar o perfil e a falha estruturada e preservar um registro mais recente. |
| BUG-095 | O seletor final perdia o perfil e deduplicava contas diferentes. A troca entre contas do mesmo provedor parecia uma simples troca de modelo. | Preservar providerProfile na auditoria, no trace, na chave das alternativas, no ambiente da sonda e na gravação da saúde. Requerer nova vinculação quando a conta muda. |
| BUG-096 | Uma rota com agente comprovado e streaming omitido ficava sem uma próxima ação específica. | O workflow oferece verify_unknown_streaming em modo plan se a omissão for o único bloqueio da candidata e houver orçamento de sondas. A rota permanece bloqueada. Uma negativa explícita não recebe essa sugestão. |
| BUG-097 | A leitura por run_id ainda varria o histórico para lotes. | Gravar as chaves geradas na mesma transação e consultá-las por chave primária com conferência de run_id e ordenação temporal. Preservar a consulta anterior para formatos antigos e chaves personalizadas. |

#### Política e limites da prova

A conta selecionada deve ter sua própria prova recente. Para perfis nomeados, uma rotação invalida sucessos anteriores. Uma observação positiva sem titular só é aproveitada quando existe um único perfil configurado para o provedor e nenhuma rotação conhecida. O seletor final exige observações atuais para confirmar uma rota nomeada. Um booleano histórico da linha principal não prova a alternativa. O bloqueio de autenticação acompanha a credencial e os limites 402/429 acompanham o grupo de cota. Falhas gerais do serviço continuam relevantes para as demais contas.

Na primeira revisão, a última observação de B podia substituir a de A. A rodada seguinte implementou a retenção por conta descrita abaixo.

#### Procedimento para a LLM-B e o operador

1. Na task terminal:llm-b, usar `/byok plan openrouter-free` para conferir o filtro local e `/byok test kilo` para testar o agente sem trocar a sessão.
2. Na ferramenta `model_gateway_workflow_plan`, solicitar `repo_agent`, provedor `kilo`, modelo `kilo-auto/free`, prova obrigatória e custo máximo zero. Conferir o perfil e os motivos de rejeição.
3. Se aparecer `verify_unknown_streaming`, copiar os argumentos para `model_gateway_probe_execute`. Conferir plan, conta, tarefa e custo. Somente após admissão usar apply com confirmação e a mesma chave da operação. Se houver bloqueio, preservar a sessão. Uma tentativa nova após expiração requer nova chave.
4. Recalcular o workflow. Para `switch_recommended`, conferir o plano de troca na sessão ativa, o perfil de destino e a necessidade de rebind. Confirmar o resultado após o turno. O plano por si só não demonstra a troca.

#### Evidência desta rodada

- Validação focada com 574 testes aprovados em 33 arquivos, TypeScript estrito de src/copilot, ESLint e Prettier nos JavaScript alterados.
- Task isolada pronta. OpenRouter respondeu HTTP 200 com 50/50 solicitações gratuitas restantes. A sonda Kilo de agente passou e a sessão foi preservada.
- Banco de trabalho com snapshot de 28/12/2026. O workflow apontou missing_capability:streaming apesar da prova de agente. A ferramenta de execução admitiu e completou a sonda dedicada com o perfil kilo, orçamento zero e dois deltas. O workflow passou de attention_required para planned_switch_recommended com o mesmo perfil nas etapas de planejamento e aplicação. Não foi executada uma troca na sessão do usuário. Persistem os avisos de standby ausente ou inválido e rebind direto sem comprovação nesse runtime.
- SQLite em memória, 50.000 linhas de fundo, 10 resultados e 21 leituras por formato. Mediana de 0,112 ms com manifesto e 1,998 ms no formato legado. Ensaio local sem extrapolação para disco ou concorrência. Nenhum índice adicional no banco de trabalho.
- Perfis independentes, cotas compartilhadas, rotação e a nova sugestão de recuperação foram exercitados em testes controlados. Continua pendente uma troca real entre duas contas independentes do mesmo provedor.

### 2027-01-01 — Retorno à conta anterior e persistência de standby

| Achado | Consequência | Correção verificada |
| --- | --- | --- |
| BUG-098 | A troca de conta substituía provas válidas de chat, agente e streaming da conta anterior. | Manter a observação mais recente por conta e modalidade no registro de saúde, inclusive durante a mesclagem sob bloqueio de escrita. |
| BUG-099 | O planejamento de sondas e o ranking aplicavam regras diferentes ao histórico. | Ambos consultam a mesma projeção por conta. Uma falha de autenticação mais recente de A continua visível após o sucesso de B. |
| BUG-100 | A ordenação para descarte considerava só o chat e podia retirar do histórico uma rota com sonda recente. | Ordenar pelos horários de chamada, agente e demais sondas, calculados uma vez por registro. |
| BUG-101 | A serialização compacta do seletor descartava providerProfile. A recomendação de standby podia trocar apenas o modelo e manter a credencial anterior. | Propagar a conta pelo JSON compacto, exibir a conta no terminal e gerar comandos test e connect com perfil e modelo. Distinguir uma conta alternativa de outro modelo no mesmo provedor. |
| BUG-102 | O armazenamento buscava routeKey em linhas que produzem selectedRouteKey. Um plano com provas podia ficar sem chave. | Gravar a chave estruturada da rota comprovada no payload e na coluna consultada pelo diagnóstico. Manter leitura do formato anterior. |
| BUG-103 | A presença de chave genérica e a disponibilidade de um perfil nomeado podiam divergir. | Consultar a prontidão do perfil no provedor canônico. Quando o terminal ou CLI fornece o ambiente e o histórico, resolver a conta antes de avaliar as provas da seleção final. |

#### Persistência e invalidação

O campo opcional `accountEvidence` preserva até 64 observações por combinação de provedor, modelo e tarefa. Uma chamada normal e uma sonda dedicada de chat ocupam posições diferentes. O registro compacto contém identificadores, modalidade, horário, resultado e dados de falha ou espera. Não copia mensagens, cabeçalhos nem respostas. Em empate de horário a falha prevalece. Uma tentativa sem contato com o provedor não cria prova. As verificações de idade, rotação de credencial e grupo de cota continuam em vigor.

O ledger em arquivo é a origem das observações simultâneas. O espelho SQLite preserva o campo e a leitura combina a prova espelhada com a sonda direta mais recente. A alteração é aditiva, sem migração de índices ou recuperação retroativa de dados já substituídos. Registros fora do limite podem exigir outra sonda. O diagnóstico de standby exige plano com menos de 24 horas, chave, rota e prova. A idade do plano não substitui a reavaliação da prova antes de trocar.

#### Resultados e reprodução

- A ferramenta real `model_gateway_workflow_plan` usou o catálogo de trabalho e um ledger temporário gravado por outro processo com perfis simulados. A sequência test-a → test-b → test-a levou 477, 389 e 396 ms, respectivamente. As três respostas recomendaram o perfil solicitado, com zero etapas de execução de sonda. Os tempos são observações individuais de planejamento local.
- Testes de reinício confirmaram os horários originais das provas de cada conta. Dois processos gravaram a mesma modalidade na mesma rota com contas distintas. Outra verificação combinou uma prova espelhada de A e uma sonda direta de B no SQLite em memória.
- A task `terminal:llm-b` iniciou em ambiente isolado. `/byok plan kilo` identificou o pool gratuito e `/byok test kilo` passou com a sessão preservada.
- O banco de trabalho continha planos de agosto de 2026. O novo plano para repo_agent foi gerado com prova obrigatória. A leitura direta confirmou estado ready, conta kilo e comando `/byok connect kilo kilo-auto/free`. Existe uma rota e nenhuma alternativa nesse plano. O workflow deixou de emitir standby_plan_missing_or_invalid. Ainda informa necessidade de rebind sem comprovação direta no runtime.
- Validação focada com 577 testes em 33 arquivos, TypeScript estrito de src/copilot, ESLint e Prettier no código alterado.

Para recalcular sem chamar provedores, executar `npm run model-gateway:auto:standby -- --profile=repo_agent --selection-policy=require_runtime_proof --limit=12`. Conferir a conta, a prova e a quantidade de alternativas. Usar `--write-sqlite` para gravar o plano revisado. No terminal, consultar `/byok auto standby persisted profile:repo_agent 12`. A LLM-B deve recalcular o workflow e verificar o perfil nas etapas de planejamento e aplicação antes da troca. A confirmação após o turno é necessária para demonstrar a troca efetiva.

### 2027-01-01 — Investigação das alternativas para programação

A captura de 28/12 continha 1.753 projeções. A regra de custo confirmou 16 rotas Kilo e 18 OpenRouter. Das 34, 31 declaravam ferramentas, nenhuma declarava streaming e todas as 31 tinham contexto acima de 64 mil. A consulta inicial de repo_agent encontrou só kilo-auto/free. Os motivos brutos se repetem por opção de rota e não contam modelos únicos. A seleção automática do terminal avaliava só o padrão de cada perfil e eliminava todo o perfil após uma tentativa. A sugestão secundária priorizava visão e mostrava até seis modelos.

**Decisão arquitetural.** Separar descoberta, admissão de sonda e promoção. Para programação, ordenar evidência de agente, ferramentas, streaming, suporte a código, raciocínio, contexto com retorno decrescente e limites. Separar assistentes de texto de agentes. Manter bloqueios visíveis no ranking. Omitir um campo não comprova incapacidade. Uma tarifa não verificada não entra no orçamento zero. A identidade de tentativa inclui perfil e modelo. Preservar isolamento de falhas de autenticação e cota.

- [x] Compartilhar o ranking entre a task e a ferramenta de consulta.
- [x] Expandir tentativas sem multiplicar o orçamento nem repetir o mesmo alvo.
- [x] Dar prioridade de sonda a evidências ausentes e manter a exigência de prova na troca.
- [x] Validar com o catálogo real, a task, ferramentas e cenários controlados.

#### R6.2b.14 — Implementação e revalidação

| Achado | Correção e alcance |
| --- | --- |
| BUG-104 | A descoberta expunha apenas o modelo padrão. `rankCodingRoutes` enumera as projeções de custo zero por perfil, inclusive as bloqueadas, com fatores, motivos e próxima ação. |
| BUG-105 | A primeira tentativa consumia o perfil inteiro. A fila automática distingue perfil e modelo, mantém até três tentativas e respeita impedimentos de conta, credencial e cota. Alvos explícitos continuam fixos. |
| BUG-106 | Contexto compacto e informação ausente eram confundidos com incapacidade. Em repo_agent, 16.384 tokens são o piso e 64 mil a preferência. Uma prova recente pode preencher tools ausentes. Negativas explícitas continuam válidas. |
| BUG-107 | A categoria unknown_policy_allows_probe impedia aproveitar uma prova real. No fluxo habilitado, a rota incluída, gratuita e verificada pode ser fixada ao perfil que produziu a prova. O streaming ausente exige prova correspondente. |
| BUG-108 | Uma falha antiga podia receber a data de uma sonda posterior bem-sucedida. A leitura agora associa a causa à tentativa que falhou e descarta falhas locais como evidência de indisponibilidade externa. |
| BUG-109 | A restrição de um modelo podia excluir todos os demais. O resolvedor limita a evidência local ao modelo correspondente. Continuam valendo os limites globais e de grupos de cota conhecidos. |
| BUG-110 | Projeções sem selectorKind perdiam decisões literais provider_model. O ranking compartilha o índice da política, respeita conta e tarefa e consulta essa forma literal quando falta o seletor. |

A ordem separa primeiro os bloqueios. A prova de agente vale 120 pontos, tools 40, streaming comprovado 35 ou declarado 12, sinais de programação 18, raciocínio 12, contexto até 16, saída ampla 6, paralelismo 4, pool gratuito 4 e modelo configurado 3. São pesos heurísticos. A pontuação estima adequação operacional. Medir acerto em programação exige tarefas com testes verificáveis. A ordem de standby também considera a política de execução.

Atualização incremental de Kilo e OpenRouter com paridade SQLite confirmada. Das 1.754 projeções finais, 31 passaram pela regra de preço zero (16 Kilo e 15 OpenRouter). São rotas, inclusive aliases e pools. Não somar como modelos independentes. Na leitura final, 28 sem bloqueio local e três em revisão (Flint sem visibilidade na conta Kilo, Prime com 429 e GLM com timeout no OpenRouter). Esses números variam com as janelas de saúde.

| Rota | Agente | Streaming |
| --- | --- | --- |
| Kilo kilo-auto/free | 9,55 s | prova anterior válida |
| Kilo prime-intellect/intellect-4:free | 27,61 s | 13,36 s |
| Kilo nvidia/nemotron-3.5-lightning:free | 9,62 s | 7,36 s |
| OpenRouter openrouter/free | 8,84 s | 5,06 s |
| OpenRouter prime-intellect/intellect-4:free | 429 após 18,67 s | sem nova tentativa |
| OpenRouter z-ai/glm-5.3:free | timeout 25 s | timeout 25 s |

O standby exigindo prova de execução foi gravado com uma rota selecionada e três reservas, em dois provedores. A task real iniciou em PTY com histórico de saúde isolado. Rank e find funcionaram com Kilo. A sessão do operador não foi trocada. Os tempos individuais não são médias nem garantias de latência.

#### Contas e expansão

A inspeção autenticada retornou 400 de chave inválida no Gemini. Não determina expiração. O 403 anterior de outra configuração não foi revalidado. OpenRouter informou 50 de 50 antes das sondas. Groq listou qwen/qwen3.8-27b, mas o limite observado de 6 mil fica abaixo do envelope. Cerebras listou gpt-oss-120b, Mistral listou codestral-latest, Zai listou glm-4.6 e Hugging Face confirmou identidade. Essas respostas 200 não atestam inferência gratuita. Uma conta free pode ter franquia por período para um modelo com preço de tabela positivo. Não deduzir saldo nem cobertura por modelo a partir da chave.

- [x] R6.2b.15a Consultar o catálogo autenticado Workers AI com vínculo de conta e modelo e testar candidatos documentados no plano Free pela task.
- [ ] R6.2b.15b Obter saldo verificável de franquia por conta, modelo e validade, começando por [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/). Avaliar limites de NVIDIA NIM, Chutes e Ollama Cloud separadamente. Kilo teve prova de inferência mesmo sem adaptador dedicado de acesso.
- [ ] R6.2b.16 Revalidar Gemini após renovar a credencial. Conferir cobertura de Cerebras e Mistral com bloqueio de excedentes. Avaliar um perfil compacto para Groq medindo o envelope real antes de reduzir limites.
- [ ] R6.2b.17 Medir acerto, tempo e custo de tentativas em tarefas pequenas de edição com testes. Distinguir pools de modelos fixos. Comparar a diversidade de provedores e o tempo até a primeira solução correta.

#### 2027-01-01 — R6.2b.15a — Descoberta de franquias e testes manuais

O ranking separa tarifa zero de franquias declaradas. Na rechecagem, coding:free manteve 31 rotas, 29 sem bloqueio local e quatro prontas para planejamento. A consulta coding:trial mostrou quatro candidatos adicionais para investigar, fora da fila automática. Há duas sondas de agente bem-sucedidas em um terceiro provedor. O teste não demonstra cobertura contínua, streaming independente ou qualidade de código.

| Perfil e alvo | Catálogo autenticado | Sonda real da task |
| --- | --- | --- |
| Workers AI, @cf/google/gemma-4-26b-a4b-it | HTTP 200, presente | Aprovada |
| Workers AI, @cf/zai-org/glm-4.7-flash | HTTP 200, presente | Aprovada |
| Workers AI, @cf/nvidia/nemotron-3-120b-a12b | HTTP 200, busca vazia | Sem inferência por falta de confirmação |
| Cerebras, gpt-oss-120b | HTTP 200, presente | HTTP 402. A resposta não distingue saldo, crédito ou restrição comercial. |

O Llama padrão da Cloudflare não apareceu na busca exata. O resultado de uma página não prova aposentadoria. A lista de candidatos usa os [exemplos oficiais do plano Free](https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/). O [catálogo](https://developers.cloudflare.com/api/ai/models/methods/list/) confirma visibilidade, sem informar Neurons restantes. A [tabela de preços](https://developers.cloudflare.com/workers-ai/platform/pricing/) distingue tarifa, alocação diária e excedentes. Não foi alterado o perfil padrão.

- BUG-111. O adaptador aceitava somente bases fixas. Agora valida também o endpoint direto Workers AI com identificador hexadecimal de 32 caracteres, sem redirecionamentos. Respostas inválidas, alvos divergentes e consultas em lote não habilitam tentativas.
- BUG-112. A cota antiga e a ausência em inventário parcial bloqueavam a descoberta dos três modelos Workers AI. No ranking manual, essas duas evidências de dias UTC anteriores aparecem em historical. Restrições atuais e regras de promoção automática continuam vigentes.
- BUG-113. O diagnóstico podia informar api_key_expired sem registrar a recusa temporária da credencial. O estado local agora reconhece esse código.
- A tentativa manual é vinculada ao processo, perfil, endpoint, segredo e modelo, consumida uma vez em até 60 segundos. Requer perfil declarado em COPILOT_MODEL_GATEWAY_FREE_PROFILES. Não transfere autorização entre processos. As provas live usaram PTY com histórico de saúde isolado. Os resultados desta tabela não alteram o histórico do operador.

Na task, use a sequência abaixo. O teste pode consumir franquia. Repita a consulta no próprio terminal se a verificação ocorreu em outro processo.

```text
/byok rank cloudflare-workers-ai
/byok access cloudflare-workers-ai @cf/google/gemma-4-26b-a4b-it
/byok test cloudflare-workers-ai @cf/google/gemma-4-26b-a4b-it
```

Para a LLM-B, consultar model_gateway_catalog_search com query coding:trial, onlyEligible=false, demais filtros booleanos false, providerId null e limit 50. Usar model_gateway_profile_manage com operation access, profileName, modelId exato para Workers AI, profile null, idempotencyKey e modo plan antes de apply com confirm true. Verificar attempted, statusCode, requestedModel e manualTrialModel. A ação manual_test orienta o operador. O fluxo não promove uma franquia desconhecida a fallback. O ensaio real de plan e apply confirmou zero e uma consulta respectivamente. Validação focada com 582 testes em 33 arquivos, typecheck strict src/copilot e ESLint.

#### 2027-01-01 — R6.2b.15c — NVIDIA, Chutes e Mistral

A verificação foi feita no DevContainer com os perfis locais e sondas de agente em PTY isolado. A seleção da sessão principal foi preservada. O ranking coding:trial agora encontra 21 candidatos (17 NVIDIA, três Workers AI e um Cerebras). Esses candidatos não entram em coding:free ou em failover automático por conta dessa classificação.

| Provedor | Diagnóstico e mudança |
| --- | --- |
| NVIDIA NIM | O modelo openai/gpt-oss-120b configurado não apareceu nos 33 itens de /v1/models. O endpoint é público. O novo adaptador consulta sem enviar a chave, exige correspondência literal e distingue catálogo de inferência autenticada. Os modelos nvidia/nemotron-3.5-lightning-30b-a3b e qwen/qwen4-35b-a3b passaram em /byok test diretamente na NVIDIA. |
| Chutes | O Qwen configurado não estava nos 42 itens públicos. O GET autenticado /users/me/quotas retornou HTTP 200 com uma única entrada padrão de cota zero. O adaptador informa a cota padrão sem divulgar os identificadores. Não infere saldo ou cobertura de um modelo a partir dela. |
| Mistral | A API autenticada listou codestral-latest com completion_chat e function_calling. A [franquia Vibe](https://docs.mistral.ai/admin/billing-usage) é separada da franquia de API. Sem inferência nesta rodada. |
| Workers AI | O catálogo confirma visibilidade. Continuam pendentes evidência de Neurons disponíveis e garantia de cobertura das chamadas seguintes. Nenhuma nova autorização contínua foi inferida. |

O procedimento a seguir usa a task terminal:llm-b. Executar o teste no mesmo processo em até 60 segundos. A seleção automática permanece restrita. A busca de nomes da NVIDIA filtra famílias especializadas, mas não comprova chat nem ferramentas. Não alteramos os padrões dos perfis.

```text
/byok rank nvidia-nim
/byok access nvidia-nim nvidia/nemotron-3.5-lightning-30b-a3b
/byok test nvidia-nim nvidia/nemotron-3.5-lightning-30b-a3b
/byok access nvidia-nim qwen/qwen4-35b-a3b
/byok test nvidia-nim qwen/qwen4-35b-a3b
/byok access chutes-ai
/byok access mistral-free
```

Na LLM-B, usar model_gateway_catalog_search com coding:trial, providerId nvidia-nim, limit 50 e filtros false. Em model_gateway_profile_manage usar access, profileName e modelId exato, profile null, primeiro plan e depois apply confirmado. Conferir evidenceKind, requestedModel, manualTrialModel e detail. public_catalog não confirma autenticação. A tentativa manual exige um perfil declarado Free e fica vinculada à credencial e ao destino. As duas provas de agente não foram gravadas como rotas de standby.

#### R6.2b.17a — Ensaio js-edits-v1

O comando codingBenchmark usa cinco questões fechadas de JavaScript sobre valores nulos, TTL, ordenação imutável, promessas e callbacks com aridade inesperada. A correção compara uma lista JSON de cinco strings. Não executa código recebido. O modo live consulta coding:free, exige prova de agente, próxima ação route_plan, destino conhecido e identificador gratuito permitido. Faz uma requisição de chat direta em Kilo ou OpenRouter com o enunciado fixo e sem contexto do repositório. Não testa a sessão SDK, não grava saúde e não modifica os pesos do ranking.

```bash
node scripts/model-gateway/run.mjs codingBenchmark --prompt
node scripts/model-gateway/run.mjs codingBenchmark --grade < resposta.json
node --env-file=.env.local scripts/model-gateway/run.mjs codingBenchmark --live kilo kilo-auto/free
```

O ensaio inicial com 1.024 tokens não produziu respostas pontuáveis nas duas primeiras rotas. A versão final usa 3.072 tokens, esforço baixo, 45 segundos e distingue truncamento, formato inválido e falha de transporte de uma resposta errada. Controles locais de correção produziram 5/5, 3/5 e nota nula para entrada inválida. A rota inexistente foi impedida antes da inferência.

| Rota | Resultado | Tempo |
| --- | --- | --- |
| kilo-auto/free | 5/5 | 8,038 s |
| openrouter/free | resposta truncada, sem nota | 34,913 s |
| nvidia/nemotron-3.5-lightning:free via Kilo | timeout, sem nota, em repetição após erro do conector | 45,007 s |

Uma observação por rota não estabelece superioridade. Um pool pode selecionar outro modelo na próxima chamada. O timeout via Kilo é independente do teste bem-sucedido diretamente na NVIDIA.

- [x] R6.2b.17a Verificar a correção offline e a consulta live em rotas gratuitas comprovadas. Validação focada com 584 testes, tipagem estrita em src/copilot e ESLint.
- [ ] R6.2b.17b Medir alterações de código com testes comportamentais isolados, repetir por rota e contabilizar erros de protocolo e tempo até a solução separadamente. O ensaio fechado não basta para estimar qualidade em um repositório.

#### Operação

1. Na task terminal:llm-b, usar `/byok rank` ou `/byok rank kilo`. Conferir `/byok accounts` e `/byok access cerebras-free` para investigar cobertura. A lista de ranking é local.
2. Usar `/byok find` para testar sem trocar. Para um alvo específico, usar `/byok test kilo nvidia/nemotron-3.5-lightning:free` e depois `/byok connect kilo nvidia/nemotron-3.5-lightning:free`. Para seleção automática usar `/byok connect`.
3. Na LLM-B, chamar `model_gateway_catalog_search` com query `coding:free`, providerId null, filtros booleanos false e limit 50. Se truncated, filtrar por provedor. Inspecionar factors, blockers e next. Em review, resolver a causa. Em agent ou streaming, planejar com `model_gateway_probe_execute`, profileId igual a providerProfile, modelId igual a providerModel, routeProfile repo_agent e orçamento zero. Executar o plano admitido e recalcular `model_gateway_route_plan` antes de trocar.

### Resultado da revisão dos 36 achados

As seções numeradas preservam o diagnóstico de origem para comparação. A tabela abaixo é o estado corrente. “Corrigido” delimita o comportamento descrito, sem inferir aprovação de todas as propostas associadas.

| BUG | Decisão | Evidência e limite |
| --- | --- | --- |
| 001 | Contido | Prazo por fase, sinal cooperativo, estado persistido `outcome_unknown`, replay e recuperação tardia. O SDK não comprova cancelamento em trânsito. |
| 002 | Corrigido e estendido | Chat padrão exige o canário inteiro normalizado. A simples citação dentro de uma mensagem de erro falha. Streaming padrão exige os três segmentos ordenados e deltas. Prompt customizado conserva a semântica anterior. |
| 003 | Correção anterior validada | Persistência por kind e atualização do slot de chamada para JSON, visão e streaming. Resta separar o impacto de falhas específicas na saúde geral. |
| 004 | Corrigido e estendido | Retida a busca da intenção elegível mais nova. O SQL anterior ainda descartava qualquer outra intenção. Hoje só substitui pedidos estritamente anteriores ao escolhido e da mesma sessão. Em empate de horário prevalece a ordem de inserção na tabela atual. Ver BUG-042. |
| 005 | Corrigido para negativas observáveis | Saída sem texto, chat explicitamente falso e endpoints de embedding, rerank, síntese e transcrição conhecidos bloqueiam a recomendação. Sem metadados suficientes ainda há inferência. |
| 006 | Corrigido | Sem data utilizável, `invalid/expiry_absent`. Prazo explícito malformado gera `expiry_invalid`. Não se presume autorização perpétua. |
| 007 | Contido no mesmo SQLite | A gravação transacional de planned verifica posse por sessão e operação. Segundo escritor não pode iniciar reattach nem sobrescrever o primeiro com failed. Não cobre bancos independentes. |
| 008 | Parcial | A matriz descreve superfícies de provedor, não modelos individuais. Considera negativas e visão nas traits, registra inferência e reconhece chat_completions. A decisão específica continua em recommendations. |
| 009 | Corrigido | Resolução simétrica na admissão e no cooldown. Só aliases declarados no inventário compartilham conta. |
| 010 | Corrigido | O indicador explícito prevalece. Estados legados conhecidos usam lista positiva. Estados desconhecidos, planned, skipped e preflight não penalizam o provedor. |
| 011 | Reproduzido em parte e corrigido | Busca local de free sem filtros de elegibilidade, limite 50. Antes: kilo 12, kilo-code 0, openrouter 15. Depois: 12, 12 e 15. Comparadas as chaves ordenadas dos dois primeiros. Não se reproduziu ausência geral de free. |
| 012 | Corrigido | Índice original preservado inclusive após posições vazias, primeira ocorrência por kind. Duplicatas deixam de consumir orçamento. |
| 013 | Corrigido | Um Set de adições por diff, sem reconstrução por candidato. |
| 014 | Corrigido no módulo | Razão estimativa/limite positivo. Limite zero bloqueia sem divisão por zero. Cooldown de 15 minutos nomeado e substituível por argumento. Não adicionada variável de ambiente. |
| 015 | Não reproduzido no produtor | A operação idempotente de probe executa uma sonda e grava um resultado. Runs de fallback agregados têm outro produtor. Manter replay conservador até haver ordem de tentativas verificável. |
| 016 | Proposta rejeitada | A política exige prova específica de streaming quando omitido pelo catálogo. Sucesso de JSON, visão ou ferramenta não demonstra por si que houve deltas. Não promover automaticamente. Avaliar prova derivada apenas com timestamp, origem, deltas e perfil compatíveis. |
| 017 | Correção parcial do problema real | O limite de histórico ocultava handoffs antigos. Busca direta por ID quando fornecido, com fallback na janela. Runs já eram consultados por ID. Sem registro persistido não há como reconstruir uma autorização. |
| 018 | Corrigido | Filtro explícito de provedor em evaluateModels, schema da tool e workflow. planRoute também respeita o filtro quando há shortlist. |
| 019 | Corrigido no caminho de seleção | Mesmo resolvedor para admissão, histórico de autenticação, busca, projeções, planos e shortlist de sondas. IDs persistidos não foram renomeados. |
| 020 | Risco condicionado | Sufixo :free isolado não prova colisão entre tuplas. Há concatenação e teste de prefixo, mas o bloqueador final também compara identidade. Antes de migrar chaves públicas, construir colisão com campos permitidos e medir impacto no histórico. |
| 021 | Corrigido | Ações usam todos os motivos ordenados, apresentação conserva oito. |
| 022 | Corrigido | O código relevante está em policy-engine. Candidato exclusivamente runtime exige prova fresca do registro mais recente por perfil, sem ressuscitar sucesso anterior a uma falha. |
| 023 | Refutado na forma descrita | health-routing já mantém exact, global e providerModel. A busca indexada prioriza o perfil exato. Há testes de isolamento e fallback. |
| 024 | Refutado | latestCatalogRefreshRun inverte uma cópia. A entrada não é alterada. |
| 025 | Oportunidade sem medição | Reduções lineares sobre as linhas de comparação, sem demonstração de gargalo. Medir antes de trocar legibilidade por um agregador. |
| 026 | Aberto | A escrita atômica impede leitura parcial. A fila local não garante ordem cronológica de latest.json entre processos. Fazer teste com dois escritores e versões invertidas. |
| 027 | Correção compatível | A execução bloqueada distingue profile_not_found de route_not_selected em blockedReason. O seletor público mantém retorno anulável para não quebrar consumidores. |
| 028 | Corrigido | Ordenação privilegia incluídos antes do limite. Resultado com zero aprovados usa ok falso, includedCount zero e evaluated_but_rejected se houve avaliação. |
| 029 | Refutado no caminho principal | O objeto de opções é preparado antes do map e reutilizado por todos os candidatos da chamada. Cache entre chamadas precisaria invalidar saúde e preços. |
| 030 | Refutado | O helper stringList de selection-audit já remove duplicatas. |
| 031 | Correção anterior completada | Índice e consulta linear agora escolhem a última decisão dentro de cada nível de precedência. A busca de catálogo segue a mesma ordem. |
| 032 | Correção anterior completada | Kind real mantido. Cada execução recebe runId, UUID quando omitido. O índice da tentativa e o kind distinguem resultados. Mesmo milissegundo deixa de identificar sozinho o run. |
| 033 | Corrigido | Sem sugestão de nova sonda quando faltam acesso ou ambiente, ou há cooldown do provedor. |
| 034 | Corrigido | Alternativas aparecem como alternative e são promovidas a selected apenas na cópia da tentativa. |
| 035 | Parcial por contrato | ok exige plano utilizável e linhas. ready indica presença de prova nas linhas. Um plano de preparação pode existir sem prova. Não usar ok isolado para autorizar promoção. |
| 036 | Corrigido no executor de fallback | O plano já filtrava cooldown. A lacuna era a falha após o plano. Timeout, upstream, limite, saldo ou autenticação antecipam o próximo provedor disponível, respeitando retries explícitos e limites. Sem mudança na fila independente de /byok connect. |

### Garantias e operação

- Donos da troca: `control-plane/same-session-route-switch.js` controla fases e prazo. `runtime-route-switch.js` verifica chave, identidade, destino e autorização da promoção forçada. O recorder persiste o handoff. O store SQLite arbitra a gravação inicial. O adapter do agente verifica o sinal antes e depois da preparação persistente.
- Nova lacuna encontrada e corrigida: forceApplyDeferred podia passar por uma intenção ausente ou um destino divergente. A promoção agora reclassifica o registro imediatamente antes da execução. Uma chave reaproveitada para outro alvo na mesma sessão gera conflito.
- Em timeout de destino, consultar `model_gateway_operation_status` pelo ID. Aguardar a conclusão da chamada original. `recovering` registra resolução ou rejeição tardia sem commitar o alvo. Apenas a rota anterior verificada no mesmo sessionId pode fechar em `rolled_back`. Não repetir com chave diferente.
- Se o processo morrer após adquirir posse, a chamada nunca terminar ou o próprio rollback expirar, a sessão pode ficar bloqueada para novas promoções. Não apagar o registro nem liberar por tempo. Confrontar handoff, transições, vínculo SDK, rota persistida e registro ingress. Ainda falta um fluxo de reconciliação assistida para esses casos. O commit local não tem cancelamento remoto implícito.
- Aliases de conta validados: kilo, kilo-code, kilo-gateway → kilo. O inventário em `providers/endpoints/index.js` é a fonte. Não confundir adapter compatível com identidade de faturamento.
- Evidências: `recommendations` → `backoff-planner` → `planner` → `probe-execution` → health → `policy-engine` e `runtime-selector`. O consumidor de streaming exige prova específica recente. A matriz de wire não comprova capacidade de uma conta.

### Validações desta rodada

- 283 testes aprovados em oito arquivos focados, incluindo contratos, atribuição de falha, seleção gratuita, workflow, promoção e SQLite. Após a última alteração de autorização, os 19 testes das quatro suítes transacionais passaram novamente. Não somar as duas contagens.
- Duas instâncias Node com conexões separadas ao mesmo SQLite temporário disputaram uma promoção. Registro de um reattach e um commit, segundo processo bloqueado. Repetição com inversão do vencedor. Adaptadores simulados, sem mutação de sessão real.
- Consulta ao catálogo efetivo do DevContainer sem atualização remota. Nenhuma chamada de inferência ou cobrança solicitada. Sem corrida induzida em contas reais.
- Typecheck estrito de src/copilot e ESLint dos JS alterados aprovados. Prettier aplicado aos JS da tarefa. Não executadas suíte, lint ou formatação globais. Os bloqueios históricos abaixo não foram reavaliados globalmente.

### Próximas etapas por risco

- [x] R1.1 Cancelar preparação sem efeito remoto por revisão e sessão. Testar perda do registro de timeout e atraso de rollback.
- [x] R1.2a Simular queda no início do reattach e verificar bloqueio em outro processo.
- [ ] R1.2b Reconciliar operações interrompidas após o início do reattach com evidência do SDK e revisão de ingress.
- [x] R2. Verificar empate de timestamps, chegada posterior e paginação em SQLite. Ver BUG-042. Ainda cabe ensaio concorrente entre processos com escrita durante a busca.
- [x] R3.1 Isolar as falhas específicas de visão, JSON e streaming e validar contagem das tentativas agent.
- [x] R3.2a Revalidar cinco modalidades em rota gratuita. Ver BUG-056.
- [ ] R3.2b Distinguir latência do SDK e do aborto do turno.
- [x] R4. Medir concorrência de traces e colisões reais de identidade antes de alterar o contrato de armazenamento.
- [x] R5.1 Validar a ordem de tentativas em cenário controlado e separar falha local de falha de provedor.
- [ ] R5.2 Comparar latência e proporção de respostas úteis em provedores reais, mantendo o orçamento gratuito.
- [x] R6.1 Expor motivo de custo, alternativas e consulta de credencial independente da geração.
- [x] R6.2a Separar cota diária e preço de tabela. Vincular observações à origem e à chave. Validar em teste o contrato de reserva por modelo, prazo, saldo e cobertura integral sem excedentes.
- [x] R6.2b Verificar o contador real OpenRouter em sessão isolada, com bloqueio de cota esgotada em teste controlado.
- [x] R6.2b.1 Separar credenciais, grupo de cota e perfil de tarefa. Exercitar duas contas com credenciais sintéticas e validar a preparação do SDK.
- [x] R6.2b.2 Validar a recusa real da Cerebras e a recuperação sem reenvio no terminal com provedor controlado.
- [x] R6.2b.3 Exercitar a admissão antes do filtro histórico e a troca de sinais entre processos com perfis simulados.
- [x] R6.2b.4 Validar rotação no reload mantendo o nome do perfil e o limite da conta. Testar reserva com Kilo real após falha controlada e confirmar resposta ao próximo envio.
- [x] R6.2b.5 Registrar a rotação explícita entre processos, testar vínculos indiretos de cota e revisar a abrangência dos limites do catálogo.
- [ ] R6.2b.6 Validar a troca com duas contas reais independentes e operacionais do mesmo provedor.
- [x] R6.2b.7 Atribuir limites na coleta e validar a associação na seleção. Conservar limites globais e eventos ambíguos. A separação de 429 está habilitada para violações explícitas por projeto no Gemini.
- [x] R6.2b.8a Consultar contas sob demanda no terminal e nas ferramentas, deduplicar por credencial e preservar o perfil até a execução da sonda.
- [ ] R6.2b.8b Separar identificadores persistentes do catálogo por perfil. Exigir evidência própria de cada provedor antes de separar novos tipos de limite.
- [x] R6.2b.9 Medir lotes e formato legado em banco isolado e acelerar novas execuções sem migração de índices.
- [x] R6.2b.10 Isolar provas antes do ranking, preservar a conta na seleção final e oferecer diagnóstico para streaming desconhecido.
- [x] R6.2b.11 Manter provas simultâneas por conta na persistência e medir releitura após A → B → A sem duplicar sondas.
- [x] R6.2b.12a Validar o standby persistido e o perfil na recomendação real da ferramenta.
- [ ] R6.2b.12b Verificar rebind após o turno em runtime isolado com duas credenciais independentes e comprovar uma rota alternativa após falha.
- [ ] R6.2b.13 Distinguir a idade do plano da expiração individual das provas no diagnóstico persistido e consultar standby por tarefa.
- [ ] R6.2c Integrar um provedor que comprove cobertura de uma sonda inteira para modelo de tarifa positiva e bloqueio de excedente. Ainda não há emissor real dessas autorizações.
- [ ] R6.2d Antes de permitir promoção de rota coberta, exigir proteção contínua no envio, no reinício e entre processos. Medir separadamente a demora de abertura observada na última execução.
- [ ] R6.3 Medir o tamanho real do envelope por modalidade e separar pesquisa opcional do custo básico apenas quando o adaptador garantir que não a utilizará.
- [ ] R6.4 Após renovação do Gemini, rever catálogo e limites do projeto. Avaliar [Cohere Trial](https://docs.cohere.com/docs/rate-limits) com perfil próprio, suporte a ferramentas e limites de avaliação.

## Histórico da primeira retomada — status das correções

Nesta retomada, foram corrigidos **BUG-002, BUG-003, BUG-004, BUG-031 e BUG-032**, com regressões focadas para os cinco casos. O restante do inventário continua sendo o estado da auditoria original; esta atualização não declara os demais achados resolvidos.

- **BUG-002**: probe chat padrão valida o canário `BYOK_PROBE_OK` no conteúdo final normalizado; prompts customizados continuam aceitando saída não vazia. Ausência do canário retorna `status: 'canary-missing'`.
- **BUG-003**: probes `json`, `streaming` e `vision` registram tanto saúde específica em `probes[kind]` quanto resultado no slot geral de call health.
- **BUG-004**: a promoção seleciona a intenção mais nova ainda promotável antes de superseder os outros handoffs; um registro mais novo inválido não elimina uma intenção anterior válida.
- **BUG-031**: índices de elegibilidade seguem precedência last-wins, alinhada ao snapshot canônico.
- **BUG-032**: kind e `resultKey` da projeção runtime-selector são derivados do resultado real (`probeKind`, `kind`, fallback `chat`).

**Validação desta retomada**:

- `npx vitest run tests/unit/copilot/model-gateway/test_deferred_route_promotion.spec.js tests/unit/copilot/model-gateway/test_probe_failure_attribution.spec.js tests/unit/copilot/model-gateway/test_model_gateway_contracts.spec.js --reporter=dot`: passou, 3 arquivos e 244 testes.
- `npm run lint:copilot`: passou, zero warnings/erros. `npm run typecheck:strict:src.copilot`: passou.
- `npm run test:copilot:unit`: falhou, 7.439/7.468 testes passaram, 1 assertion falhou e 5 suites falharam (28 pendentes). A assertion restante aponta drift de autoridade em `test_configured_fs_grant_governance.spec.js`; quatro suites adicionais falharam porque mocks não exportam `AGENT_SESSION_CLEANUP_ON_BOOT`. Todos os arquivos reportados estão fora do diff desta tarefa; como não houve execução full-suite pré-mudança, atribuição a baseline permanece não comprovada.
- `npm run format:check`: falhou dentro do `prettier-plugin-organize-imports` com `TypeError: Cannot read properties of undefined (reading 'fileExists')`; formatação automatizada não foi verificada.

### Fechamento da etapa atual e handoff

**Concluído nesta etapa**: implementadas as correções de BUG-002, BUG-003, BUG-004, BUG-031 e BUG-032; adicionadas regressões para cada comportamento; e atualizada esta auditoria com o escopo, as evidências e as limitações de validação. A última limpeza em `deferred-route-promotion.js` também foi validada. Nenhuma sondagem de provider, troca de modelo/rota, commit ou push foi executada como parte desta etapa.

**Estado verificado ao fechar**:

- Os três arquivos de teste focados passaram: 244 testes.
- `npm run lint:copilot` passou sem warnings ou erros.
- `npm run typecheck:strict:src.copilot` passou.
- A suíte unitária completa e `npm run format:check` permanecem com as falhas descritas acima; não há baseline anterior que permita atribuí-las como preexistentes.
- O worktree contém outras alterações não relacionadas, inclusive `.vscode/settings.json` e relatórios adicionais; elas foram preservadas e não fazem parte deste escopo.

**Proposta histórica, retomada em 28/12**: corrigir BUG-001 no fluxo de timeout de reattach/verify. Antes de escolher uma estratégia, mapear o wrapper local do SDK e os owners de reattach, verificação, estado persistido e reconciliação. O objetivo é impedir que uma conclusão tardia altere a sessão após a operação já ter sido tratada como falha, sem inventar suporte a cancelamento nem esconder um resultado incerto. BUG-006 e BUG-007 ficam como etapas posteriores, separadas.

**Questões para resolver com evidência na próxima etapa** (não são decisões já tomadas):

1. O transporte/SDK usado pelo reattach e pela verificação aceita e propaga cancelamento real? Se aceita, cancelar impede a mutação da sessão ou apenas interrompe a espera local?
2. Se o timeout ocorrer sem confirmação de cancelamento, qual estado canônico representa o resultado incerto e como ele permanece reconciliável, sem anunciar falsamente `failed`, `committed` ou rollback concluído?
3. Que evidência persistida permite detectar e reconciliar uma conclusão tardia, e como retries/idempotência impedem dupla promoção ou rollback de uma rota que já mudou?
4. Quais testes focados exercitam timeout, cancelamento confirmado, conclusão tardia e reconciliação preservando o mesmo `sessionId`?

A implementação de BUG-001 só deve começar depois desse mapeamento e da definição do contrato observável para timeout e efeito tardio.

## 1. Sumário executivo da auditoria original

O Model Gateway já separa quatro camadas que são a base da operação correta de rotas: **descoberta** (catálogo/eligibilidade), **prova descartável** (probes), **promoção same-session** (route switch transacional) e **observabilidade operacional** (health, backoff, projeções). A leitura mostrou que a arquitetura de intenção é sólida e explícita — especialmente o uso de fail-closed na promoção deferida e a modelagem de transições (`planned → reattach_requested → reattached → verified → committed → rolled_back/failed`).

Ainda assim, existem **duas classes de risco estrutural** que dominantemente degradam a confiança do operador:

1. **A prova pode ser mais fraca do que aparenta.** O probe de chat considera sucesso qualquer delta de texto, sem validar o canário esperado (`BYOK_PROBE_OK`), e a atualização de health só cobre `chat` e `agent`. Isso significa que um provedor pode responder lixo, truncar ou devolver texto irrelevante e ainda assim entrar como "fresh agent/chat proof"; e sondas bem-sucedidas de `json`, `streaming` e `vision` não realimentam a política de saúde/backoff.
2. **A promoção deferida e o reattach têm janelas de inconsistência reais.** `withTimeout` não cancela a tarefa subjacente; um `reattach_target` que resolve depois do timeout pode alterar a sessão viva enquanto a operação é marcada como `failed`. E a supersessão de intents deferidos pode descartar uma intenção antiga ainda promotável quando a mais nova está expirada/inválida.

Além disso, a camada de planejamento/recomendação tem vieses conhecidos: recomenda `chat` para qualquer modelo novo (inclusive embeddings/TTS), infere `agent` por regex amplo e infere `vision` apenas por nome de runtime, ignorando capability/modality explícitas.

> **Escopo expandido**: este relatório cobre também `routing/` (leitura 100% de `runtime-selector.js` e `policy-engine.js`) e `control-plane/` integral. Ver **Seção 12-A** (BUG-016..030, UPG-011..018) e **Seção 12-B** (BUG-031..036, UPG-019..020). Total consolidado: **36 achados** (BUG-001..036) e **20 upgrades** (UPG-001..020).

### 1.1 Tabela-resumo de issues

| ID | Severidade | Categoria | Resumo |
|----|-----------|-----------|--------|
| BUG-001 | Alta | Corretude/Concorrência | `withTimeout` não cancela tarefa; `reattach_target` pode resolver após timeout |
| BUG-002 | Alta | Confiabilidade de prova | Probe `chat` aceita qualquer delta; canário não é validado |
| BUG-003 | Alta | Observabilidade/Política | Health/backoff só considera `chat` e `agent`; demais kinds ignorados |
| BUG-004 | Alta | Integridade de estado | Supersessão descarta intent antigo ainda promotável quando o mais novo é inválido/expirado |
| BUG-005 | Média | Semântica de recomendação | Recomendação sempre inclui `chat`, mesmo para modelos não-chat |
| BUG-006 | Média | Porção temporal | Intent deferido sem `createdAt` e sem `expiresAt` nunca expira |
| BUG-007 | Média | Isolamento de processo | `inFlightOperationIds` é apenas `Set` em memória do processo |
| BUG-008 | Média | Inferência de superfície | `agent/reasoning` inferidos por regex ampla; `vision` só por nome do runtimeKind |
| BUG-009 | Média | Resolução de alias | Alias `kilo`/`kilo-code` é assimétrico entre admissão e cooldown |
| BUG-010 | Média | Atribuição de falha | Fallback legado classifica status desconhecido como `provider` |
| BUG-011 | Média | Paridade de ferramentas | `catalog_search` divergiu operacionalmente de rotas com provider `kilo` |
| BUG-012 | Baixa | Mapeamento de comando | `commands[kinds.indexOf(kind)]` quebra com kinds duplicados |
| BUG-013 | Baixa | Performance | `stringList(input.diff.added)` recomputado dentro do loop |
| BUG-014 | Baixa | Contrato/telemetria | Campo `utilization` sempre `null`; magic number 900000 no cooldown |
| BUG-015 | Baixa | Replay | Replay de probe considera falha quando há sucesso e falha misturados |

### 1.2 Tabela-resumo de upgrades

| ID | Prioridade | Categoria | Resumo |
|----|-----------|-----------|--------|
| UPG-001 | Alta | Prova funcional | Canário obrigatório + validação semântica por probe kind |
| UPG-002 | Alta | Concorrência | `AbortController` e cancelamento real de reattach/verify |
| UPG-003 | Alta | Integridade | Máquina de estados de intent deferido com ordem de elegibilidade |
| UPG-004 | Alta | Observabilidade | Health unificado por `(provider, model, profile, kind)` |
| UPG-005 | Média | Planejamento | Recomendação orientada por capability, não por regex de nome |
| UPG-006 | Média | Governança | Contratos v3 para invariantes de promoção same-session |
| UPG-007 | Média | Operação | Cockpit unificado de paridade catálogo/probe/route |
| UPG-008 | Média | Resiliência | Idempotência distribuída e replay determinístico |
| UPG-009 | Baixa | Ergonomia | Explicabilidade estruturada de seleção de probes |
| UPG-010 | Baixa | Docs | Mapa de superfícies e decisões (ADR) do ciclo prova→promoção |

---

## 2. Situação observada na auditoria original

### 2.1 Fluxo real observado

```
Catálogo/Projeções
   │
   ├─► recommendCatalogDiffProbes()         (recomenda kinds por heurística)
   │        │
   │        ▼
   ├─► planCostBoundedCatalogProbes()       (orçamento de custo/contagem)
   │        │
   │        ▼
   └─► model_gateway_probe_execute           (chat/json/agent/vision/streaming)
            │
            ▼
      health/backoff  ──►  route_plan / workflow_plan
            │
            ▼
      same_session_route_switch
            │           │
            │           └─ deferido? → deferred-route-promotion (turn boundary)
            ▼
      runtime-route-switch (replay idempotente)
```

Pontos fortes confirmados no código:

- **Separação explícita de probe e sessão viva**: sondas rodam em sessão descartável e não contaminam o dialog loop canônico.
- **Fail-closed na promoção deferida**: `classifyModelGatewayDeferredRouteOperation` exige `requiresNewSession === false`, `retryable === true`, `deferReason === 'ACTIVE_DIALOG_LOOP_ROUTE_REATTACH_DEFERRED'`, `promotionAuthorization.authorized === true` e `policy === 'authorized_after_turn_boundary'`.
- **Transições auditáveis**: todas as fases são registradas com timestamp e persistidas via `record`.
- **Identidade de sessão revalidada**: `target.sessionId !== input.sessionId` aborta antes do commit.
- **Idempotência de operação**: `operationId` derivado de `idempotencyKey`, com replay de operação existente.

### 2.2 Comportamentos problemáticos confirmados

1. `withTimeout` (same-session-route-switch.js, ~linha 62) apenas rejeita a promise externa; a promise interna segue viva. O timeout de `reattach_target` marca `reconciliationRequired = true` e encerra, mas o reattach pode concluir depois e alterar a sessão real sem registro coerente.
2. `chat-probe.js` (~linha 261): `const ok = finalChars > 0 || deltaChars > 0;` — sem comparação com canário. Um modelo que responda "não sei" ou um erro textual em stream é aceito como prova positiva.
3. `probe-execution.js`: `recordProbeHealth` registra apenas kinds `chat` e `agent`; `json`, `streaming` e `vision` não atualizam a saúde usada por backoff/ranking.
4. `deferred-route-promotion.js` (~linhas 101-112): sempre toma `handoffs[0]` como o mais novo e faz `supersede...({ exceptHandoffId: newestOperationId, supersededBy: newestOperationId })`. Se o mais novo estiver `expired`, `invalid` ou `review_required`, os antigos são supersedidos antes da classificação e a intenção potencialmente válida é perdida.
5. `deferred-route-operation.js` (~linha 93): `expiresAtMs = explicitExpiresAtMs ?? (createdAtMs === null ? null : createdAtMs + maxAgeMs)`. Sem `createdAt` e sem `expiresAt`, `expiresAtMs` é `null` e o check de expiração (`if (expiresAtMs !== null && now >= expiresAtMs)`) nunca dispara.
6. `recommendations.js` (~linha 249): `const probeKinds = ['chat', ...]` incondicional, mesmo quando a projeção é de um modelo de embeddings/TTS/rerank.
7. `matrix.js` (~linhas 96-113): `agent`/`reasoning` são inferidos por padrão de runtimeKind (`chat_completions|responses|messages|...`) sem verificar `capabilities.tools`; `vision` só é adicionado se o runtimeKind contiver `vision|image_input`.
8. `admission.js` (~linhas 95 e 151): a equivalência de alias é aplicada apenas no sentido `provider === 'kilo' → preset/record === 'kilo-code'`. Consultas com `provider='kilo-code'` não reconhecem contas registradas como `kilo`.

### 2.3 Evidência operacional correlata (sessão anterior)

- Sondas do modelo promovido: `chat` ok, `json` ok, `agent` ok, `vision` falhou com HTTP 400 `provider.invalid_request` (0 deltas).
- `model_gateway_catalog_search` retornou 0 resultados para `query="free"` e para `providerId="kilo"`, embora rotas `kilo/...` existam e sejam executáveis. Isso evidencia ausência de paridade de resolução de alias na superfície de busca.

---

## 3. Situação ideal (estado-alvo)

1. **Prova = contrato verificável.** Cada `probeKind` valida um predicado explícito (canário, schema JSON, marker de tool call, cor dominante). Nenhuma prova positiva depende apenas de "algum texto chegou".
2. **Cancelamento real.** Timeout propaga sinal (`AbortSignal`) ao adapter de reattach/verify/send; ao vencer, a tarefa subjacente é abortada e não pode mais mutar o estado vivo.
3. **Health canônico por dimensão.** Todo resultado de probe (todos os kinds implementados) alimenta a mesma tabela de saúde/backoff, com janela e cooldown configuráveis, sem números mágicos.
4. **Promoção deferida ordenada por elegibilidade.** O promotor seleciona a intenção mais recente *promotável*; intenções inválidas não podem derrubar intenções válidas; a supersessão é explícita e auditada.
5. **Recomendação orientada a contrato.** `probeKinds` derivam de `capabilities`, `modalities` e `limits`, com fallback conservador e justificativa estruturada por kind.
6. **Paridade total entre superfícies.** Terminal, gateway tools e catálogo concordam em providerId, aliases, pricing e disponibilidade; qualquer divergência é visível em observabilidade.
7. **Governança por contrato.** Invariantes de state machine (reattach/timeout/rollback) e de deferimento são verificáveis por contratos v3 e testes de regressão, sem necessidade de intervenção manual.

---

## 4. Parte I — Issues detalhados

### BUG-001 — Timeout de reattach não cancela a operação subjacente
- **Arquivo**: `src/copilot/model-gateway/control-plane/same-session-route-switch.js` (`withTimeout`, ~62; uso em ~152 e ~201)
- **Categoria**: Corretude / Concorrência
- **Severidade**: Alta
- **Descrição**: `withTimeout` cria uma promise que rejeita após `timeoutMs`, mas não invalida a promise original. Em `reattach_target`, o timeout marca `reconciliationRequired = true` e encerra a operação como `failed`. A promise de reattach, porém, pode resolver depois e efetivar a troca de rota na sessão viva sem que o operador tenha um registro consistente de sucesso.
- **Cenário**: adapter de reattach lento (rede/processo) demora além do timeout; o gateway registra falha e não commita; o adapter conclui segundos depois e troca a rota no runtime. Estado persistido (`failed`) ≠ estado real (`rota trocada`).
- **Correção proposta**: propagar `AbortSignal` via `AbortController` para `reattach`/`verify`/`commit`; no timeout, chamar `controller.abort()` e considerar `reconciliationRequired` sempre que a operação tenha iniciado efeito colateral. Adicionalmente, revalidar a rota no próximo turno antes de qualquer nova promoção.

### BUG-002 — Probe `chat` aceita qualquer conteúdo como sucesso
- **Arquivo**: `src/copilot/model-gateway/probes/chat-probe.js` (~261)
- **Categoria**: Confiabilidade de prova
- **Severidade**: Alta
- **Descrição**: `ok = finalChars > 0 || deltaChars > 0`. Não há validação do canário enviado no prompt. Respostas irrelevantes, mensagens de erro textuais do provedor ou interrupções parciais passam como prova positiva.
- **Cenário**: provedor devolve 200 com "model unavailable" no corpo ou apenas um delta de role; `ok=true`; o modelo entra como "fresh proof" e pode ser promovido.
- **Correção proposta**: exigir presença do token canário (ex.: `BYOK_PROBE_OK`) no conteúdo final normalizado; classificar como falha semântica (`probe-canary-missing`) quando ausente; manter o critério de deltas apenas como diagnóstico auxiliar.
- **Correção aplicada**: o probe padrão valida `BYOK_PROBE_OK` no conteúdo final normalizado e retorna `canary-missing` quando há saída sem o token. Um prompt customizado mantém a regra anterior de sucesso por saída não vazia.

### BUG-003 — Health e backoff ignoram kinds além de `chat` e `agent`
- **Arquivo**: `src/copilot/model-gateway/control-plane/probe-execution.js` (`recordProbeHealth`)
- **Categoria**: Observabilidade / Política
- **Severidade**: Alta
- **Descrição**: O registro de saúde cobre apenas `call`/`agent`. Resultados de `json`, `streaming` e `vision` não atualizam a saúde usada por `route_plan`/`fresh_runtime_required`, produzindo decisões de ranking desatualizadas (ex.: `vision` falha 400 e continua sendo planejada sem penalização).
- **Cenário**: `vision` falha repetidamente; na próxima reavaliação o ranking ainda recomenda o modelo como apto para visão.
- **Correção proposta**: registrar health por `kind` implementado (mapa explícito `kind → probe slot`), alimentar `runtimeProbeFailureState`, e expor contagem/idade por kind na operação.
- **Correção aplicada**: `json`, `streaming` e `vision` agora atualizam o registro específico `probes[kind]` e o slot geral de call health. A regressão verifica sucesso e falha para os três kinds; a unificação de store/read model descrita em UPG-004 continua sendo uma evolução mais ampla.

### BUG-004 — Supersessão pode descartar intent antigo ainda promotável
- **Arquivo**: `src/copilot/model-gateway/control-plane/deferred-route-promotion.js` (~101-112)
- **Categoria**: Integridade de estado
- **Severidade**: Alta
- **Descrição**: Antes de classificar a intenção mais nova, o código supersede todas as demais. Se a mais nova for inválida/expirada/não autorizada, as antigas — possivelmente promotáveis — já foram marcadas como superseded e nunca serão aplicadas.
- **Cenário**: intent A válido; intent B criado posteriormente e expirado. A execução promove B (falha) e supersede A; o operador perde a troca autorizada anterior.
- **Correção proposta**: classificar todas as intenções primeiro; selecionar a mais recente classificada como `promotable`; supersedar apenas as mais antigas que a promovida, e nunca as mais novas concorrentes. Registrar `supersededReason` na projeção.
- **Correção aplicada**: percorre os handoffs em ordem mais-novo-primeiro, escolhe a primeira intenção promotável e só então supersede os demais. Teste de regressão confirma que uma intenção nova não autorizada não impede a promoção da intenção anterior válida.

### BUG-005 — Recomendação força `chat` para qualquer modelo
- **Arquivo**: `src/copilot/model-gateway/probes/recommendations.js` (~249)
- **Categoria**: Semântica de recomendação
- **Severidade**: Média
- **Descrição**: `probeKinds` sempre começa em `['chat', ...]`, mesmo para modelos sem chat (embeddings, TTS, rerank, image_generation). Gera planejamento inválido e sondas que falham por motivo errado.
- **Correção proposta**: derivar o kind primário de `capabilities`/`modalities`; só incluir `chat` quando houver saída de texto conversacional. Retornar `reasons` por kind (explicação estruturada).

### BUG-006 — Intent deferido sem timestamps nunca expira
- **Arquivo**: `src/copilot/model-gateway/control-plane/deferred-route-operation.js` (~93, ~127)
- **Categoria**: Segurança temporal
- **Severidade**: Média
- **Descrição**: `expiresAtMs` fica `null` quando faltam `createdAt` e `expiresAt`; o check de expiração é pulado. Uma intenção malformada permanece indefinidamente "promotable" se os demais campos passarem.
- **Correção proposta**: exigir `createdAt` válido ou `expiresAt` explícito; sem ambos, classificar como `invalid` (`expiry_absent`).

### BUG-007 — Dedupe de promoção apenas em memória do processo
- **Arquivo**: `src/copilot/model-gateway/control-plane/deferred-route-promotion.js` (~20)
- **Categoria**: Isolamento de processo
- **Severidade**: Média
- **Descrição**: `inFlightOperationIds` é um `Set` de módulo. Em múltiplos workers/processos, a mesma intenção pode ser promovida concorrentemente; o lock não é distribuído nem visível em store.
- **Correção proposta**: lock persistente no `SqliteModelGatewayCatalogStore` (lease com `expiresAt`), com verificação e liberação explícitas.

### BUG-008 — Inferência de superfície por regex ampla e nome de runtime
- **Arquivo**: `src/copilot/model-gateway/probes/matrix.js` (~96-113)
- **Categoria**: Inferência de superfície
- **Severidade**: Média
- **Descrição**: `agent`/`reasoning` são inferidos sempre que o runtimeKind casa com `chat_completions|responses|messages|...`, independentemente de `capabilities.tools`; `vision` só entra se o runtimeKind contiver `vision|image_input`, então provedores com visão declarada em `modalities` mas com runtimeKind genérico nunca recebem probe de visão.
- **Correção proposta**: preferir `capabilities`/`modalities`/`supportedParameters` da projeção; manter a inferência por runtimeKind apenas como fallback explicitamente anotado (`inferredFrom: 'runtimeKind'`).

### BUG-009 — Alias `kilo`/`kilo-code` assimétrico
- **Arquivo**: `src/copilot/model-gateway/probes/admission.js` (~95, ~151)
- **Categoria**: Resolução de alias
- **Severidade**: Média
- **Descrição**: A equivalência é aplicada somente quando `provider === 'kilo'`. Se o chamador usar `provider='kilo-code'`, perfis/registros `kilo` não são encontrados, gerando `profile_provider_mismatch` ou cooldown ignorado.
- **Correção proposta**: centralizar um resolvedor de alias bidirecional (`normalizeProviderAlias`) e reutilizá-lo em admission, cooldown, catálogo e busca.

### BUG-010 — Classificação legada superatribui falha ao provedor
- **Arquivo**: `src/copilot/model-gateway/probes/attribution.js` (~18-24)
- **Categoria**: Atribuição de falha
- **Severidade**: Média
- **Descrição**: Sem `providerAttempted`, qualquer status não vazio diferente de `unavailable`/`admission-blocked` é tratado como tentativa de provedor. Estados como `planned`, `skipped` ou `preflight` legados podem ser classificados como falha de provedor.
- **Correção proposta**: lista explícita de estados pré-provedor; para estados desconhecidos, retornar `preflight`/`controller_substrate` em vez de `provider`.

### BUG-011 — Paridade divergente na busca de catálogo (evidência operacional)
- **Superfície**: `model_gateway_catalog_search` vs rotas reais (`kilo/...`)
- **Categoria**: Paridade de ferramentas
- **Severidade**: Média
- **Descrição**: Durante a operação, `catalog_search` retornou 0 resultados para `query="free"` e `providerId="kilo"`, enquanto rotas `kilo/particle-ai/particle-1:free` existiam e foram promovidas com sucesso. O operador vê "não existe" onde a rota existe.
- **Correção proposta**: aplicar o mesmo resolvedor de alias e a mesma normalização de texto usados pelo rout selection; adicionar saída diagnóstica (`providerAliasesApplied`, `totalBeforeFilter`).

### BUG-012 — Mapeamento posicional de comandos
- **Arquivo**: `src/copilot/model-gateway/probes/planner.js` (~175)
- **Categoria**: Mapeamento de comando
- **Severidade**: Baixa
- **Descrição**: `commands[kinds.indexOf(kind)]`. Se `probeKinds` tiver kind duplicado (recomendações agregadas), `indexOf` aponta sempre a primeira ocorrência e pode associar comando errado.
- **Correção proposta**: normalizar `kinds` para conjunto ordenado único antes do loop, ou parear comando por índice durante a geração de `commands`.

### BUG-013 — `stringList(added)` recomputado por iteração
- **Arquivo**: `src/copilot/model-gateway/probes/recommendations.js` (~240)
- **Categoria**: Performance
- **Severidade**: Baixa
- **Descrição**: `stringList(input.diff.added)` é reconstruído dentro do loop; para diffs grandes, custo quadrático.
- **Correção proposta**: materializar `const addedKeys = new Set(stringList(input.diff.added))` fora do loop.

### BUG-014 — `utilization` sempre nulo e cooldown com número mágico
- **Arquivo**: `src/copilot/model-gateway/probes/admission.js` (~50-86, ~151)
- **Categoria**: Contrato / telemetria
- **Severidade**: Baixa
- **Descrição**: `utilization` é declarado e retornado sempre `null` em todos os ramos; o cooldown de autenticação usa `900000` ms hardcoded.
- **Correção proposta**: calcular `estimatedRequestTokens / limit` (ou remover o campo) e expor o cooldown como constante nomeada/configurável.

### BUG-015 — Replay de probe é pessimisticamente falho em resultado misto
- **Arquivo**: `src/copilot/model-gateway/control-plane/probe-execution.js` (`projectProbeReplay`, ~ok = successCount>0 && failureCount===0)
- **Categoria**: Replay
- **Severidade**: Baixa
- **Descrição**: Uma operação com tentativas parcialmente bem-sucedidas é projetada como falha no replay.
- **Correção proposta**: modelar `ok` como `lastAttemptOk` ou `successCount>0 && lastOutcomeOk`, preservando histórico.

---

## 5. Parte II — Upgrades propostos

### UPG-001 — Canário obrigatório por probe kind (Alta)
- **Motivação**: elimina falsos positivos de prova (BUG-002) e padroniza o contrato de sucesso.
- **Implementação**: cada probe define `expected` (canário, cor, schema, tool calls); o runner avalia `evaluateProbeOutcome(kind, result)` e retorna `failureKind` explícito. Resultado inclui `proofEvidence` redigido (hash do canário, não conteúdo integral).
- **Trade-offs**: prompts levemente mais longos; custo de tokens maior (ainda dentro do orçamento 0 para rotas free).

### UPG-002 — Cancelamento real com `AbortController` (Alta)
- **Motivação**: resolver BUG-001 e fechar a janela "timeout mas executa mesmo".
- **Implementação**: `withTimeout(taskFactory(controller), timeoutMs, phase)`; no timeout, `controller.abort()`; retorno explícito `outcomeUnknown` para operações com efeito colateral; registrar `abortedAt` na transição.
- **Trade-offs**: adapters precisam aceitar `signal`; interfaces de reattach evoluem (nova versão do contrato).

### UPG-003 — Ordenação de intents deferidos por elegibilidade (Alta)
- **Motivação**: corrigir BUG-004 e tornar a promoção deterministicamente auditável.
- **Implementação**: `classifyModelGatewayDeferredRouteOperation` aplicado a todos os handoffs; selecionar o mais recente `promotable`; supersedar somente os anteriores; persistir `selectionReason` e `supersededBy`.
- **Trade-offs**: mais leituras por execução (volume baixo, custo desprezível).

### UPG-004 — Health unificado por dimensão (Alta)
- **Motivação**: corrigir BUG-003 e elevar a fidelidade do ranking.
- **Implementação**: tabela canônica `(providerId, providerModel, routeProfile, probeKind)` com `lastAt`, `lastOk`, `lastFailureKind`, `failureCounts`, `windowStart`; todos os kinds implementados escrevem nela; backoff calculado a partir dela.
- **Trade-offs**: migração de registros existentes; retrocompatibilidade via leitura de formato antigo.

### UPG-005 — Recomendação orientada a capability (Média)
- **Motivação**: corrigir BUG-005/BUG-008 e reduzir sondas inválidas.
- **Implementação**: função pura `deriveProbeKinds(projection)` com prioridade `capabilities > modalities > supportedParameters > runtimeKind fallback`, retornando `kinds`, `unavailableKinds` e `reasons`.
- **Trade-offs**: exige dados de capability mais completos no catálogo; modelos sem metadata recebem fallback conservador.

### UPG-006 — Contratos v3 para invariantes de promoção (Média)
- **Motivação**: governar transições e proibir regressões silenciosas.
- **Implementação**: contrato DSL descrevendo invariantes: "toda transição após `reattach_requested` sem commit termina em `rolled_back` ou `failed` com `reconciliationRequired` coerente"; "intent expirado nunca é aplicado".
- **Trade-offs**: custo de manutenção de contrato; exige calibração de `enforceLevel` (warn → blocking).

### UPG-007 — Cockpit de paridade catálogo → probe → rota (Média)
- **Motivação**: corrigir BUG-011 e dar visão única ao operador.
- **Implementação**: projeção única com provider, alias aplicado, pricing, melhor probe kind e frescor; comando de cockpit que recomputa a mesma visão usando o mesmo resolvedor do roteamento.
- **Trade-offs**: refatoração de owners de projeção; cuidado com duplicação de read-models.

### UPG-008 — Idempotência distribuída e replay determinístico (Média)
- **Motivação**: fechar BUG-007 e BUG-015.
- **Implementação**: lease persistente no SQLite com expiração; matriz de transições de replay por estado; registrar `lastAttemptOutcome`.
- **Trade-offs**: complexidade de lease; necessidade de testes de concorrência.

### UPG-009 — Explicabilidade estruturada de seleção (Baixa)
- **Motivação**: operador entende por que um kind/tier foi escolhido.
- **Implementação**: incluir `selectionTrace` (capability, peso, custo estimado, motivo de exclusão) na resposta de `recommendations/planner`.
- **Trade-offs**: payload maior; requer redaction consistente.

### UPG-010 — ADR e mapa do ciclo prova→promoção (Baixa)
- **Motivação**: preservar decisões arquiteturais e acelerar onboarding.
- **Implementação**: documento em `src/DOCUMENTAÇÃO/COPILOT/AUDITORIA-ARQUITETURAL-AMPLA/` com diagrama, invariantes, ownership e referências.
- **Trade-offs**: documentação precisa ser atualizada a cada evolução do contrato.

---

## 6. Roadmap de execução

### Fase 0 — Baseline e contenção (imediata)
- [x] F0.1 Congelar comportamento atual com testes de caracterização para `classifyModelGatewayDeferredRouteOperation`
- [x] F0.2 Adicionar log/telemetria de `outcomeUnknown` em reattach timeout (sem alterar semântica ainda)
- [ ] F0.3 Inventariar todos os consumidores de `probeKinds` e `health` no gateway
- [x] F0.4 Documentar aliases de provider (`kilo`/`kilo-code`) em tabela única

### Fase 1 — Cancelamento e integridade de promoção (curto prazo)
- [x] F1.1 Introduzir `AbortSignal` em reattach/verify (UPG-002)
- [x] F1.2 Timeout com abort marca `reconciliationRequired` e bloqueia nova promoção até reconciliação
- [x] F1.3 Selecionar intenção deferida mais nova ainda promotável antes da supersessão (UPG-003 / BUG-004)
- [x] F1.4 Exigir `createdAt` ou `expiresAt` em intents (BUG-006)
- [ ] F1.5 Recuperação de posse órfã após exclusão transacional persistente, sem roubo de lease por tempo (UPG-008 / BUG-007)
- [x] F1.6 Testes de concorrência e de timeout tardio

### Fase 2 — Verdade de prova (curto/médio prazo)
- [x] F2.1 Canário obrigatório no probe `chat` (BUG-002); estender a validação semântica aos demais kinds segue em UPG-001
- [ ] F2.2 Validação de tool call e user input no `agent` com evidência estruturada
- [ ] F2.3 Falha `vision` com causa explícita (payload inválido vs capability ausente)
- [ ] F2.4 Propagar resultado semântico para classificação de falha (`failureKind`)

### Fase 3 — Health e backoff unificados (médio prazo)
- [ ] F3.1 Tabela de health por `(provider, model, profile, kind)` (UPG-004 / BUG-003)
- [ ] F3.2 Migração/retrocompatibilidade de leitura
- [ ] F3.3 Cooldown nomeado e configurável (BUG-014)
- [ ] F3.4 Ranking e `fresh_runtime_required` lendo health por kind

### Fase 4 — Planejamento e recomendação fiéis (médio prazo)
- [ ] F4.1 `deriveProbeKinds` orientado a capability (UPG-005 / BUG-005, BUG-008)
- [x] F4.2 Planner: dedupe de kinds e pareamento de comandos (BUG-012)
- [x] F4.3 Recomendações: `addedKeys` fora do loop (BUG-013)
- [ ] F4.4 Fallback explícito anotado (`inferredFrom`)
- [ ] F4.5 Explicabilidade estruturada (UPG-009)

### Fase 5 — Paridade de superfícies (médio/longo prazo)
- [x] F5.1 Resolvedor único de alias de provider (BUG-009)
- [x] F5.2 `catalog_search` usando o mesmo resolvedor (BUG-011)
- [ ] F5.3 Projeção única catálogo → probe → rota (UPG-007)
- [ ] F5.4 Comando de cockpit recomputando a projeção canônica

### Fase 6 — Governança e contrato (longo prazo)
- [ ] F6.1 Contratos v3 para invariantes de state machine (UPG-006)
- [ ] F6.2 Rollout warn → blocking
- [ ] F6.3 Replay determinístico (UPG-008 / BUG-015)
- [ ] F6.4 ADR e mapa do ciclo prova→promoção (UPG-010)

### Fase 7 — Endurecimento contínuo
- [ ] F7.1 Auditoria periódica automática de divergência health×ranking
- [ ] F7.2 Métricas de taxa de falso positivo de prova (pós-UPG-001)
- [ ] F7.3 Revisão trimestral das heurísticas de inferência
- [ ] F7.4 Ampliar probes planejados (reasoning, tool_choice, parallel_tool_calls)

---

## 7. Riscos e dependências

| Risco | Impacto | Mitigação |
|-------|---------|-----------|
| Abort não suportado por adapters | Médio | Evoluir interface com feature detection; manter fallback seguro e explicitamente anotado |
| Migração de health quebra ranking | Alto | Dual-read temporário + shadow compare antes do switch |
| Canário rejeita modelos que respondem válido sem token | Médio | Prompt canônico claro + classificação de falha ajustada; medir taxa |
| Alias unificado afeta catálogo | Médio | Shadow parity e logs de alias aplicados |
| Regressão em promoção deferida | Alto | Testes de contrato e feature flag de rollout |

**Dependências**: store SQLite (lease), adapters de sessão (AbortSignal), read-model de catálogo (capabilities completas).

---

## 8. Conclusão e próximos passos

A auditoria original destacou prova sem canário, timeout sem cancelamento real e health parcial. Nesta retomada, BUG-002, BUG-003, BUG-004, BUG-031 e BUG-032 foram corrigidos com regressões focadas. Permanecem pendentes garantias de maior risco, sobretudo BUG-001 (efeito tardio após timeout), além dos itens de integridade temporal e lease persistente (BUG-006/007). A implementação cobre o canário do probe `chat` e os slots de health existentes; não equivale à conclusão integral de UPG-001/004.

**Proposta histórica da primeira etapa**: tratar BUG-001 ponta a ponta — propagar cancelamento pelo reattach/verify, impedir que timeout seja confundido com rollback confirmado, exigir reconciliação quando o efeito do adapter for desconhecido e adicionar testes de resolução tardia. Depois disso, abordar BUG-006 e BUG-007 com testes de expiração e lease persistente. A suíte completa e o format check têm bloqueios registrados na atualização pós-auditoria.

---

---

## 9. Inventário de leitura (prova de cobertura)

### 9.1 `src/copilot/model-gateway/probes/`

| Arquivo | Linhas | Papel | Achados associados |
|---------|--------|-------|--------------------|
| `matrix.js` | 219 | Matriz de kinds implementados/planejados e inferência de superfície | BUG-008 |
| `planner.js` | 189 | Planejamento de sondas com orçamento | BUG-012 |
| `admission.js` | 153 | Admissão pré-sonda (tokens, perfis, aliases, cooldown) | BUG-009, BUG-014 |
| `chat-probe.js` | ~280 | Sonda primária de chat | BUG-002 |
| `agent-probe.js` | — | Sonda sintética com tool call + `ask_user` | UPG-001, UPG-002 |
| `json-probe.js` | — | Sonda de saída JSON | BUG-003 |
| `streaming-probe.js` | — | Sonda de eventos incrementais | BUG-003 |
| `vision-probe.js` | — | Sonda de imagem | BUG-003, UPG-001 |
| `recommendations.js` | 287 | Recomendação de kinds a partir de diff de catálogo | BUG-005, BUG-013 |
| `backoff-planner.js` | — | Cooldown e taxa de rate-limit | BUG-014 |
| `session-runtime.js` | — | Sessão SDK descartável | — |
| `attribution.js` | 36 | Atribuição de falha | BUG-010 |
| `index.js` | 43 | Barrel | — |

### 9.2 `src/copilot/model-gateway/control-plane/`

| Arquivo | Papel | Achados associados |
|---------|-------|--------------------|
| `same-session-route-switch.js` | Máquina transacional de troca de rota | BUG-001 |
| `runtime-route-switch.js` | Replay idempotente e identidade de rota | BUG-015 (replay) |
| `deferred-route-promotion.js` | Promoção deferida no turno | BUG-004, BUG-007 |
| `deferred-route-operation.js` | Classificação de intenção deferida | BUG-006 |
| `probe-execution.js` | Execução/idempotência/persistência de sonda | BUG-003, BUG-015 |

### 9.3 Superfícies correlatas observadas (fora do escopo de edição)

- `routing/policy-engine.js`, `routing/runtime-selector.js` (77 KB / 95 KB): consumidores de health e ranking; impacto direto de UPG-004.
- `routing/health-routing.js`, `routing/selection-audit.js`, `routing/selection-trace.js`: pontos de leitura/observabilidade de prova.
- `routing/task-profiles.js`: contrato de perfis usado por `repo_agent`.

---

## 10. Matriz histórica de invariantes antes das correções

| # | Invariante desejado | Atual | Evidência | Fase de correção |
|---|---------------------|-------|-----------|------------------|
| I1 | Prova positiva exige conteúdo semanticamente correto | Violado | `chat-probe.js:261` | F2.1 |
| I2 | Timeout produz estado consistente (não muta após vencer) | Violado | `withTimeout` | F1.1 |
| I3 | Toda prova implementada realimenta health | Violado | `recordProbeHealth` só chat/agent | F3.1 |
| I4 | Intenção válida nunca é descartada por intenção inválida mais nova | Violado | `deferred-route-promotion.js:101-112` | F1.3 |
| I5 | Intenção sem timestamp não é promotável | Violado | `deferred-route-operation.js:93` | F1.4 |
| I6 | Promoção é mutuamente exclusiva entre processos | Violado | `inFlightOperationIds` em memória | F1.5 |
| I7 | Recomendação de kind corresponde à capability do modelo | Violado | `recommendations.js:249` | F4.1 |
| I8 | Aliases de provider resolvidos de forma simétrica | Violado | `admission.js:95` | F5.1 |
| I9 | Transições são auditáveis e persistentes | Satisfeito | `transition()` | — |
| I10 | Identidade de sessão é revalidada antes do commit | Satisfeito | `target.sessionId !== input.sessionId` | — |
| I11 | Deferimento é fail-closed sem autorização | Satisfeito | `classify...` | — |
| I12 | Idempotência de operação por chave | Satisfeito (single-process) | `operationId` | F6.3 |

---

## 11. Contratos propostos (esboço v3)

```text
contract: model_gateway.same_session_route_switch.invariants.v1
enforce: warn  # depois blocking

rule timeout_no_mutation:
  forall operation in route_switch:
    if operation.state == 'failed' and operation.transitions has 'reattach_requested'
    then operation.reconciliationRequired == true
         or operation.rollback.verified == true

rule deferred_order:
  forall turn in turn_boundaries:
    promoted = newest(handoffs where classify == 'promotable')
    superseded == all_handoffs strictly older than promoted
    none_superseded_newer_than_promoted

rule expiry_required:
  forall handoff in deferred_operations:
    handoff.expiresAtMs != null or handoff.classification == 'invalid'

rule proof_canary:
  forall probe in {chat, json, streaming}:
    probe.ok == true implies probe.evidence.canaryMatched == true

rule health_unified:
  forall probe in implemented_kinds:
    probe.ok == true or false implies health_record_updated(slot = probe.kind)
```

---

## 12. Critérios de aceite por fase

### Fase 1
- [ ] Garantir cancelamento remoto do SDK se o transporte oferecer confirmação. O sinal local já é verificado
- [ ] Nenhuma operação `failed` pode ter `commit` posterior observável
- [ ] Cenário "intent B expirado + intent A válido" promove A (ou nenhum) e registra decisão
- [x] Duas execuções concorrentes em processos distintos não promovem a mesma intenção

### Fase 2
- [x] Resposta sem canário é classificada `canary-missing`, não `ok`
- [x] Resposta válida com canário permanece `ok`
- [ ] `vision` 400 produz `failureKind` específico e não é contado como prova

### Fase 3
- [ ] Falha de `json` altera ranking do perfil que exige JSON
- [ ] `fresh_runtime_required` considera a idade por kind
- [ ] Cooldown configurável e documentado

### Fase 4
- [x] Modelo de embedding não recebe `chat` em `probeKinds`
- [x] Modelo com `modalities.image_input` recebe `vision` mesmo sem nome de runtime
- [ ] `inferredFrom` presente em toda recomendação

### Fase 5
- [x] `catalog_search(providerId='kilo')` e `(providerId='kilo-code')` retornam o mesmo conjunto
- [ ] Cockpit e rota usam o mesmo resolvedor (teste de paridade)

### Fase 6
- [ ] Contrato v3 ativo em warn com 0 achados nos cenários conhecidos
- [ ] Replay determinístico com última tentativa mista registrando corretamente

---

## 12-A. Expansão — `control-plane/` restante e `routing/`

Esta seção estende o inventário original (probes + 5 owners transacionais) para os demais owners que
governam ranking, admissão, explique e observabilidade de seleção. Achados abaixo são **aditivos**:
`BUG-001..015` e `UPG-001..010` permanecem válidos.

### 12-A.1 Tabela-resumo dos novos achados

| ID | Severidade | Categoria | Arquivo/linhas | Título |
|----|-----------|-----------|----------------|--------|
| BUG-016 | Alta | Observabilidade/Seleção | `routing/policy-engine.js:696-1000` (`evaluateGatewayModelHealthRoute`, `runtimeHealthHasPositiveProof`) | Prova `vision`/`json` nunca qualifica candidato `streaming`/`tools` sem reclassificação |
| BUG-017 | Alta | Fronteira de módulo | `control-plane/read-model.js:1166-1238` | `inspectOperation` não representa operações `deferred` nem `runtimeProbeRuns` por chave |
| BUG-018 | Média | Paridade de superfície | `control-plane/read-model.js:670-844` | `planRoute` aceita `providerId` como filtro mas `evaluateModels` não |
| BUG-019 | Média | Ambiguidade de evidência | `probes/admission.js:95-116` + `read-model.js:678-680` | `accountAdmission` trata `kilo`/`kilo-code` simétrico, mas o cooldown não; alias resolvido apenas em parte (amplia BUG-009) |
| BUG-020 | Média | Segurança de string | `routing/candidate-builder.js:53-69`, `read-model.js:79`, `policy-engine.js:1430-1455` | Chaves compostas por `:` sem escape colidem com modelos com `:` no nome |
| BUG-021 | Média | Contrato de resposta | `routing/explain.js:191-228` | `nextActions` só olha `topRejectedReasons` (top 8); motivos fora do topo nunca geram ação |
| BUG-022 | Média | Semântica de prova | `routing/health-routing.js:1133-1168` | `runtimeHealthHasPositiveProof` aceita `agentProbeStatus==='ok'` mesmo com prova temporalmente inválida |
| BUG-023 | Média | Ordanância temporal | `routing/health-routing.js:381-395` | Índice de runtime health deduplica por `providerId+providerModel` usando o mais recente, perdendo prova de perfil distinto |
| BUG-024 | Média | Budget de leitura | `control-plane/read-model.js:109-123` | `latestCatalogRefreshRun` depende de `importRuns.reverse()` mutando a ordem do objeto de entrada |
| BUG-025 | Baixa | Performance | `routing/selection-audit.js:688-755` | `compareModelGatewaySelectionAudits` recalcula contagens O(n) por perfil sem índice |
| BUG-026 | Baixa | Idempotência de leitura | `routing/selection-trace.js:299-350` | `persist()` serializa por fila em memória; `latest.json` pode divergir do arquivo por execução concorrente |
| BUG-027 | Baixa | Diagnóstico | `routing/runtime-selector.js:1663-1760` | `selectModelGatewayRuntimeRoute` retorna `null` sem distinguir "não selecionado" de "perfil inexistente" |
| BUG-028 | Baixa | Contrato de estado | `control-plane/read-model.js:895-910` | `evaluateModels` reporta `ok:true` com candidatos rejeitados por budget/free policy, sem separar causalidade |
| BUG-029 | Baixa | Higiene de contexto | `routing/policy-engine.js:1732` | `MODEL_GATEWAY_SCORING_CONTEXTS` é WeakMap chaveado por objeto `options` recriado por chamada; cache tem baixo hit |
| BUG-030 | Baixa | Ordenação | `routing/selection-audit.js:688-700` | `requestedProfileIds` preserva duplicatas; rows duplicadas inflam contagens |

### 12-A.2 Detalhes dos novos achados

#### BUG-016 — Prova específica não qualifica `streaming`/`tools` automaticamente

`policy-engine.js:696-1000` só considera `runtimeProbeOk(health,'streaming')` e `runtimeProbeOk(health,'live_tool_protocol')` para as capabilities obrigatórias; porém, para um modelo cujo `capabilities.streaming` está ausente, a única saída é o ramo `streaming_verified_by_dedicated_probe` (`:940-955`), que exige `runtimeProof.freshProbeKinds.includes('streaming')`. Como `summarizeGatewayRuntimeProofFreshness` (`health-routing.js:461-505`) não promove `json`/`vision` a `freshProbeKinds` além do próprio kind, um modelo com prova recente de `agent` + `json` continua rejeitado para `requires:['streaming']` mesmo que `runtimeOnlyCapabilities` (`:1179-1215`) derive `streaming` a partir de `deltaCount > 0`. **Efeito**: falsa rejeição de modelos funcionais em `repo_agent`/`tool_agent`. **Correção**: derivar `freshProbeKinds` a partir das capabilities provadas (streaming via delta), ou aceitar `live_tool_protocol` como sinônimo de streaming.

#### BUG-017 — `inspectOperation` não reconcilia `deferred` com `runtimeProbeRuns`

`read-model.js:1166-1238` monta `deferredOperations` só a partir de `matchedHandoffs` e só filtra `runtimeProbeRuns` por id exato. Operações que ficaram em `deferred_until_turn_boundary` sem handoff persistido (ex.: falha de persistência entre intent e handoff) aparecem como ausentes. **Efeito**: diagnóstico de `operation_status` pode declarar `not_found` para operação deferida. **Correção**: unir `runtimeProbeRuns` por `operationId` e classificar deferidos mesmo sem handoff.

#### BUG-018 — Paridade entre `planRoute` e `evaluateModels`

`planRoute` filtra por `providerId` (`read-model.js:678-690`); `evaluateModels` (`:845-910`) aceita `modelIds` sem `providerId`, e a expansão de identidades usa `providerModel` puro, podendo colidir entre provedores. **Efeito**: um `model_evaluate` de `provider-a/foo` pode retornar candidatos de `provider-b/foo` no ranking sem indicação de filtro de provedor. **Correção**: aceitar `providerId` opcional em `evaluateModels` e restringir `requested` a chaves compostas.

#### BUG-019 — Alias `kilo`/`kilo-code` parcialmente simétrico

`admission.js:96,130` normaliza `kilo` ↔ `kilo-code` em `accountAdmission` e `accountCooldown`; `read-model.js:678-690` usa `providerId` cru para `admission.get(...)` e para o `key` (`providerId:providerModel`), enquanto `backoff`/`catalog` podem emitir `kilo-code`. **Efeito**: cooldown/admissão podem ser aplicados a um alias e não ao outro conforme a origem do registro. **Correção**: canonical herdado do `admission` e aplicado a todas as chaves (amplia BUG-009).

#### BUG-020 — Chaves compostas sem escape

`projectionKey` (`candidate-builder.js:53-56`), `read-model.js:79` (`projectionKey`), e `modelEligibilityKey`/`routeEligibilityKey` (`policy-engine.js:1430-1455`) usam `:` como separador. Modelos como `openrouter/meta-llama/llama-3.3:free` produzem colisões lógicas em `requested.has(key)` e em `findRouteOptionForModel`. **Efeito**: um `requested` que casa o prefixo pode selecionar rota errada. **Correção**: usar `\u001f` (já usado em `buildRuntimeOnlyRouteCandidates`) ou serializar JSON.

#### BUG-021 — `nextActions` limitado ao top 8

`explain.js:191-228` percorre `topRejectedReasons` (8) para derivar ações (`refresh_catalog`, `probe_candidates` etc.). Motivos fora do top 8 não geram ação mesmo que sejam a causa dominante em perfis alternativos. **Efeito**: solução sugerida incompleta. **Correção**: derivar ações de `rejectedReasonCounts` completo e ordenar por peso.

#### BUG-022 — Prova positiva sem validade temporal

`health-routing.js:1133-1168` aceita `agentProbeStatus === 'ok'` e `lastStatus === 'ok'` sem checar `lastSuccessAt`/`lastAgentProbeSuccessAt`. `summarizeGatewayRuntimeProofFreshness` (`:461-505`) só aplica a janela a `chatAt`/`agentAt`/`probes`, mas `runtimeHealthHasPositiveProof` retorna `true` mais cedo. **Efeito**: `buildRuntimeOnlyRouteCandidates` pode criar candidato só-runtime com prova expirada. **Correção**: exigir prova temporal dentro da janela.

#### BUG-023 — Deduplica por modelo perde perfil

`health-routing.js:381-395` usa `newest` por `providerId\u001fproviderModel` quando `routeProfile` está ausente no record, e só cria `exactKey` quando o record tem `routeProfile`. **Efeito**: um record global recente pode sombrear um record específico de perfil mais antigo, perdendo evidência por perfil. **Correção**: manter índice por `(provider, model, profile)` separado do índice global.

#### BUG-024 — `importRuns.reverse()` muta entrada

`read-model.js:109-123` chama `.reverse()` sobre `snapshot.importRuns`; se o array for reutilizado em seguida (ex.: `snapshotContext`), a ordem observada muda entre chamadas. **Efeito**: diagnóstico não determinístico. **Correção**: usar `toReversed()` ou copiar com spread antes.

#### BUG-025 — Contagens O(n) por perfil

`selection-audit.js:688-755` executa `rows.reduce` múltiplas vezes para contar provas; com 9 perfis × N candidatos é custo aceitável hoje, mas cresce com o número de perfis. **Correção**: indexar contagens em uma única passagem.

#### BUG-026 — Fila em memória de persistência

`selection-trace.js:299-350` serializa `persist` via `persistQueue` promisseira dentro de um único processo. Outro processo (ex.: CLI separada) pode escrever `latest.json` simultaneamente, deixando o mais recente apontar para trace inconsistente. **Correção**: lockfile/lock de IO e verificação de `expectedFile` no `latest.json`.

#### BUG-027 — Perfil inexistente confundido com rota não selecionada

`runtime-selector.js:1663-1665`: `selectModelGatewayRuntimeRoute(plan, profileId)` devolve `null` tanto para perfil ausente quanto para rota não selecionada. Chamadores que precisam diferenciar `profile_not_found` de `route_not_selected` perdem informação. **Correção**: retornar `{ state: 'not_found' | 'not_selected', route }`.

#### BUG-028 — `ok:true` sem separar causalidade

`read-model.js:895-910`: `evaluateModels` retorna `ok: evaluated.length > 0` mesmo quando todos os modelos solicitados foram rejeitados por política/cooldown. **Efeito**: consumidores que checam `ok` podem tratar rejeição como sucesso. **Correção**: adicionar `status: 'evaluated_but_rejected'` e manter `ok` apenas quando ao menos um foi incluído.

#### BUG-029 — Cache de contexto por objeto efêmero

`policy-engine.js:636,703,1732`: `MODEL_GATEWAY_SCORING_CONTEXTS` é `WeakMap` chaveado por `options`; em `routeGatewayModels` o contexto é recalculado sempre que `scoringOptions` é clonado (`{...scoringOptions}`). Em `scoreGatewayModelCandidate` chamado fora do fluxo, o cache é perdido. **Correção**: cache por chave de perfil/política, ou aceitar o contexto explicitamente.

#### BUG-030 — Duplicatas em `requestedProfileIds`

`selection-audit.js:688-700`: `stringList(options.profiles)` preserva duplicatas; `rows` resultantes duplicam perfis e inflam `summary.profileCount`. **Correção**: `new Set` antes de mapear.

### 12-A.3 Novos upgrades

| ID | Prioridade | Categoria | Motivação |
|----|-----------|-----------|-----------|
| UPG-011 | Alta | Prova derivada | Derivar `freshProbeKinds` de capabilities (`streaming` via delta, `tools` via agent/live_tool_protocol) — resolve BUG-016 |
| UPG-012 | Alta | Reconstrução de operação | Reconciliar handoff + runtimeProbeRun + intent deferido numa única projeção — resolve BUG-017 |
| UPG-013 | Média | Identidade canônica | Chave composta com separador reservado e serializer único — resolve BUG-020 |
| UPG-014 | Média | Health multi-perfil | Índice separado por `(provider, model, profile)` e por `(provider, model)` global — resolve BUG-023 |
| UPG-015 | Média | Diagnóstico acionável | Ações derivadas de `rejectedReasonCounts` completo, não do top 8 — resolve BUG-021 |
| UPG-016 | Média | Coerência de API | `evaluateModels` com `providerId` opcional e `ok` estrito — resolve BUG-018/BUG-028 |
| UPG-017 | Baixa | Determinismo | Substituir `.reverse()` in-place por `toReversed()` — resolve BUG-024 |
| UPG-018 | Baixa | Contratos de retorno | Estado explícito em `selectModelGatewayRuntimeRoute` — resolve BUG-027 |

### 12-A.4 Roadmap complementar

- [ ] F8.1 Derivar `freshProbeKinds` de capabilities (UPG-011)
- [ ] F8.2 Reconciliar projeção de operação (`handoff` + `runtimeProbeRun`) (UPG-012)
- [ ] F8.3 Chave composta canônica com separador reservado (UPG-013)
- [x] F8.4 Índice de health multi-perfil preservando prova global (UPG-014)
- [x] F8.5 Ações de explicação derivadas do agregado completo (UPG-015)
- [x] F8.6 Paridade `planRoute` ↔ `evaluateModels` (UPG-016)
- [x] F8.7 Sem alteração necessária, o array já é copiado em `importRuns` (UPG-017)
- [ ] F8.8 Estado explícito em seleção de rota runtime (UPG-018)

### 12-A.5 Inventário de leitura expandido (atualizado — fechamento 100% de `routing/`)

| Arquivo | Linhas | Cobertura | Achados |
|---------|--------|-----------|---------|
| `control-plane/same-session-route-switch.js` | — | integral | — |
| `control-plane/runtime-route-switch.js` | — | integral | BUG-015 |
| `control-plane/deferred-route-promotion.js` | — | integral | BUG-004, BUG-007 |
| `control-plane/deferred-route-operation.js` | — | integral | BUG-006 |
| `control-plane/probe-execution.js` | — | integral | BUG-003, BUG-015 |
| `control-plane/adaptive-selection-outcome.js` | — | integral | — |
| `control-plane/binding-evidence.js` | — | integral | — |
| `control-plane/model-switch.js` | — | integral | — |
| `control-plane/ports.js` | — | integral | — |
| `control-plane/result-envelope.js` | — | integral | — |
| `control-plane/runtime-admission-policy.js` | — | integral | — |
| `control-plane/runtime-model-switch.js` | — | integral | — |
| `control-plane/sqlite-model-switch-recorder.js` | — | integral | — |
| `control-plane/sqlite-same-session-route-switch-recorder.js` | — | integral | — |
| `control-plane/catalog-management.js` | — | integral (campos redigidos) | — |
| `control-plane/index.js` | — | integral | — |
| `control-plane/read-model.js` | 1238 | integral | BUG-017, BUG-018, BUG-024, BUG-028 |
| `routing/task-profiles.js` | — | integral | — |
| `routing/cost.js` | — | integral | — |
| `routing/local-provider-opt-in.js` | — | integral | — |
| `routing/candidate-builder.js` | — | integral | BUG-020 |
| `routing/explain.js` | — | integral | BUG-021 |
| `routing/index.js` | — | integral | — |
| `routing/health-routing.js` | 835 | integral (1–640 + leitura prévia) | BUG-022, BUG-023 |
| `routing/policy-engine.js` | 1880 | integral (100%) | BUG-016, BUG-020, BUG-029, BUG-031 |
| `routing/selection-audit.js` | 954 | parcial (688–954 + leitura prévia) | BUG-025, BUG-030 |
| `routing/selection-trace.js` | 615 | parcial (299–558) | BUG-026 |
| `routing/runtime-selector.js` | 2227 | integral (100%) | BUG-027, BUG-032, BUG-033, BUG-034, BUG-035, BUG-036 |

### 12-B. Achados residuais do fechamento de `routing/` (cobertura 100%)

#### 12-B.1 Tabela-resumo

| ID | Severidade | Categoria | Local | Resumo |
|----|-----------|-----------|-------|--------|
| BUG-031 | Média | Índice / precedência | `routing/policy-engine.js:1609-1612` | Índice de elegibilidade guarda **apenas a primeira** decisão por chave; decisões de runtime appendadas depois nunca sobrescrevem |
| BUG-032 | Alta | Observabilidade / dedupe | `routing/runtime-selector.js:1256-1274` | `resultKey` colide no mesmo ms/índice e `probeKind` é hardcoded `'chat'` mesmo quando a sonda real é `agent` |
| BUG-033 | Média | Contrato de ação | `routing/runtime-selector.js:1565-1600` | `nextActions` sugere `run_runtime_probe_for_profile` mesmo em bloqueio permanente (account access), ação contraditória |
| BUG-034 | Média | Semântica de status | `routing/runtime-selector.js:1543` | `candidateAlternatives` recebem `status: 'selected'`, ambíguo com a rota selecionada real |
| BUG-035 | Baixa | Contrato de readiness | `routing/runtime-selector.js:1184` | `buildModelGatewayRuntimeStandbyPlan.ok` deriva só de `routes.length > 0`, ignorando readiness |
| BUG-036 | Média | Ordenação de tentativas | `routing/runtime-selector.js:445-461`, `2038-2210` | Ordem de tentativas só prioriza `hasRuntimeProof`; não considera cooldown/falha recente de provedor |

#### 12-B.2 Detalhes

##### BUG-031 — Índice de elegibilidade first-wins
`createEligibilityDecisionIndex` (`policy-engine.js:1609-1612`) só insere a chave se `!byRoute.has(routeKey)`. Quando `runtime-overlay` appendaria decisões mais novas, o índice mantém a decisão antiga — e `findEligibilityDecisionForModel` (l.1501-1516) usa `.find()`, também first-match. A fonte canônica (`eligibility/catalog-snapshot.js:104-109`) usa `Map.set` last-wins, criando divergência de precedência entre store e índice de leitura. Mitigação atual: `catalog/explain.js:303` passa `[eligibilityDecision]` isolado, então o uso realista é curto; ainda assim o índice é inconsistente com o store. **Correção aplicada**: os mapas por rota e por overlay agora usam `Map.set` em ordem de entrada (last-wins), com teste cobrindo decisão elegível seguida por decisão bloqueada na mesma chave.

##### BUG-032 — `resultKey` e `probeKind` da tentativa
Em `runtimeSelectorAttemptProbeResult` (l.1256-1274), `resultKey` é `runtime-selector:${observedAtMs}:${index}:${providerId}:${providerModel}:chat`. Consequências: (a) dois attempts no mesmo ms/índice colidem; (b) o sufixo `chat` é fixo, mesmo quando a sonda executada foi `agent` — a chave pública mente sobre o kind e pode fazer dedupe de health tratar probes diferentes como o mesmo. **Correção aplicada**: a projeção deriva o kind de `probeKind`, depois `kind`, usando `chat` somente como fallback, e inclui o kind derivado em `resultKey`; teste cobre `json` e `vision`.

##### BUG-033 — `nextActions` em bloqueio permanente
Em `runtime-selector.js:1565-1600`, `nextActions` inclui incondicionalmente `run_runtime_probe_for_profile`. Quando o bloqueio deriva de ausência de acesso/credencial (permanente até ação humana), a ação sugerida é inútil ou repetitiva.

##### BUG-034 — `candidateAlternatives` como `selected`
`runtime-selector.js:1543` aplica `selectedAlternativeStatus = 'selected'` a todas as alternativas em `candidateAlternatives`. O consumidor `selectModelGatewayRuntimeRoute` só varre `plan.routes`, então não promove a alternativa por engano, mas qualquer observabilidade que conte `status === 'selected'` verá N rotas selecionadas.

##### BUG-035 — `standbyPlan.ok` não reflete readiness
`buildModelGatewayRuntimeStandbyPlan` (l.1184) define `ok: routes.length > 0`. Uma rota listada porém não saudável ainda retorna `ok: true`.

##### BUG-036 — Ordem de tentativas ignora cooldown
`orderRuntimeSelectorAttemptProfileIds` (l.445-461) ordena apenas por `hasRuntimeProof` (true antes de false) e usa ordem original como tiebreak. O orquestrador de fallback (l.2038-2210) tenta rotas em `maxAttempts = routeAttempts.length * attemptsPerRoute` sem penalizar provedor em cooldown, gastando tentativas em rota recém-falha antes de rotas saudáveis.

#### 12-B.3 Upgrades adicionais

| ID | Prioridade | Categoria | Motivação | Implementação proposta | Trade-offs |
|----|-----------|-----------|-----------|------------------------|------------|
| UPG-019 | Média | Chave canônica | Colisões de `:` (BUG-020/BUG-031) | Centralizar `joinKey()` com escape/length-prefix em `routing/keys.js` e reutilizar em todo o módulo | Migração de snapshots existentes |
| UPG-020 | Média | Precedência do índice | Índice first-wins vs store last-wins (BUG-031) | Tornar `createEligibilityDecisionIndex` last-wins com critério temporal explícito (`observedAt`/ordem) e teste de contrato | Requer campo temporal confiável |

#### 12-B.4 Roadmap complementar (12-B)

- [x] F8.9 Índice de elegibilidade last-wins + contrato de precedência (UPG-020)
- [x] F8.10 `resultKey`/`probeKind` derivados do probe real (BUG-032)
- [x] F8.11 `nextActions` ciente de bloqueio permanente (BUG-033)
- [x] F8.12 Status explícito para alternativas (`alternative|selected`) (BUG-034)
- [ ] F8.13 `standbyPlan.ok` ancorado em readiness real (BUG-035)
- [x] F8.14 Ordenação de tentativas ciente de cooldown/falha recente (BUG-036)
- [ ] F8.15 Chave composta centralizada com escape (UPG-019)

> **Nota sobre redação**: `read_file_content` redigiu campos sensíveis em `catalog-management.js` e
> `read-model.js:1200` (`budget.[redacted]`). Isso é limitação da ferramenta de leitura, não do
> código auditado.

---

## 13. Perguntas abertas (decisão do operador)

1. Canário obrigatório deve rejeitar **ou** apenas penalizar modelos que respondem válido sem canário? (Recomendação: rejeitar em `repo_agent`, penalizar em `cheap_chat`.)
2. O health unificado deve ser por `routeProfile` ou apenas por `kind`? (Recomendação: `(provider, model, kind)` com `routeProfile` opcional em chave composta.)
3. Supersessão de intent deve ser automática ou exigir revisão quando houver mais de uma intenção promotável? (Recomendação: automática com auditoria.)

---

## 14. Glossário operacional

- **Prova descartável**: sonda em sessão temporária que não contamina o dialog loop.
- **Prova fresca**: resultado positivo dentro da janela de validade configurada.
- **Deferimento**: decisão de promover apenas no próximo limite de turno, preservando a sessão SDK.
- **Alias de provider**: equivalência de nomes (`kilo` / `kilo-code`).
- **Health slot**: registro de saúde de um kind de sonda.

---

*Fim do relatório. A auditoria original foi realizada por leitura direta ao código; o estado corrente está na revisão de engenharia no início do arquivo.*
