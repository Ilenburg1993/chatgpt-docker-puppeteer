# LLM-B e Model Gateway — seleção pelo operador e pelo agente

28 de dezembro de 2026 · base 704b85776 · entrada VS Code → Terminal → Executar tarefa → terminal:llm-b

## Diagnóstico antes das alterações

A task abre o Copilot. A seleção guiada lê a projeção de perfis em memória, classifica a saúde e abre uma sessão descartável para a sonda. O operador pode comparar a rota preparada e a efetiva. A LLM-B tem uma via distinta, com catálogo, política, planejamento, evidência e aplicação no limite entre turnos. Uma conta configurada, um modelo listado, uma sonda aprovada e uma troca confirmada são quatro evidências diferentes.

O perfil Kilo usa KILO_CODE_API_KEY e uma cópia no perfil local. Ambos foram atualizados fora do Git. O modelo kilo-auto/free passou na sonda de agente em 11,5 segundos. O perfil também anuncia kilo-auto/balanced e anthropic/claude-sonnet-4.5. A disponibilidade e o preço de cada variante precisam de avaliação própria.

### Lacunas reproduzidas ou observadas no código

1. A lista local não explica a ordem das três tentativas nem mostra as alternativas declaradas em cada perfil. Falta inspecionar o plano sem gastar cota.
2. A busca de saúde aceita uma coincidência de provedor e modelo mesmo se a evidência pertence a outra conta nomeada. Um erro de autenticação pode contaminar outra escolha.
3. A recomendação sugere trocar de perfil e só depois de modelo, deixando uma rota intermediária. A ajuda do agente não enumera a seleção guiada nem a recuperação.
4. A seleção usa uma fotografia inicial. Uma falha exige reavaliar as demais opções sem repetir uma já tentada. Uma alteração de sessão durante a sonda deve cancelar a promoção.
5. O catálogo e os perfis têm significados distintos. A indicação de custo do perfil não autoriza testar todas as suas variantes. O plano do agente não deve promover uma rota com base em anotações locais.

## Inventário e contratos

| Etapa | Operador | Ferramentas da LLM-B |
| --- | --- | --- |
| Orientação e saúde | /byok help, /byok status, /byok health, /sdk doctor | model_gateway_control_plane_guide, model_gateway_overview |
| Perfis e catálogo | /byok list, /byok env, /byok profiles, /byok providers, /byok models, /byok recommend | model_gateway_profile_manage, model_gateway_catalog_search, model_gateway_catalog_refresh |
| Elegibilidade | /byok models route, /byok auto doctor | model_gateway_model_evaluate, model_gateway_route_plan, model_gateway_workflow_plan |
| Sondas | /byok find, /byok test, /byok probe | model_gateway_probe_plan, model_gateway_probe_execute |
| Troca e confirmação | /byok connect, /byok copilot, /model auto, /session sdk | model_gateway_route_switch, model_gateway_model_switch, model_gateway_operation_status |
| Operação | /byok auto policy, /byok auto on, /byok auto off, /errors 5 | model_gateway_policy_propose, model_gateway_runtime_reconcile, model_gateway_maintenance |

A escolha pontual não ativa automação contínua. O agente avalia selectionDecision, testa apenas a primeira candidata permitida e recalcula o workflow após cada resultado. Uma aplicação exige confirmação conforme o contrato da ferramenta. Quando automaticContinuation.armed é verdadeiro, encerrar o turno, aguardar dialog.turn_end e verificar a operação no turno seguinte. Não reenviar comandos com efeitos externos em caso de resposta ambígua.

## Roadmap e critérios de aceite

- [x] 1. Expor /byok plan [perfil] sem rede, com motivos de exclusão, ordem, alternativas e ações copiáveis.
- [x] 2. Isolar a saúde por perfil e modelo e recalcular a seleção após falha com teto de três tentativas.
- [x] 3. Alinhar sugestões, recuperação e guia do agente. Manter a prova real e a confirmação na troca.
- [x] 4. Verificar ranking, falhas, comandos, ferramentas, limites arquiteturais e tipagem.
- [x] 5. Executar a task em terminal isolado, testar o provedor real, retornar ao Copilot e conferir a identidade da sessão. Registrar limites dos testes.

## Operação recomendada

