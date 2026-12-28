# LLM-B — seleção consecutiva de modelos gratuitos em sessão real

28 de dezembro de 2026 · 19h09–19h17 em São Paulo · versão testada `a78b098e7`

## Veredito

A pré-seleção local foi rápida. A seleção automática funcionou nas duas tentativas e escolheu o
mesmo destino. **A eficácia é parcial para escolher vários modelos diferentes.** Das 12 tentativas,
7 trocaram de rota e responderam, 6 seguiram exatamente a instrução e 5 expiraram. Os cinco timeouts
custaram juntos 158,64 s. Todos preservaram a rota anterior. O caminho mais produtivo nesta janela
foi Kilo. Não há amostra suficiente para concluir que um provedor é sempre superior.

O melhor trecho foi a sequência de quatro conexões pelo Kilo, incluindo três IDs específicos
consecutivos. Para repetir, comece pelo Particle e depois pelo Super VL. Execute uma linha de cada
vez. Faça uma pergunta curta entre os blocos.

```text
/byok connect kilo particle-ai/particle-1:free
/byok status
```

```text
/byok connect kilo nvidia/nemotron-3.5-super-vl:free
/byok status
```

## Protocolo

Executei `npm --silent run terminal:llm-b` em pseudoterminal no DevContainer com as variáveis da
task `LLM_B_PROFILE=sdk` e `COPILOT_MODEL=auto`. Isolei snapshots e pedi porta HTTP dinâmica. Usei a
configuração real, sem liberar preço desconhecido. Não automatizei a interface do VS Code. O
terminal começou e terminou no SDK Copilot.

O plano inicial selecionou dois padrões entre 13 perfis. Excluiu, por exemplo, Groq pelo limite de
6.000 frente ao piso de 16.384 tokens. As tentativas 1 e 12 usaram `/byok connect` sem destino. As
outras dez foram explícitas. Cada sucesso exigiu aprovação de agente, confirmação na mesma sessão,
conferência via `/byok status` e uma nova soma com pedido de apenas um número. Cada falha foi
seguida de inspeção da sessão viva. Nenhum teste de soma foi enviado a uma rota cuja troca falhou.

## Resultados em ordem

Tempos em segundos. Conexão inclui sonda e aplicação até o retorno do prompt. A coluna turno mede da
pergunta ao prompt, sem incluir o status. A primeira conexão antecedeu a instrumentação monotônica.
Medidas com resolução de leitura de aproximadamente 25 ms. O rótulo da rota identifica o vínculo do
SDK. Os IDs automáticos não revelam o modelo físico escolhido pelo agregador.

|  Nº | Perfil          | ID solicitado ou escolhido         | Conexão | Turno | Evidência                           |
| --: | --------------- | ---------------------------------- | ------: | ----: | ----------------------------------- |
|   1 | kilo            | kilo-auto/free                     |     n/d |  5,72 | 217 + 346 → 563                     |
|   2 | openrouter-free | openrouter/free                    |   24,32 | 20,72 | 418 + 237 → 655                     |
|   3 | openrouter-free | nvidia/nemotron-3.5-lightning:free |   14,00 |  4,71 | 359 + 488 → 847                     |
|   4 | openrouter-free | recursive/flint-v1.1:free          |   33,13 |     — | Timeout, Lightning preservado       |
|   5 | openrouter-free | prime-intellect/intellect-4:free   |   31,40 |     — | Timeout, Lightning preservado       |
|   6 | openrouter-free | particle-ai/particle-1:free        |   31,34 |     — | Timeout, Lightning preservado       |
|   7 | openrouter-free | google/gemma-4-31b-it:free         |   31,35 |     — | Timeout, Lightning preservado       |
|   8 | openrouter-free | nvidia/nemotron-3.5-super-vl:free  |   31,42 |     — | Timeout, Lightning preservado       |
|   9 | kilo            | recursive/flint-v1.1:free          |   19,61 |  6,65 | 487 + 345 → 832, com texto indevido |
|  10 | kilo            | particle-ai/particle-1:free        |   11,46 |  6,80 | 278 + 513 → 791                     |
|  11 | kilo            | nvidia/nemotron-3.5-super-vl:free  |   12,85 |  6,38 | 534 + 178 → 712                     |
|  12 | kilo            | kilo-auto/free                     |   14,36 |  5,74 | 325 + 479 → 804                     |

