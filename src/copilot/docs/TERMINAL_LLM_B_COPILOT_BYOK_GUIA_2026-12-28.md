# Terminal LLM-B e escolha de modelos

Atualizado em 28 de dezembro de 2026.

## Começar pelo VS Code

Em **Terminal → Executar tarefa**, escolha **terminal:llm-b**. A task retoma a sessão e o último
modelo configurado no DevContainer. Uma sessão nova começa com Copilot Auto. Aguarde a indicação de
prontidão. Para manter a escolha automática de modelo do Copilot, use `/model auto`. O comando
`/model <id>` seleciona outro modelo do Copilot quando esse provedor está ativo.

`/byok help` funciona localmente, inclusive quando o provedor não responde. Se o terminal nem chegar
a abrir, confira a saída da task e a autenticação do Copilot dentro do DevContainer.

## Escolher outro provedor

| Necessidade                    | Comando                                                | Efeito                                                                             |
| ------------------------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Orientação                     | `/byok help`                                           | Mostra exemplos com um perfil existente quando possível.                           |
| Ver opções                     | `/byok list`                                           | Lista perfis locais, modelos padrão, indicação de custo e resultado recente.       |
| Pré-seleção local              | `/byok plan [perfil]`                                  | Mostra a ordem das tentativas e modelos alternativos sem acessar provedores.       |
| Alinhar após troca pelo agente | `/byok sync`                                           | Adota o vínculo confirmado da sessão atual sem uma nova troca.                     |
| Encontrar uma alternativa      | `/byok find`                                           | Testa perfis sem mudar a sessão principal.                                         |
| Testar um perfil               | `/byok test <perfil> [modelo]`                         | Usa um agente descartável com a configuração escolhida.                            |
| Seleção automática             | `/byok connect` ou `/byok auto select`                 | Testa e tenta conectar o primeiro aprovado.                                        |
| Escolha explícita              | `/byok connect <perfil> [modelo]`                      | Testa apenas o destino informado.                                                  |
| Examinar modelos               | `/byok models` ou `/byok models all-providers refresh` | Consulta o catálogo. A atualização pode acessar provedores externos.               |
| Conferir a troca               | `/byok status`                                         | Compare **Preparada** e **Sessão viva**. A confirmação da rota indica a aplicação. |
| Voltar                         | `/byok copilot` ou `/byok use sdk`                     | Retorna ao Copilot com seleção automática de modelo.                               |

Por exemplo, quando `openrouter-free` aparece na lista,
`/byok connect openrouter-free openrouter/free` testa e conecta o modelo indicado. Substitua os
nomes pelos exibidos na sua instalação. Para evitar duas chamadas, use diretamente `connect` se já
quiser trocar. `find` e `test` nunca dispensam a nova validação feita por `connect`.

## Como funciona a escolha

Por padrão, a seleção BYOK e as sondas exigem evidência de gratuidade para o modelo. A chave, o nome
do perfil e o texto de uma franquia não determinam a tarifa. Use `/byok plan` para ver exclusões
locais, `/byok models` para inspecionar o catálogo e `/byok test kilo` para testar sem trocar. O
filtro `free` não inclui modelos com preço indeterminado. Uma conta gratuita pode consumir cota e
receber 402 ou 429.

O seletor prioriza prova recente de agente nas últimas 24 horas. Uma falha recente pode suspender o
perfil por 15 minutos. A fila interativa tenta até três perfis, com 30 segundos por sonda além da
inicialização e do encerramento. O piso do SDK é 16.384 tokens. O menor limite declarado entre
requisição e TPM prevalece.

A configuração opcional `COPILOT_MODEL_GATEWAY_COST_POLICY=allow-metered` libera solicitações
explícitas que podem custar dinheiro. A fila automática de `/byok connect` continua gratuita. Nas
tools, manter orçamento zero e `unknownCostPolicy=skip`. O modo de qualidade não aumenta o
orçamento. Comandos avançados de troca direta e o Copilot têm políticas próprias.

Para verificar streaming omitido pelo catálogo, use `model_gateway_probe_execute` primeiro em modo
`plan`, com somente `streaming`, provedor, modelo e perfil funcional exatos. Em caso de aprovação, o
apply confirmado usa a mesma chave de idempotência. Uma prova específica recente pode suprir uma
omissão, nunca uma negativa explícita. Recalcule o workflow. Uma prova de agente isolada não
confirma streaming.

O boot não apaga sessões do SDK. A opção `AGENT_SESSION_CLEANUP_ON_BOOT=true` habilita apenas o
diagnóstico de sessões antigas, com o prazo `AGENT_SESSION_MAX_AGE_MS`. O SDK compartilha histórico
entre terminais mesmo com arquivos de estado distintos. A gravação de snapshots não remove os
anteriores. A manutenção explícita de arquivos exige pelo menos 30 dias de inatividade e aplica as
proteções do [roadmap de seleção e retenção](LLM_B_SELECAO_GRATUITA_ADMISSAO_ROADMAP_2026-12-28.md).

Cada tentativa usa uma cópia das configurações. A troca exige uma sessão viva, uma sonda aprovada do
modelo escolhido e a mesma identidade de sessão ao final. Se as sondas falharem, a seleção atual
permanece. Se a troca não for confirmada, consulte `/byok status` antes de enviar outra mensagem. Um
resultado positivo no passado não garante a próxima resposta, especialmente em roteadores gratuitos.

## Recuperação

- **Sem modelo funcionando** — use `/byok copilot`, depois `/sdk doctor`. Se necessário, encerre a
  task e abra novamente. Não reenvie operações com efeitos externos antes de conferir o histórico.