1. Abra a task e execute `/byok plan`. A pré-seleção lê o estado local e não chama APIs de modelos. A posição vale para aquele instante. Perfis com modelo explícito, configuração pronta e indicação de gratuidade entram na fila se não estiverem em pausa. Uma aprovação de agente nas últimas 24 horas aumenta a prioridade. Uma falha posterior suspende o perfil por 15 minutos.
2. Para detalhar, use `/byok plan kilo`. Alternativas declaradas na configuração local não são garantia de oferta remota ou de gratuidade. Consulte `/byok models all-providers refresh` para atualizar a oferta. Essa atualização acessa serviços externos.
3. Use `/byok find` para testar sem trocar ou `/byok connect` para testar e conectar. São até três contas distintas com até 30 segundos por sonda, além da inicialização e do encerramento. Para um destino específico, `/byok connect kilo kilo-auto/free` testa apenas esse par. Cada sonda pode consumir cota. `/byok test kilo` é a variante sem troca.
4. Confira `/byok status`. Se a LLM-B trocou a rota, use `/byok sync` para alinhar a seleção preparada com o vínculo da sessão atual. A operação não testa credenciais nem abre sessão. Se o perfil ou o endpoint não coincidirem, o comando preserva a configuração e apresenta alternativas.
5. Para retornar, `/byok copilot`. Uma nova abertura da task começa com Copilot. O histórico da conversa permanece sujeito à política de retomada do SDK.

### Decisões e recuperação

- **Sem candidato** — confira `/byok env`, ajuste a configuração local e execute `/byok reload --keep-selection`. Não cole credenciais no terminal conversacional. Um perfil explícito pode consumir saldo.
- **Falha de autenticação, cota ou modelo** — confira `/byok health` e `/errors 5`. Teste a capacidade afetada separadamente com `/byok probe chat profile:kilo model:kilo-auto/free timeout:45000`. A sonda de agente verifica também chamadas de ferramentas. Nunca limpe o histórico só para forçar aprovação.
- **Automação** — `/byok auto select` equivale à seleção pontual. `/byok auto doctor` inspeciona a política de catálogo. Ela pode estar desligada ou bloqueada mesmo com um perfil funcional. Antes de ativar, confira `/byok auto policy` e as provas da tarefa. A ativação persistente e a permissão para abrir novas sessões são decisões distintas.
- **Troca ambígua** — verifique `/session sdk`, `/byok status` e a operação registrada. Nunca repita automaticamente o turno original. A confirmação de uma mudança de provedor exige o mesmo identificador de sessão e o destino esperado.

### Contratos corrigidos

O ranking preserva a melhor ocorrência de nomes repetidos e respeita um ID exato ou a preferência de provedor na lista de sondas. O workflow compara provedor, modelo e perfil exigido. Não emite um plano de promoção de uma segunda opção quando a primeira ainda requer prova, nem duas mudanças concorrentes para a mesma escolha. O agente recebe instruções de recuperação por estado.

O teste real BYOK usa a ferramenta registrada report_intent_local. O armazenamento de intenção e histórico considera o limite do heap do V8. A redução sob pressão preserva a janela recente em vez de remover o próprio evento recebido. O diagnóstico do protocolo usa os critérios do cenário executado, inclusive a resposta final observada pelo evento da mensagem. A evidência de conversa completa é registrada para a tarefa e o perfil nomeado que participaram da chamada.

## Persistência e concorrência

Na primeira validação com terminais simultâneos, um processo com uma fotografia antiga voltou a registrar uma falha de chat anterior à aprovação. O diagnóstico voltou de uma rota elegível para zero. O ensaio reduzido com duas gravações em paralelo também perdeu uma das chaves quando só havia bloqueio local.

O proprietário do arquivo de saúde agora solicita o bloqueio multiprocesso da infraestrutura configurada, independentemente do perfil padrão de outros arquivos. Dentro do bloqueio, relê o arquivo, aplica apenas chaves alteradas e exclusões, combina os últimos estados de chat, agente e sondas por capacidade e publica atomicamente. Uma saída sem mudanças não regrava uma fotografia antiga. O teste de regressão usa dois processos Node, uma barreira após a leitura inicial, um modelo compartilhado e um modelo exclusivo por processo.

## Evidências e limites

- O comando da task foi executado em pseudoterminais com estado e portas isolados. A escolha explícita foi confirmada pelo SDK. O Kilo retornou o marcador solicitado e a volta ao Copilot manteve o identificador.
- Na seleção sem nome de perfil, o Kilo foi o primeiro candidato e a troca foi confirmada. A ordem pode mudar com as evidências e com a conta.
- O agente chamou model_gateway_route_switch em plan e apply, respondeu que a operação estava armada e terminou o turno. O runtime promoveu a rota. O turno seguinte confirmou committed e route_confirmed_same_session. Uma repetição comprovou que /byok sync alinhou o perfil kilo ao modelo kilo-auto/free. A decisão de destino foi dirigida pelo cenário para não testar contas pagas ao acaso.
- A sonda de chat isolada foi aprovada. O cenário model-gateway-tools-readonly completou os 126 critérios, inclusive guia, workflow, ferramentas, pergunta, resposta, uso e exportação. A gravação dos resultados foi conferida para live_turn, live_tool_protocol e live_ask_user.
- A aprovação é uma observação datada. As alternativas pagas, limites futuros e outros provedores não foram certificados por estes testes. A política persistente de automação não foi ativada. O Copilot permanece a entrada padrão.
