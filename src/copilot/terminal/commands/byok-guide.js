// @ts-check
import { armReserve } from '../byok/reserve.js';
import {
    bindingTag,
    createProfileScopes,
    profileAllowance,
    checkProfileAccess,
    reserveProfileAllowance,
} from '../../model-gateway/account-access/profile-access.js';
import { canonicalGatewayProviderId } from '../../model-gateway/providers/endpoints/index.js';
import { freeSelectionOnly, routeIsFree } from '../../model-gateway/routing/cost.js';
import {
    SqliteModelGatewayCatalogStore,
    activateModelGatewayByokProfileEnv,
    materializeModelGatewayActiveByokProfileEnv,
} from '#copilot/model-gateway';
import { requestTerminalLiveByokRouteSwitch } from '../byok/live/index.js';
import { listTerminalSdkSessionInventory } from '../frontend/index.js';
import { terminalThemeRow } from '../state/theme/index.js';
/** @param {string|undefined} example */
export function terminalByokGuide(example) {
    const choice = example ?? '<perfil>';
    return [
        'A task retoma o último modelo. Sessões novas começam em Copilot Auto. Estes comandos funcionam sem resposta do modelo.',
        '/byok reserve <perfil> [modelo]   Testar e reservar uma rota gratuita nesta sessão por 15 min. Em falha, usar uma vez antes do Copilot.',
        '/byok fallback copilot   Cancelar a reserva e voltar ao retorno direto. /byok fallback off desliga a recuperação simples.',
        '/byok fallback [status|off|copilot]   Recuperação após falha BYOK. A automação avançada tem prioridade. Não repete mensagens.',
        '/byok copilot   Voltar ao Copilot na mesma sessão. Use /model auto ou /model <id> no Copilot.',
        'Várias chaves? Crie um perfil por chave com apiKeyEnv ou bearerTokenEnv próprio. Para cota comum, repita metadata.quotaGroup.',
        'No Gemini, use o mesmo quotaGroup por projeto. Só declare grupos distintos para cotas independentes. Um 429 sem escopo continua global.',
        'Ao trocar uma chave com o terminal fechado, registre metadata.credentialChangedAt em UTC (ISO 8601 com Z).',
        '/byok accounts [provedor]   Ver perfis por provedor, chaves repetidas e grupos de cota sem chamar a API.',
        'Workers AI, NVIDIA e Cerebras · /byok access <perfil> pode indicar /byok test para uma tentativa manual em até 60 s, sem trocar a sessão.',
        '/byok rank [perfil]   Ordenar modelos de programação por provas, ferramentas, raciocínio, contexto e custo zero.',
        '/byok list   Ver perfis, modelos, custo indicado e saúde.',
        '/byok plan [perfil] [modelo]   Inspecionar a ordem e as alternativas locais sem chamar APIs.',
        '/byok access <perfil> [modelo Workers AI ou NVIDIA]   Consultar acesso e franquia quando disponível, sem gerar texto.',
        '/byok access <perfil> --peers   Comparar contas do provedor. Até 3 consultas distintas, sem inferência.',
        '/byok access cerebras-free   Se o plano Free estiver declarado, habilita uma tentativa manual por 60 s. Saldo desconhecido.',
        '/byok access openrouter-free   Atualizar a cota diária. Confira o saldo em /byok plan openrouter-free.',
        '/byok find   Testar até 3 modelos gratuitos confirmados, sem trocar.',
        'Uma tarifa positiva exige franquia verificada sem excedentes. A chave não determina o preço.',
        'A sonda agent não certifica streaming. Use /byok plan para ver bloqueios locais.',
        '/byok connect   Testar e conectar o primeiro aprovado. Atalho equivalente: /byok auto select.',
        '/byok test ' + choice + '   Testar só este perfil, sem trocar.',
        '/byok connect ' + choice + '   Testar e usar o perfil escolhido.',
        '/byok models   Consultar modelos. Para escolher outro, use /byok connect <perfil> <modelo>.',
        '/byok sync   Adotar a rota viva após troca pela LLM-B, sem reiniciar nem chamar o provedor.',
        '/byok auto handoffs 20   Inspecionar trocas. Só uma preparação ainda sem chamada ao SDK admite /byok cancel-planned.',
        '/byok status   Comparar a seleção preparada com a sessão ativa.',
        'Os testes usam a API e podem consumir cota. O rótulo gratuito não garante saldo.',
        'Sem resposta? Use /byok copilot e /sdk doctor. Sem perfis? Veja /byok env.',
        'Avançado: /byok use <perfil> e /byok model <id> não testam antes. /byok auto policy mostra as regras de automação.',
    ];
}