- **Pré-seleção**. Cinco planos consecutivos com sessão aquecida terminaram na primeira leitura de
  25 ms. Listar modelos gratuitos do perfil OpenRouter levou 0,63 s. Não extrapolar para boot frio.
- **Conexão**. Mediana de 14,18 s nas seis conexões bem-sucedidas cronometradas. O primeiro
  resultado ficou fora desta mediana. Mediana de 31,40 s nas falhas. A janela de 30 s da sonda
  exclui parte da preparação e do encerramento.
- **Resposta**. Mediana de 6,38 s em sete turnos. Seis rotas distintas responderam, quatro delas com
  identificadores específicos. O Flint trouxe também a primeira soma da conversa e texto adicional.
  O teste detecta mistura de contexto, sem estabelecer se a origem é modelo, histórico ou adaptador.
- **Continuidade**. As cinco falhas deixaram Lightning ativo. A volta por `/byok copilot` levou 1,56
  s e o status confirmou SDK Copilot. Saída por `/quit` com código 0.
- **Limites**. Tentativas sequenciais e dependentes, sem randomização. Três IDs expiraram no
  OpenRouter e funcionaram mais tarde no Kilo. Isso justifica alternar o provedor, mas não prova a
  causa dos timeouts. Somas não medem qualidade de programação. Não foi testado failover automático
  após falha do primeiro colocado, pois Kilo passou nas duas seleções abertas.

## O que a própria LLM-B consegue fazer

O handler real de planejamento aberto recomendou Kilo Auto em duas execuções isoladas (2,19 s e 0,91
s). Com o perfil repo_agent e IDs restritos houve bloqueio por `missing_capability:streaming`,
inclusive para modelos que já tinham respondido via terminal. A sonda do terminal e as evidências
consultadas pelo workflow não são intercambiáveis.

| Ensaio por ferramenta           | Resultado observado                                                                                                                                                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenRouter Lightning, streaming | Plano autorizado, tentativa registrada. Timeout ao aguardar session.idle em 30 s, zero deltas, 31,32 s registrados. O processo isolado atingiu o limite externo de 110 s sem devolver o resumo. Resultado recuperado do SQLite. |
| Kilo Particle, streaming        | 5 deltas em 6,11 s. O plano mudou de blocked para probe_required.                                                                                                                                                               |
| Kilo Particle, agente           | Com preferredProbeKinds limitado a agent, a sonda passou em 12,62 s. O plano recalculado retornou switch_recommended.                                                                                                           |
| LLM-B em Kilo Auto              | O terminal mostrou uma chamada real ao planejador em 910 ms. A LLM-B relatou probe_required para Kilo Auto após usar também jq para ler o resultado, apesar do pedido de usar apenas o planejador.                              |

Os handlers isolados não compartilhavam necessariamente o contexto ativo da LLM-B. Não trate o
relato do modelo como autorização de troca. As promoções efetivas foram feitas pelos comandos do
operador. A aplicação autônoma de uma troca por tool não foi validada nesta rodada. Uma sonda de
streaming coincidiu com parte da série do OpenRouter. O terminal não executou duas trocas ao mesmo
tempo.

## Tutorial do operador

1. No VS Code abra **Terminal → Executar tarefa → terminal:llm-b**. Aguarde o prompt do Copilot
   Auto. Use `/byok help` mesmo se o modelo estiver sem responder.
2. Execute `/byok plan`. É a maneira mais barata de ver os perfis elegíveis. Para ficar com o
   primeiro que passar, rode `/byok connect` uma vez. Evite encadear `find`, `test` e `connect` para
   o mesmo alvo. A conexão repete a sonda.
3. Execute `/byok status`. Confira **Sessão viva** e **Preparada**. Envie uma pergunta de resposta
   conhecida, por exemplo “Sem ferramentas, quanto é 359 + 488? Responda só com o número.” Espere
   847 e confira o identificador no cabeçalho.
4. Para comparar destinos manualmente, execute um bloco por vez. Espere a confirmação antes da
   pergunta e do bloco seguinte. Os nomes são os deste ambiente.

```text
/byok connect kilo kilo-auto/free
/byok status
```

```text
/byok connect openrouter-free openrouter/free
/byok status
```

```text
/byok connect openrouter-free nvidia/nemotron-3.5-lightning:free
/byok status
```

