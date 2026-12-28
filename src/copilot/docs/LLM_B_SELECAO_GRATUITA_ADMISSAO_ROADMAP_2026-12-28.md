# LLM-B e Model Gateway — seleção gratuita antes de consumir cota

28/12/2026 · Entrada normal pelo comando VS Code `terminal:llm-b`. Complementa
[as observações da sessão](LLM_B_MODEL_GATEWAY_ROUTE_TRIAL_GAPS_ROADMAP_2026-12-28.md) e o
[guia do operador](TERMINAL_LLM_B_COPILOT_BYOK_GUIA_2026-12-28.md).

## Índice

1. [Diagnóstico](#diagnóstico)
2. [Contrato alvo](#contrato-alvo)
3. [Roadmap e critérios](#roadmap-e-critérios)
4. [Protocolo de medição](#protocolo-de-medição)

## Diagnóstico

O objetivo é reduzir tempo até uma resposta utilizável e chamadas desperdiçadas. Uma chave permite
autenticação. Não informa preço, franquia, disponibilidade nem direito de uso. O Copilot continua
como ponto de partida. O filtro econômico diz respeito à descoberta e às sondas BYOK. Não altera a
conta Copilot nem promete que uma assinatura ou a infraestrutura local não tenha custo.

Amostra local anterior à implementação, sem sondas externas, SQLite ativo, 13 perfis, catálogo JSON
de 88 MiB. A primeira chamada de planRoute para repo_agent com elegibilidade, sem prova obrigatória,
levou 7,800 s. As quatro primeiras opções foram dois modelos Chutes, Gemini 3.6 Flash e Gemini 2.5
Flash Native Audio. Houve 2.343 rejeições por streaming e 1.347 por tools, com sobreposição. A ordem
exata do relatório anterior não é uma constante. Com orçamento zero e skip, planProbes selecionou
Kilo, rejeitou Groq por preço desconhecido e Gemini por preço positivo. O perfil de execução
projetado para Kilo era nulo. Uma medição isolada não caracteriza latência típica.

| Evidência do relatório | Resultado da leitura do código                                                                                                       | Consequência                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| G1, autenticação       | backoff-planner compara modelo e perfil. O identificador funcional repo_agent sozinho não identifica uma conta                       | Não generalizar 401 entre contas. 402 pode ser restrição de um modelo. Exigir escopo inequívoco                   |
| G2, Groq               | planner usa 1.200 + 250 tokens como estimativa econômica. admission impõe piso de 16.384 e escolhia um limite em detrimento do outro | Avaliar o menor limite efetivo antes da fila. Não diminuir o contrato do agente                                   |
| G3 e G5                | workflow-planning recria IDs ausentes do top global com score nulo e sem prova, inclusive rejeitados                                 | Restringir antes de ordenar. Separar rejeições de candidatos executáveis, preservar prova e idade                 |
| G4                     | recommendations exige streaming declarado ou parâmetro stream. Kilo tem tools e preços zero, sem declaração de streaming             | Deltas não certificam streaming. Teste de agente explícito e aprovação automática estrita são decisões diferentes |
| G6                     | refresh copia a geração anterior em nextSnapshot. O armazenamento pode datar a gravação depois                                       | Datar a revisão criada, preservar datas das evidências e indicar fontes omitidas                                  |
| G7                     | prontidão, binding e promoção são estados diferentes. A seção 8 substitui a conclusão provisória da seção 1                          | A troca Kilo foi confirmada. Não reaplicar. Não promover nem apagar o handoff alheio                              |

A fila do terminal usava profileFreeTier inclusive quando inferido do nome, freeFirst ou texto de
limite. O botão de qualidade permitia preço desconhecido. Preço só de entrada igual a zero também
era tratado como gratuito. Uma estimativa arredondada a zero não prova gratuidade. A seleção por
perfil tentava até três vezes por 30 s. O histórico informa timeout de 60 s em outra superfície. A
prova negativa local de orçamento não deve ser atribuída ao provedor.

## Contrato alvo

1. Identificar provedor, modelo exato, perfil de conta e perfil funcional. Restringir pedidos
   explícitos antes do corte. Não confundir kilo e openrouter quando ambos oferecem openrouter/free.
2. Preço positivo prevalece sobre dicas. Admitir preços de entrada e saída zero com ausência de
   tarifa adicional positiva ou declaração inequívoca de rota gratuita. Preço ausente ou parcial
   permanece indeterminado. Nome da conta, chave, prioridade de custo e sucesso passado não são
   prova. Uma franquia gratuita de um modelo tarifado exige evidência de direito e teto de uso, sem
   extrapolação.
3. Aplicar requisitos de modalidade, ferramentas, streaming, orçamento e janela de falhas antes de
   enviar. Não tentar resolver 404 trocando a credencial. Não promover timeout a erro de
   autenticação.
4. Ordenar os sobreviventes por utilidade e evidência. Mostrar o melhor comprovado separadamente.
   Uma shortlist impossível deve ficar vazia com motivo e alternativa Copilot. Uma prova recente não
   autoriza trocar conta, endpoint ou sessão.
5. Revalidar no apply, com confirmação e idempotência, manter o risco de mudança externa explícito.
   Preservar a distinção entre plano, chamada efetuada, troca diferida e confirmação na mesma
   sessão.

## Roadmap e critérios

### Faixa A — custo e tempo local

- [x] Fase A1. Classificação única de custo
  - [x] A1.1 Cobrir preço parcial, taxa fixa, negativo, desconhecido e conflito entre dicas e preço.
  - [x] A1.2 Integrar fila do terminal, sondas e workflow sem elevar orçamento por qualidade.
- [x] Fase A2. Admissão
  - [x] A2.1 Comparar TPM e limite por requisição com o piso compartilhado.
  - [x] A2.2 Explicar bloqueio local antes de consumir vaga ou iniciar SDK.

### Faixa B — escolha e prova

- [x] Fase B1. Reduzir trabalho
  - [x] B1.1 Restringir provider e IDs antes do top e indexar evidência por avaliação.
  - [x] B1.2 Medir plano real e garantir que nenhuma rejeição seja inventada como candidata.
- [x] Fase B2. Preservar semântica
  - [x] B2.1 Projetar prova, data, rejeições e resultado de admissão separadamente.
  - [x] B2.2 Manter bloqueio por streaming e separar cooldown de conta e modelo.

### Faixa C — observabilidade e validação

- [x] Fase C1. Catálogo e sessão
  - [x] C1.1 Corrigir geração do snapshot e indicar refresh parcial.
  - [x] C1.2 Verificar proteção da sessão e origem de handoffs sem alterar o ledger histórico.
- [x] Fase C2. Regressão
  - [x] C2.1 Executar testes de política, terminal, tools, catálogo e tipagem estrita.
  - [x] C2.2 Exercitar task, comparar planos e registrar limites encontrados.

## Protocolo de medição

Usar o bootstrap SQLite da aplicação. Medir planRoute com repo_agent, evaluateEligibility ligado,
requireAgentProbeOk e requireRuntimeProof desligados, maxCandidates 4. Repetir com prova exigida.
Verificar planProbes para Kilo, Groq e Gemini com limite 1, agent e orçamento zero. Medir quantidade
selecionada e razões, sem executar candidatas rejeitadas. Conferir /byok plan, /byok find e status
em terminal isolado. Separar latência de disco, custo local e tempo externo. Não reproduzir falhas
de pagamento com chamadas reais. Não divulgar chaves, payload de autenticação ou IDs de sessão.

Se uma rota antes disponível desaparecer, conferir preço, perfil, idade da prova e capacidades nessa
ordem. Para recuperação imediata usar /byok copilot. Reverter as mudanças de política por arquivo,
sem apagar evidências ou modificar configurações de conta.

## Execução e resultados

### Decisões implementadas

- A política padrão só aceita custo zero na fila automática. A classificação em `routing/cost.js`
  compara tarifas numéricas de entrada, saída e adicionais. O contrato também reconhece pools
  específicos de Kilo e OpenRouter e o nível explicitamente gratuito da rota quando não há preços.
  Chave, texto livre, nome do perfil, prova anterior e prioridade de qualidade não bastam. Uma
  tarifa positiva tem precedência. `COPILOT_MODEL_GATEWAY_COST_POLICY=allow-metered` é uma opção
  deliberada para diagnóstico explícito, com potencial de cobrança. Não foi habilitada no ambiente.
- A leitura pelo terminal busca apenas a projeção exata no SQLite. A fila de perfis utiliza os
  modelos padrão configurados. Para examinar alternativas, usar `/byok models`. O filtro de
  recomendação é gratuito por padrão. A listagem completa continua disponível.
- A admissão usa o menor teto declarado. O plano expõe perfil, limite, piso e
  `providerAttempted=false`. Bloqueios não ocupam vaga no orçamento. As ações do workflow respeitam
  as modalidades realmente selecionadas. O modo de qualidade conserva os limites.
- O controle de saúde aguarda hidratação antes de indexar os dados e consulta o perfil funcional
  exato. Evidências de autenticação com conta inequívoca suspendem novas tentativas dessa conta por
  até 15 minutos. Uma prova posterior de sucesso libera a conta. Não se propagam 403, 402 ou 404
  indiscriminadamente. Uma recusa por saldo pode ter alcance diferente de uma assinatura necessária
  para um único modelo. Overlays de conta continuam tratando indisponibilidade conhecida.
- A classificação de streaming requer evidência própria. Para uma rota textual com ferramentas e
  declaração ausente, uma solicitação explícita de uma única sonda streaming pode produzir essa
  prova. Falta de deltas, prova expirada, perfil diferente ou negativa expressa não suprem o
  contrato. O catálogo permanece inalterado. O retorno compacto inclui rejeições, horário da prova e
  estado de agente.
- Fontes selecionadas e omitidas aparecem separadas da data da revisão. O refresh passou a criar uma
  nova data de snapshot. A data da fonte continua sendo a de cada evidência. Não foi forçado refresh
  remoto. O resumo de handoffs inclui origem e agrupamento por sessão e destino. Nenhuma troca
  pendente foi executada.

### Verificação operacional

| Exercício                                  | Observação                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------- |
| Terminal em PTY, mesma entrada npm da task | 2 dos 13 perfis na fila, Kilo seguido de OpenRouter. O teste explícito de Kilo passou |
| Groq, qwen/qwen3.6-27b                     | 6.000 contra 16.384, zero sondas selecionadas                                         |
| Gemini Native Audio                        | Tarifa positiva e incompatibilidade de modalidade, zero sondas                        |
| Kilo antes da prova dedicada               | Prova agent presente e missing_capability:streaming visível                           |
| Kilo após plan e apply de streaming        | Quatro deltas, operação concluída. O plano estrito encontrou agent e streaming        |
| Workflow global e shortlist Kilo           | Ambos recomendaram a mesma rota e perfil sem pedir nova sonda. Nenhum apply de troca  |
| Workflow restrito ao Groq                  | attention_required, sem candidata inventada nem plano de apply                        |

Em uma execução com o catálogo real, planRoute caiu de 7,800 s na amostra inicial para 1,327 s e 111
ms na segunda avaliação da mesma leitura. São observações pontuais, com caches diferentes. O
workflow completo apresentou um pico de 55,300 s. Na repetição instrumentada, o global levou 1,498
s, dos quais 74 ms no overview, 1,268 s na primeira avaliação, 117 ms na segunda e 31 ms em
evaluateModels. A shortlist Kilo levou 1,248 s e Groq 1,233 s. O pico não foi reproduzido nem
explicado. A conclusão segura é a redução de tentativas inúteis, sem garantia de latência.

### Incidente de retenção e correção

O primeiro boot isolado da task disparou a limpeza automática existente no SDK compartilhado. Foram
excluídas duas sessões, inclusive a sessão do relatório. O cálculo usava criação em lugar da última
atividade. O arquivo de estado isolado não separa o armazenamento do SDK. Foram preservadas cópias
locais das transcrições de 27 e 28/12 e dos eventos associados em
`data/copilot-terminal/recovery-snapshot/`, fora do Git. Não foi possível restaurar integralmente as
sessões originais. O boot nunca mais invoca a exclusão de sessões. O valor opcional
`AGENT_SESSION_CLEANUP_ON_BOOT=true` gera apenas diagnóstico. O SDK não oferece aqui uma prova
confiável de ausência de uso por outro terminal. As rotinas de manutenção manual do SDK continuam
disponíveis separadamente.

### Faixa E — retenção conservadora

- [x] E1. Separar diagnóstico e mutação. O boot não exclui mesmo se a flag for ativada.
- [x] E2. Retirar a poda da gravação de snapshots. O limite de quantidade protege os mais recentes e
      não basta para justificar a remoção.
- [x] E3. Na manutenção explícita exigir mais de 30 dias para criação lógica, acesso, modificação e
      alteração de metadados. O prazo foi adotado como margem conservadora. Não há limpeza
      retroativa neste lançamento.
  - [x] E3.1 Somente um snapshot auto-shutdown válido com substituto posterior da mesma sessão pode
        sair. Preservar cópias manuais, perguntas pendentes, diálogo ativo ou pausado, arquivos
        desconhecidos, links e o último ponto por sessão.
  - [x] E3.2 Exigir schema de trace, nome correspondente e latest.json legível. Preservar o destino
        de latest, inclusive quando ele está fora dos primeiros registros ordenados por modificação.
  - [x] E3.3 Antes de unlink, sob o lock do serviço de arquivos, comparar dispositivo, inode,
        tamanho, datas, tipo e quantidade de links. Um arquivo alterado desde a inspeção permanece
        no disco.
- [x] E4. Validar a política com sessões simuladas, diretórios temporários e substituição
      concorrente.

Limites conhecidos. A data de acesso pode ser imprecisa sob noatime ou relatime e a própria leitura
pode adiar a próxima poda. O lock coordena os clientes do serviço. Não há garantia de exclusividade
contra outro programa que ignore esse lock. Por isso a inicialização e a gravação não fazem
exclusões automáticas de históricos. Os arquivos de recuperação do incidente estão fora dessas
pastas.

### Medição da seleção

O registro ativo no SQLite duplicava 71.519.292 caracteres de JSON. A leitura reduzida ainda
desserializava os dados completos e os sobrepunha com as tabelas relacionais. A leitura de
roteamento agora projeta apenas a identidade da revisão e os dados necessários na mesma transação.
Na próxima gravação regular, o cabeçalho guarda metadados e tombstones. As demais coleções continuam
nas respectivas tabelas. Não regravamos o banco de produção para realizar o teste.

| Etapa                             | Mediana anterior | Mediana atual | p95 anterior | p95 atual |
| --------------------------------- | ---------------: | ------------: | -----------: | --------: |
| Primeira leitura de cada workflow |         1.206 ms |        510 ms |     2.122 ms |    547 ms |
| Plano com prova no mesmo workflow |            93 ms |         92 ms |       112 ms |    117 ms |

Protocolo de 30 pares antes e 30 depois no mesmo catálogo, novo control plane a cada par,
`repo_agent`, quatro candidatos, descoberta seguida de prova obrigatória. Mediana pelos dois pontos
centrais e p95 pela posição 29, sem limpar caches do sistema. Todos os planos selecionaram
`kilo/kilo-auto/free`. A melhoria é da leitura inicial. Não há evidência de redução na reavaliação.
A medição não reproduziu o pico histórico de 55,3 segundos.

### Acompanhamento

- [x] Faixa D, fase D1. Medir 30 pares com nova leitura e com reutilização no workflow.
  - [ ] D1.1 Registrar leituras SQLite, espera por hidratação, CPU e I/O para atribuir o pico.
  - [x] D1.2 Definir p50 e p95 antes de introduzir cache entre workflows.
- [ ] Faixa D, fase D2. Expandir cobertura de franquias com dados confiáveis de cada conta.
  - [ ] D2.1 Exigir teto sem cobrança e prazo de validade antes de permitir modelo tarifado.
  - [ ] D2.2 Diferenciar esgotamento geral de recusa por modelo quando o provedor fornecer essa
        informação.

### Validações finais

A seleção ampliada de testes de agente, terminal, SDK, ferramentas e Model Gateway passou em 2.999
casos distribuídos por 226 arquivos. O typecheck estrito de src/copilot e dos scripts do Model
Gateway e o ESLint dos arquivos alterados passaram. A verificação global de tipos dos testes
unitários continuou com 303 erros fora dos testes trabalhados. Não houve validação real dos demais
provedores.