/** @param {number|undefined|null} code @param {string} status */
export function probeAdvice(code, status) {
    if (status === 'admission-blocked')
        return 'teste bloqueado antes do envio. Confira os limites em /byok status ou escolha outro perfil';
    if (code === 401 || code === 403) return 'acesso negado. Confira a chave e as permissões em /byok env';
    if (code === 402) return 'saldo ou plano insuficiente. Escolha outro perfil';
    if (code === 404 || code === 410) return 'modelo indisponível. Consulte /byok models';
    if (code === 429) return 'limite atingido. Aguarde ou tente outro perfil';
    return 'teste de agente sem aprovação (' + status + '). Consulte /byok health';
}

/**
 * @param {string} sub
 * @param {string[]} rest
 * @param {(model?:string)=>ReturnType<typeof import('../../model-gateway/profiles/index.js').rankTerminalProfiles>} rank
 * @param {{
 * listCandidates?:(provider:string)=>{providerId:string,providerModel:string,vision:boolean}[],
 * println:(line:string)=>void,selectors:readonly string[],clearRuntimeSelectors:()=>void,
 * probe:(selection:{env:Record<string,string|undefined>,profile:string,provider:string,model:string,baseUrl:string|null,wireApi:string|null,timeoutMs:number})=>Promise<{ok:boolean,model:string|null,status:string,providerAttempted?:boolean,providerFailure?:{kind?:string,statusCode?:number|null,operatorAction?:string|null,operatorLabel?:string|null}|null}>
 * }} context
 */