Para descobrir outros IDs use `/byok models all-providers provider:openrouter-free free 25`. Confira
provedor e preço na fonte antes de copiar. A lista local desta execução chegou a exibir variantes
kilo-auto sob OpenRouter que não apareceram no catálogo público do OpenRouter consultado na mesma
janela. Isso merece uma revisão da origem dos registros.

Se houver timeout, confira `/byok status` e `/byok health`. Não atribua ao novo modelo uma resposta
da rota que permaneceu ativa. Após duas falhas seguidas no mesmo provedor, recomendo mudar de perfil
em vez de percorrer a lista. Esse limite é uma recomendação operacional. Use `/byok copilot` para
voltar e confira o status. O Copilot obedece à política da conta. A seleção gratuita BYOK não
garante franquia no Copilot.

## Tutorial da LLM-B

Pedido sugerido para colar no terminal quando a sessão estiver respondendo

> Use model_gateway_workflow_plan para encontrar uma rota gratuita para repo_agent com prova de
> agente recente. Preserve a sessão. Não use preço desconhecido. Se precisar testar, planeje uma
> candidata por vez, respeite as aprovações e recalcule o plano. Só promova uma rota recomendada.
> Após a troca, informe a rota efetiva e o resultado da verificação. Se não houver candidata,
> explique o bloqueio e preserve a sessão atual.

Entrada usada no handler real de `model_gateway_workflow_plan`. Gere outro prefixo para uma nova
operação. Para restringir, preencha por exemplo `providerId` com `openrouter` e `candidateModelIds`
com `["nvidia/nemotron-3.5-lightning:free"]`.

```json
{
  "objective": "same_session_route_switch",
  "taskProfile": "repo_agent",
  "runtimeId": null,
  "providerId": null,
  "candidateModelIds": [],
  "preferredProbeKinds": ["chat", "agent"],
  "maxSnapshotAgeHours": 24,
  "maxCandidates": 5,
  "maxProbeCount": 1,
  "maxEstimatedCostUsd": 0,
  "idempotencyKeyPrefix": "live-plan-20261228",
  "includeCatalogRefreshPlan": false,
  "includeRouteSwitchPlan": true,
  "requireRuntimeProof": true
}
```

- Leia `selectionDecision.status`. Em `probe_required`, use os argumentos gerados para a primeira
  candidata em `model_gateway_probe_execute` com `mode=plan`. Confira autorização, modelo, provedor,
  perfil BYOK, perfil funcional e tipo da sonda. Só então use `apply` com confirmação, mesma chave,
  orçamento zero e `unknownCostPolicy=skip`. Recalcule o workflow após cada resultado.
- Em `blocked`, peça `includeDetailedEvidence=true` e examine
  `detailedEvidence.discoveryRoutePlan.summary`. Se faltar evidência de streaming e não houver
  negativa explícita, planeje uma sonda específica `streaming`. Respeite o período de espera. Se
  falhar, não force a promoção.
- Em `switch_recommended`, use os passos gerados para `model_gateway_route_switch`, primeiro plano e
  depois aplicação confirmada. Se `automaticContinuation.armed=true`, encerre o turno. No próximo,
  confira `model_gateway_operation_status`. O operador pode alinhar o terminal via `/byok sync` e
  verificar `/byok status`. Para escolher outro destino, restrinja a lista e recalcule o plano. Um
  plano aberto pode recomendar o mesmo vencedor.

## Próximas verificações

1. Medir o tempo após a persistência até o encerramento do SDK. Reproduzir o timeout em processo
   isolado, separando espera por resposta, abort e descarte.
2. Comparar os identificadores de provedor e o perfil funcional nas provas do terminal e do
   workflow. Reaproveitar somente evidências equivalentes, com validade e escopo explícitos.
3. Exibir o custo esperado de nova tentativa e sugerir troca de provedor após timeouts consecutivos.
   Preservar a última rota confirmada.
4. Testar a promoção autônoma em sessão descartável, com leitura do status no turno seguinte e
   retorno ao vínculo inicial. Medir também se o plano compacto cabe diretamente na resposta da
   tool.
5. Repetir em outras janelas com ordem alternada, uma tarefa de leitura de arquivo sintético e saída
   estruturada validada. Separar falha de transporte, falha de protocolo e erro semântico.
