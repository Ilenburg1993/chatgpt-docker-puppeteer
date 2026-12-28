# Terminal LLM-B e escolha de modelos

Atualizado em 28 de dezembro de 2026.

## Começar pelo VS Code

Em **Terminal → Executar tarefa**, escolha **terminal:llm-b**. A task abre o Copilot no DevContainer. Aguarde a indicação de prontidão. Para manter a escolha automática de modelo do Copilot, use `/model auto`. O comando `/model <id>` seleciona outro modelo do Copilot quando esse provedor está ativo.

`/byok help` funciona localmente, inclusive quando o provedor não responde. Se o terminal nem chegar a abrir, confira a saída da task e a autenticação do Copilot dentro do DevContainer.

## Escolher outro provedor

| Necessidade | Comando | Efeito |
| --- | --- | --- |
| Orientação | `/byok help` | Mostra exemplos com um perfil existente quando possível. |
| Ver opções | `/byok list` | Lista perfis locais, modelos padrão, indicação de custo e resultado recente. |
| Pré-seleção local | `/byok plan [perfil]` | Mostra a ordem das tentativas e modelos alternativos sem acessar provedores. |
| Alinhar após troca pelo agente | `/byok sync` | Adota o vínculo confirmado da sessão atual sem uma nova troca. |
| Encontrar uma alternativa | `/byok find` | Testa perfis sem mudar a sessão principal. |
| Testar um perfil | `/byok test <perfil> [modelo]` | Usa um agente descartável com a configuração escolhida. |
| Seleção automática | `/byok connect` ou `/byok auto select` | Testa e tenta conectar o primeiro aprovado. |
| Escolha explícita | `/byok connect <perfil> [modelo]` | Testa apenas o destino informado. |
| Examinar modelos | `/byok models` ou `/byok models all-providers refresh` | Consulta o catálogo. A atualização pode acessar provedores externos. |
| Conferir a troca | `/byok status` | Compare **Preparada** e **Sessão viva**. A confirmação da rota indica a aplicação. |
| Voltar | `/byok copilot` ou `/byok use sdk` | Retorna ao Copilot com seleção automática de modelo. |

Por exemplo, quando `openrouter-free` aparece na lista, `/byok connect openrouter-free openrouter/free` testa e conecta o modelo indicado. Substitua os nomes pelos exibidos na sua instalação. Para evitar duas chamadas, use diretamente `connect` se já quiser trocar. `find` e `test` nunca dispensam a nova validação feita por `connect`.

## Como funciona a escolha

A seleção interativa automática considera perfis configurados com modelo explícito e indicação de gratuidade. Essa indicação pode vir do nome ou dos metadados do perfil. Confira as condições do serviço. Testes reais enviam solicitações externas e podem consumir cota. A seleção explícita também aceita perfis pagos.

O ranking prioriza a aprovação recente da sonda de agente nas últimas 24 horas e considera a presença de um roteador de modelos gratuitos. Uma falha mais recente que o sucesso suspende a seleção automática daquele perfil por 15 minutos. Um teste explícito permite verificar novamente após corrigir a configuração. O terminal avalia até três perfis em sequência, com 30 segundos por sonda, além do custo de inicialização e encerramento.

Cada tentativa usa uma cópia das configurações. A troca exige uma sessão viva, uma sonda aprovada do modelo escolhido e a mesma identidade de sessão ao final. Se as sondas falharem, a seleção atual permanece. Se a troca não for confirmada, consulte `/byok status` antes de enviar outra mensagem. Um resultado positivo no passado não garante a próxima resposta, especialmente em roteadores gratuitos.

## Recuperação

- **Sem modelo funcionando** — use `/byok copilot`, depois `/sdk doctor`. Se necessário, encerre a task e abra novamente. Não reenvie operações com efeitos externos antes de conferir o histórico.
- **Sem perfis** — `/byok env` explica a configuração local. Use `.env.local` e referências a segredos. Nunca cole chaves na conversa. Depois use `/byok reload --keep-selection` e `/byok list`.
- **Acesso negado ou saldo insuficiente** — revise credenciais e plano do provedor. No caso de limite temporário, aguarde ou escolha outro perfil.
- **Modelo indisponível** — consulte `/byok models` e teste outro identificador. `/byok health` e `/errors 5` ajudam a distinguir falha externa, configuração e tempo esgotado.
- **Diagnóstico avançado** — `/byok auto policy` inspeciona regras persistentes. A seleção pontual não liga a automação contínua. `/byok use <perfil>`, `/byok provider` e `/byok model` continuam disponíveis para operadores e não exigem a mesma sonda prévia. Sem BYOK ativo, `/byok model` orienta sobre os comandos corretos.

## Precedência e validação

A task define `LLM_B_PROFILE=sdk`. O comando `npm run terminal:llm-b` também inicia com Copilot por padrão. Para escolher um perfil em uma execução avulsa, passe `LLM_B_PROFILE=openrouter-free npm run terminal:llm-b` no shell. Um seletor salvo em disco não substitui a escolha inicial da task. A preferência de abertura é consumida uma vez para permitir trocas na sessão. Os cenários controlados de teste reservam o valor vazio para administrar a própria rota.

O teste `npm run terminal:llm-b:live-test -- --byok-real --live-scenario=model-gateway-tools-readonly` exige evidência de uso de ferramentas, leitura e interação. Na escolha padrão, os perfis locais vêm antes das rotas de catálogo. Um perfil explícito restringe a tentativa ao perfil indicado. Para testar especificamente o seletor de catálogo, use `--byok-real-route-profile=repo_agent`. O teste integrado pode usar serviços pagos conforme a política do catálogo.

A validação local exercitou a rejeição de dois provedores, conexão automática a um terceiro, resposta real, retorno ao Copilot e reabertura de uma sessão com rota BYOK salva. A sessão manteve o identificador.

### Como interpretar os resultados de 28 de dezembro

O Copilot respondeu no terminal e cumpriu os 105 critérios do cenário integrado de leitura. No OpenRouter, a execução com perfil explícito cumpriu 124 de 126 critérios na avaliação inicial. Os dois restantes passaram ao reavaliar o mesmo registro com o avaliador corrigido. Essa reavaliação não equivale a uma segunda execução ao vivo. Os controles negativos falharam ao retirar o evento de uso e trocar o comando de reinício por um inválido.

- O comando `/restart` reinicia a sessão SDK. Para reiniciar apenas a conversa, use `/conversation-restart`.
- A verificação de uso consulta o evento `llm.usage` da mensagem inicial do operador. A continuação após uma pergunta humana tem outra classificação.
- O diagnóstico separa erros históricos de outros perfis do turno atual. O cliente SDK usado na admissão é encerrado antes de abrir o processo interativo.
- A disponibilidade de modelos gratuitos variou entre tentativas. Quando nenhum dos três testes passou, o Copilot permaneceu ativo. O comando `/byok status` permite confirmar a rota antes de continuar.

Consulte também o [diagnóstico e roadmap de seleção pelo operador e pelas ferramentas](LLM_B_SELECAO_OPERADOR_TOOLS_ROADMAP_2026-12-28.md).