export async function guideSelection(
    sub,
    rest,
    rank,
    { println, selectors, clearRuntimeSelectors, probe: test, listCandidates },
) {
    const reserving = sub === 'reserve';
    if (reserving && (!rest[0] || rest.length > 2)) return println('Uso: /byok reserve <perfil> [modelo]');
    if (rest.length > 2 || (sub === 'test' && !rest[0]) || (sub === 'list' && rest.length)) {
        println(
            'Uso: /byok plan [perfil] [modelo] · /byok list · /byok find · /byok test <perfil> [modelo] · /byok connect [perfil] [modelo]',
        );
        return;
    }

    const ranked = rank(
        reserving || sub === 'plan' || sub === 'connect' || sub === 'test' || sub === 'find' ? rest[1] : undefined,
    );
    if (sub === 'accounts') {
        if (rest.length > 1) return println('Uso: /byok accounts [provedor]');
        const scopes = createProfileScopes();
        const rows = ranked
            .filter(
                ({ profile: p }) =>
                    !rest[0] || canonicalGatewayProviderId(p.preset) === canonicalGatewayProviderId(rest[0]),
            )
            .sort(
                (a, b) =>
                    String(a.profile.preset).localeCompare(String(b.profile.preset)) ||
                    a.profile.name.localeCompare(b.profile.name),
            );
        if (!rows.length) return println('Nenhuma conta encontrada. Veja /byok list e /byok env.');
        println('Perfis locais · contas distintas podem compartilhar limites. Confirme com /byok access <perfil>.');
        for (const { profile: p, status } of rows) {
            const peers = rows.map((r) => r.profile.name).filter((name) => name !== p.name);
            const duplicates = peers.filter((name) => scopes.sameCredential(name, p.name));
            const shared = peers.filter((name) => scopes.sameQuota(name, p.name));
            println(
                [
                    p.preset,
                    p.name,
                    status,
                    scopes.invalidRotation(p.name)
                        ? 'metadata.credentialChangedAt inválido ou futuro, ignorado. Use UTC com Z.'
                        : null,
                    scopes.changedAt(p.name)
                        ? 'credencial alterada em ' + new Date(scopes.changedAt(p.name)).toISOString()
                        : null,
                    duplicates.length ? 'mesma chave que ' + duplicates.join(', ') : null,
                    shared.length ? 'cota comum com ' + shared.join(', ') : 'sem vínculo de cota identificado',
                    '/byok plan ' + p.name,
                ]
                    .filter(Boolean)
                    .join(' · '),
            );
        }
        return;
    }
    if (sub === 'sync') {
        if (rest.length) return println('Uso: /byok sync');
        const inventory = await listTerminalSdkSessionInventory().catch(() => null);
        const live = inventory?.persistedByokBinding;
        if (
            !inventory?.currentSessionId ||
            inventory.persistedSessionId !== inventory.currentSessionId ||
            (live !== null && typeof live?.['enabled'] !== 'boolean')
        ) {
            return println('Sem vínculo confirmado da sessão atual. Consulte /session sdk e /byok status.');
        }
        if (!live || !live['enabled']) {
            clearRuntimeSelectors();
            process.env['COPILOT_BYOK_ENABLED'] = 'false';
            return println('Seleção alinhada ao Copilot. A sessão foi preservada.');
        }
        const p = ranked.find((row) => row.profile.name === live['profile'])?.profile;
        const model = live['model'];
        if (
            !p?.ready ||
            !p.preset ||
            !p.baseUrl ||
            p.baseUrl !== live['baseUrl'] ||
            p.providerType !== live['providerType'] ||
            typeof model !== 'string' ||
            !model.trim() ||
            model === 'auto'
        ) {
            return println(
                'Não foi possível confirmar o perfil e o endpoint. Seleção mantida. Use /byok plan ou /byok copilot.',
            );
        }
        clearRuntimeSelectors();
        process.env['COPILOT_BYOK_ENABLED'] = 'true';
        process.env['COPILOT_BYOK_PROFILE'] = p.name;
        process.env['COPILOT_MODEL_GATEWAY_PROVIDER_ID'] = p.preset;
        process.env['COPILOT_BYOK_MODEL'] = model;
        return println('Seleção alinhada à sessão atual · ' + p.name + ' · ' + model + '. Confira /byok status.');
    }
    if (sub === 'plan') {
        println(
            'Pré-seleção local sem chamadas externas. Somente modelos gratuitos confirmados entram na fila. A chave não indica preço. /byok rank inclui os modelos alternativos.',
        );
        const queue = ranked.filter((row) => row.automatic).slice(0, 3);
        const rows = ranked.filter((row) => !rest[0] || row.profile.name === rest[0]);
        if (!rows.length) println('Nenhum perfil correspondente. Veja /byok list e /byok env.');
        for (const row of rows) {
            const { profile: p, status, free } = row;
            const index = queue.indexOf(row);
            const reason =
                index >= 0
                    ? 'tentativa ' + (index + 1)
                    : row.automatic
                      ? 'reserva'
                      : !free
                        ? 'fora da seleção gratuita'
                        : 'fora da fila';
            println([reason, p.name, p.preset ?? 'sem provedor', p.model ?? 'sem modelo', status].join(' · '));
            println(
                '  Custo · ' +
                    row.costReason +
                    (p.profileFreeTier === true && !free ? ' · indicação do perfil não comprova cota' : ''),
            );
            const alternatives = (p.configuredModels ?? []).filter((id) => id !== p.model);
            if (alternatives.length)
                println('Alternativas configuradas (confira o preço): ' + alternatives.slice(0, 10).join(', '));
            if (rest[0] && !rest[1] && p.preset && listCandidates) {
                const suggestions = listCandidates(canonicalGatewayProviderId(p.preset))
                    .filter(
                        (x) =>
                            x.providerModel !== p.model &&
                            routeIsFree(x) === true &&
                            /^[a-z0-9~@._:/+-]+$/iu.test(x.providerModel),
                    )
                    .slice(0, 6);
                if (suggestions.length) {
                    println('Catálogo local · preço zero e ferramentas declaradas · disponibilidade pendente');
                    for (const x of suggestions)
                        println(
                            '  /byok plan ' + p.name + ' ' + x.providerModel + (x.vision ? ' · visão declarada' : ''),
                        );
                }
            }
            if (row.trial && row.canTest) println('/byok test ' + p.name + ' · tentativa manual, saldo desconhecido');
            else if (row.automatic && p.model && row.covered)
                println('/byok test ' + p.name + ' ' + p.model + ' · somente sonda');
            else if (row.automatic && p.model)
                println(
                    '/byok test ' +
                        p.name +
                        (rest[1] ? ' ' + p.model : '') +
                        ' · /byok connect ' +
                        p.name +
                        ' ' +
                        p.model,
                );
            else if (!p.ready) println('Confira /byok env e /byok reload --keep-selection.');
        }
        println(
            rows.some((row) => row.automatic || (row.trial && row.canTest))
                ? rest[0]
                    ? 'Use o comando de teste acima para verificar somente esta rota.'
                    : 'Teste sem trocar com /byok find. Para testar e trocar use /byok connect.'
                : 'Sem candidato automático nesta seleção. Use /byok plan ou /byok copilot.',
        );
        return;
    }
    if (sub === 'list') {
        println('Copilot (padrão) · /byok copilot');
        for (const { profile: p, status, free, covered } of ranked)
            println(
                p.name +
                    ' · ' +
                    (p.model ?? 'sem modelo') +
                    ' · ' +
                    (free ? 'gratuito confirmado' : covered ? 'franquia de sonda' : 'verifique o custo') +
                    ' · ' +
                    status,
            );
        println(
            ranked.length
                ? '/byok find para testar · /byok connect <perfil> [modelo] para testar e usar'
                : 'Nenhum perfil configurado. Veja /byok env.',
        );
        return;
    }
    const [name, requestedModel] = rest;
    const candidates = name
        ? ranked.filter((row) => row.profile.name === name)
        : ranked.filter((row) => row.automatic && (sub !== 'connect' || !row.covered)).slice(0, 3);
    if (!candidates.length) {
        println(
            name
                ? 'Perfil não encontrado. Veja /byok list.'
                : 'Nenhum perfil gratuito elegível agora. Veja /byok plan ou volte com /byok copilot.',
        );
        println('Para voltar ao Copilot, use /byok copilot.');
        return;
    }
    const inventory = await listTerminalSdkSessionInventory().catch(() => null);
    if ((reserving || sub === 'connect') && !inventory?.currentSessionId) {
        println('Sem sessão ativa. Verifique /sdk doctor e reinicie a task terminal:llm-b.');
        return;
    }
    const attempted = new Set();
    /** @param {{name:string,model:string|null}} p */
    const targetKey = (p) => JSON.stringify([p.name, p.model]);
    const scopes = createProfileScopes();
    /** @type {string[]} */
    const denied = [];
    /** @type {string[]} */
    const exhausted = [];
    const impairedProviders = new Set();
    for (let attempt = 0; attempt < (name ? 1 : 3); attempt++) {
        const available =
            attempt === 0
                ? candidates
                : rank().filter(
                      (row) =>
                          row.automatic &&
                          (sub !== 'connect' || !row.covered) &&
                          !attempted.has(targetKey(row.profile)),
                  );
        const eligible = available.filter(
            (row) =>
                !denied.some((n) => scopes.sameCredential(n, row.profile.name)) &&
                !exhausted.some((n) => scopes.sameQuota(n, row.profile.name)),
        );
        const next =
            eligible.find((row) => !impairedProviders.has(canonicalGatewayProviderId(row.profile.preset))) ??
            eligible[0];
        if (!next) break;
        const p = next.profile;
        attempted.add(targetKey(p));
        const model = requestedModel || p.model;
        if (!model || model === 'auto' || !p.preset) {
            println('Faltam modelo ou provedor em ' + p.name + '. Veja /byok env.');
            continue;
        }
        const live = inventory?.persistedByokBinding;
        if (reserving && live?.['enabled'] === true && live['profile'] === p.name && live['model'] === model)
            return println('A rota já está ativa. Escolha outra em /byok plan.');
        if (reserving && (!next.automatic || !next.free || !p.baseUrl || next.covered))
            return println('Reserva exige uma rota gratuita apta. Consulte /byok plan ' + p.name + '.');
        const manualTrial = next.trial && sub === 'test' && name === p.name;
        if (!next.canTest || (!next.automatic && !manualTrial && (!name || freeSelectionOnly()))) {
            println(p.name + ' · ' + next.status + ' · sem chamada externa. Use /byok plan ou /byok copilot.');
            continue;
        }
        let wireApi;
        try {
            const env = { ...process.env };
            for (const key of selectors) delete env[key];
            delete env['COPILOT_BYOK_API_KEY'];
            delete env['COPILOT_BYOK_BEARER_TOKEN'];
            activateModelGatewayByokProfileEnv(p.name, env);
            env['COPILOT_MODEL_GATEWAY_PROVIDER_ID'] = p.preset;
            env['COPILOT_BYOK_MODEL'] = model;
            const candidate = materializeModelGatewayActiveByokProfileEnv(env).env;
            wireApi = candidate['COPILOT_BYOK_WIRE_API'] ?? null;
            if (
                p.preset === 'openrouter' &&
                p.baseUrl === 'https://openrouter.ai/api/v1' &&
                candidate['COPILOT_BYOK_API_KEY'] &&
                (model === 'openrouter/free' || model.endsWith(':free'))
            ) {
                if (!profileAllowance(p.name, model)) await checkProfileAccess(p.name);
                const quota = profileAllowance(p.name, model);
                if (quota?.blocked) {
                    if (quota.scope === 'quota') exhausted.push(p.name);
                    if (quota.scope === 'credential') denied.push(p.name);
                    println(p.name + ' · ' + quota.detail + ' · sem inferência');
                    continue;
                }
            }
            if (next.covered || manualTrial) {
                if (sub === 'connect') {
                    println(
                        'A franquia foi confirmada apenas para a sonda. Use /byok test ' +
                            p.name +
                            '. A conversa exige cobertura contínua.',
                    );
                    continue;
                }
                if (!reserveProfileAllowance(p.name, model, candidate)) {
                    println('A franquia mudou ou expirou. Confira /byok access ' + p.name + '.');
                    continue;
                }
            }
            println('Testando ' + p.name + ' · ' + model + ' · até 30 s · pode consumir cota');
            const tag = reserving ? bindingTag(candidate) : null;
            const probe = await test({
                env: candidate,
                profile: p.name,
                provider: p.preset,
                model,
                baseUrl: p.baseUrl,
                wireApi,
                timeoutMs: 30000,
            });
            if (!probe.ok || probe.model !== model || probe.providerAttempted === false) {
                const failure = probe.providerFailure;
                if (failure?.kind === 'auth' || failure?.statusCode === 401) denied.push(p.name);
                if (
                    ['credits', 'rate-limit'].includes(failure?.kind ?? '') ||
                    [402, 429].includes(failure?.statusCode ?? 0)
                )
                    exhausted.push(p.name);
                const reason =
                    probe.providerAttempted === false
                        ? 'o provedor não foi chamado. Confira /sdk doctor'
                        : probe.ok
                          ? 'o modelo confirmado difere do solicitado. Confira /byok models'
                          : failure?.operatorLabel || probeAdvice(failure?.statusCode, probe.status);
                println(p.name + ' · ' + reason);
                if (failure?.operatorAction) println(failure.operatorAction);
                if (probe.providerAttempted === false && probe.status === 'failed') {
                    println('O SDK falhou antes de chamar o provedor. Confira /sdk doctor e /errors 5.');
                    return;
                }
                if (
                    ['timeout', 'network', 'upstream', 'rate-limit', 'credits', 'auth'].includes(failure?.kind ?? '') ||
                    [401, 402, 403, 429].includes(failure?.statusCode ?? 0) ||
                    (failure?.statusCode ?? 0) >= 500
                ) {
                    impairedProviders.add(canonicalGatewayProviderId(p.preset));
                }
                continue;
            }
            if (reserving) {
                const current = await listTerminalSdkSessionInventory().catch(() => null);
                if (
                    !tag ||
                    !p.baseUrl ||
                    !current?.currentSessionId ||
                    current.currentSessionId !== inventory?.currentSessionId ||
                    !armReserve({
                        sessionId: current.currentSessionId,
                        profile: p.name,
                        model,
                        provider: p.preset,
                        baseUrl: p.baseUrl,
                        wireApi,
                        tag,
                    })
                )
                    return println('Reserva não confirmada. Confira a sessão e a configuração com /byok status.');
                process.env['COPILOT_BYOK_FAILURE_FALLBACK'] = 'copilot';
                return println(
                    'Reserva aprovada · ' +
                        p.name +
                        ' · ' +
                        model +
                        ' · 15 min, um uso. Sessão atual preservada. /byok fallback mostra o estado. Automação avançada tem prioridade.',
                );
            }
        } catch {
            println(p.name + ' · teste interrompido. Veja /errors 5.');
            continue;
        }
        println('Teste aprovado · ' + p.name + ' · ' + model);
        if (next.covered || manualTrial) {
            if (manualTrial) return println('Sessão preservada. A tentativa não comprova saldo para continuar.');
            println('Sessão preservada. A prova de franquia cobre somente a sonda.');
            return;
        }
        if (sub !== 'connect') {
            println('Sessão preservada. Para conectar, use /byok connect ' + p.name + ' ' + model);
            return;
        }
        const current = await listTerminalSdkSessionInventory().catch(() => null);
        if (!current?.currentSessionId || current.currentSessionId !== inventory?.currentSessionId) {
            println('A sessão mudou durante o teste. Repita /byok connect.');
            return;
        }
        try {
            const result = await requestTerminalLiveByokRouteSwitch(
                {
                    providerId: p.preset,
                    providerModel: model,
                    selectorSyntax: model,
                    providerProfile: p.name,
                    routeProfile: p.name,
                    baseUrl: p.baseUrl,
                    openAICompatibleBaseUrl: p.baseUrl,
                    wireApi,
                    selectedRouteKey: null,
                },
                { source: 'terminal.byok_connect', reason: 'teste de agente aprovado' },
            );
            clearRuntimeSelectors();
            process.env['COPILOT_BYOK_ENABLED'] = 'true';
            process.env['COPILOT_BYOK_PROFILE'] = p.name;
            process.env['COPILOT_MODEL_GATEWAY_PROVIDER_ID'] = p.preset;
            process.env['COPILOT_BYOK_MODEL'] = model;
            println(terminalThemeRow('Rota viva', result.detail, { role: 'success' }));
            println('Para voltar, use /byok copilot.');
        } catch {
            println('Teste aprovado, mas a troca não foi confirmada. Confira /byok status ou use /byok copilot.');
        }
        return;
    }
    println('Nenhum teste aprovado. A seleção foi mantida. Veja /byok plan e /byok health ou volte com /byok copilot.');
    return;
}