- **Sem perfis** — `/byok env` explica a configuração local. Use `.env.local` e referências a
  segredos. Nunca cole chaves na conversa. Depois use `/byok reload --keep-selection` e
  `/byok list`.
- **Acesso negado ou saldo insuficiente** — revise credenciais e plano do provedor. No caso de
  limite temporário, aguarde ou escolha outro perfil.
- **Modelo indisponível** — consulte `/byok models` e teste outro identificador. `/byok health` e
  `/errors 5` ajudam a distinguir falha externa, configuração e tempo esgotado.
- **Diagnóstico avançado** — `/byok auto policy` inspeciona regras persistentes. A seleção pontual
  não liga a automação contínua. `/byok use <perfil>`, `/byok provider` e `/byok model` continuam
  disponíveis para operadores e não exigem a mesma sonda prévia. Sem BYOK ativo, `/byok model`
  orienta sobre os comandos corretos.

## Quando uma troca ou chamada não termina

- Se o provedor limitar a conta, confira `/byok status` e `/byok plan`. Use `/byok find` para testar alternativas ou `/byok copilot` para escolher o Copilot. Antes de reenviar uma tarefa, confira se alguma ferramenta já teve efeito.
- Se a falha ocorreu antes do envio ao provedor, veja `/sdk doctor` e `/errors 5`.
- Para uma troca presa na preparação, consulte `/byok auto handoffs 20`. Confira a sessão e o destino. Se a linha ainda estiver em `planned` e exibir `/byok cancel-planned <operação> <revisão>`, copie o comando completo para desistir da preparação. Confira `/byok status` antes de escolher novamente.
- Se o SDK já recebeu a solicitação de troca, o cancelamento da preparação será recusado. Aguarde a recuperação e confira a sessão viva. Um timeout não confirma que a operação remota parou.

## Precedência e validação

A task define `LLM_B_PROFILE=resume` e `COPILOT_MODEL=auto`. O primeiro indica retomada. O segundo é
o padrão para uma sessão nova. Sem override, `npm run terminal:llm-b` também tenta retomar. Uma
diretiva para outra sessão não herda a rota da sessão corrente.

1. Escolha um modelo com `/byok connect kilo particle-ai/particle-1:free` ou, no Copilot,
   `/model <id>`. Espere a confirmação.
2. Confira `/byok status`, encerre com `/quit` e abra a task novamente. A sessão deve indicar
   retomada. Compare a seleção preparada com a sessão viva. A retomada não dispara nova sonda.
3. Para voltar voluntariamente ao padrão, use `/byok copilot`. Se já estiver no Copilot, use
   `/model auto`. A preferência configurada prevalece sobre o último modelo concreto usado pelo
   roteador.
4. Se o perfil estiver ausente, incompleto ou divergente do endpoint salvo, confira o aviso de
   retomada e use `/byok list`, `/byok reload --keep-selection` e `/byok connect`. Para forçar o SDK
   na abertura execute `LLM_B_PROFILE=sdk COPILOT_MODEL=auto npm run terminal:llm-b`. Para escolher
   outro perfil use `LLM_B_PROFILE=openrouter-free npm run terminal:llm-b`.

Se o SDK confirmar que a sessão anterior não existe mais, a task abre outra em Copilot Auto.
Use `/byok status` e reconecte o provedor desejado. Uma falha de rede, autenticação ou verificação
da sessão não autoriza substituir o histórico. Resolva a falha indicada e reabra a task.
Nas rotas via ingress, `model-gateway-live` é o nome local usado pelo SDK. A escolha do operador
continua sendo o modelo do provedor. Não selecione o nome local no catálogo BYOK.

O override de abertura é consumido após persistência. Os testes controlados podem passar valor vazio
para administrar a própria rota.

O teste
`npm run terminal:llm-b:live-test -- --byok-real --live-scenario=model-gateway-tools-readonly` exige
evidência de uso de ferramentas, leitura e interação. Na escolha padrão, os perfis locais vêm antes
das rotas de catálogo. Um perfil explícito restringe a tentativa ao perfil indicado. Para testar
especificamente o seletor de catálogo, use `--byok-real-route-profile=repo_agent`. O teste integrado
pode usar serviços pagos conforme a política do catálogo.

A validação local exercitou a rejeição de dois provedores, conexão automática a um terceiro,
resposta real, retorno ao Copilot e reabertura de uma sessão com rota BYOK salva. A sessão manteve o
identificador.

### Como interpretar os resultados de 28 de dezembro

O Copilot respondeu no terminal e cumpriu os 105 critérios do cenário integrado de leitura. No
OpenRouter, a execução com perfil explícito cumpriu 124 de 126 critérios na avaliação inicial. Os
dois restantes passaram ao reavaliar o mesmo registro com o avaliador corrigido. Essa reavaliação
não equivale a uma segunda execução ao vivo. Os controles negativos falharam ao retirar o evento de
uso e trocar o comando de reinício por um inválido.

- O comando `/restart` reinicia a sessão SDK. Para reiniciar apenas a conversa, use
  `/conversation-restart`.
- A verificação de uso consulta o evento `llm.usage` da mensagem inicial do operador. A continuação
  após uma pergunta humana tem outra classificação.
- O diagnóstico separa erros históricos de outros perfis do turno atual. O cliente SDK usado na
  admissão é encerrado antes de abrir o processo interativo.
- A disponibilidade de modelos gratuitos variou entre tentativas. Quando nenhum dos três testes
  passou, o Copilot permaneceu ativo. O comando `/byok status` permite confirmar a rota antes de
  continuar.

Consulte também o
[diagnóstico e roadmap de seleção pelo operador e pelas ferramentas](LLM_B_SELECAO_OPERADOR_TOOLS_ROADMAP_2026-12-28.md).