/** @typedef {{model:string|null,provider:string|null,profile:string|null,baseUrl:string|null,wireApi:string|null}} ProbeTarget */
/** @param {string} mode @param {ProbeTarget} selection @param {string} wireLabel */
export function probeScope(mode, selection, wireLabel) {
    return `sessão SDK descartável; não troca a conversa viva nem grava transcript live.${mode === 'chat' ? ' Sonda de chat não usa ferramentas.' : mode === 'agent' ? ' Sonda agente exige ferramentas representativas do terminal + ask_user com resposta sintética.' : mode === 'streaming' ? ' Sonda de streaming exige delta real; não degrada saúde de chat.' : mode === 'json' ? ' Sonda JSON exige payload parseável; não degrada saúde de chat.' : ' Sonda de visão anexa fixture PNG hermética e exige identificação visual; não degrada saúde de chat.'}${selection.profile ? ` perfil ${selection.profile}` : ''}${selection.provider ? ` provedor ${selection.provider}` : ''}${selection.model ? ` modelo ${selection.model}` : ''}${selection.baseUrl ? ` base URL ${selection.baseUrl}` : ''}${selection.wireApi ? ` protocolo ${wireLabel}` : ''}`;
}
/**
 * @param {ProbeTarget} selection
 * @param {{name:string,preset:string|null,model:string|null}[]} profiles
 * @param {{preset?:string|null,model?:string|null,profile?:string|null}} summary
 */
export function allowTerminalProbe(selection, profiles, summary) {
    if (!freeSelectionOnly()) return true;
    const selected = profiles.find(
        (p) => p.name === (selection.profile ?? (!selection.provider ? summary.profile : null)),
    );
    if (
        selection.baseUrl ||
        (selection.profile && !selected) ||
        (selected && selection.provider && selection.provider !== selected.preset)
    )
        return false;
    const raw = selected?.preset ?? selection.provider ?? summary.preset;
    const provider = canonicalGatewayProviderId(raw);
    const model =
        selection.model ??
        (selection.profile ? selected?.model : selection.provider ? null : (summary.model ?? selected?.model));
    if (!provider || !model) return false;
    const projection = new SqliteModelGatewayCatalogStore().readDefaultModelProjection?.(provider, model);
    return routeIsFree(projection ?? { providerId: provider, providerModel: model }) === true;
}
