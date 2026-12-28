// @ts-check
import {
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
        'Copilot é o padrão. Estes comandos funcionam sem resposta do modelo.',
        '/byok copilot   Voltar ao Copilot na mesma sessão. Use /model auto ou /model <id> no Copilot.',
        '/byok list   Ver perfis, modelos, custo indicado e saúde.',
        '/byok find   Testar até 3 perfis indicados como gratuitos, sem trocar.',
        '/byok connect   Testar e conectar o primeiro aprovado. Atalho equivalente: /byok auto select.',
        '/byok test ' + choice + '   Testar só este perfil, sem trocar.',
        '/byok connect ' + choice + '   Testar e usar o perfil escolhido.',
        '/byok models   Consultar modelos. Para escolher outro, use /byok connect <perfil> <modelo>.',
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
 * @param {ReturnType<typeof import('../../model-gateway/profiles/index.js').rankTerminalProfiles>} ranked
 * @param {{
 * println:(line:string)=>void,selectors:readonly string[],clearRuntimeSelectors:()=>void,
 * probe:(selection:{env:Record<string,string|undefined>,profile:string,provider:string,model:string,baseUrl:string|null,wireApi:string|null,timeoutMs:number})=>Promise<{ok:boolean,model:string|null,status:string,providerFailure?:{statusCode?:number|null,operatorAction?:string|null,operatorLabel?:string|null}|null}>
 * }} context
 */
export async function guideSelection(sub, rest, ranked, { println, selectors, clearRuntimeSelectors, probe: test }) {
    if (rest.length > 2 || (sub === 'test' && !rest[0]) || (sub === 'list' && rest.length)) {
        println('Uso: /byok list · /byok find · /byok test <perfil> [modelo] · /byok connect [perfil] [modelo]');
        return;
    }

    if (sub === 'list') {
        println('Copilot (padrão) · /byok copilot');
        for (const { profile: p, status, free } of ranked)
            println(
                p.name +
                    ' · ' +
                    (p.model ?? 'sem modelo') +
                    ' · ' +
                    (free ? 'gratuito indicado' : 'verifique o custo') +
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
        : ranked.filter((row) => row.automatic).slice(0, 3);
    if (!candidates.length) {
        println(
            name
                ? 'Perfil não encontrado. Veja /byok list.'
                : 'Nenhum perfil gratuito elegível agora. Veja /byok list ou teste um perfil explicitamente.',
        );
        println('Para voltar ao Copilot, use /byok copilot.');
        return;
    }
    const inventory = await listTerminalSdkSessionInventory().catch(() => null);
    if (sub === 'connect' && !inventory?.currentSessionId) {
        println('Sem sessão ativa. Verifique /sdk doctor e reinicie a task terminal:llm-b.');
        return;
    }
    for (const { profile: p } of candidates) {
        const model = requestedModel || p.model;
        if (!model || model === 'auto' || !p.preset) {
            println('Faltam modelo ou provedor em ' + p.name + '. Veja /byok env.');
            continue;
        }
        let wireApi;
        try {
            const env = { ...process.env };
            for (const key of selectors) delete env[key];
            activateModelGatewayByokProfileEnv(p.name, env);
            env['COPILOT_MODEL_GATEWAY_PROVIDER_ID'] = p.preset;
            env['COPILOT_BYOK_MODEL'] = model;
            const candidate = materializeModelGatewayActiveByokProfileEnv(env).env;
            wireApi = candidate['COPILOT_BYOK_WIRE_API'] ?? null;
            println('Testando ' + p.name + ' · ' + model + ' · até 30 s · pode consumir cota');
            const probe = await test({
                env,
                profile: p.name,
                provider: p.preset,
                model,
                baseUrl: p.baseUrl,
                wireApi,
                timeoutMs: 30000,
            });
            if (!probe.ok || probe.model !== model) {
                const failure = probe.providerFailure;
                const reason = probe.ok
                    ? 'o modelo confirmado difere do solicitado. Confira /byok models'
                    : failure?.operatorLabel || probeAdvice(failure?.statusCode, probe.status);
                println(p.name + ' · ' + reason);
                if (failure?.operatorAction) println(failure.operatorAction);
                continue;
            }
        } catch {
            println(p.name + ' · teste interrompido. Veja /errors 5.');
            continue;
        }
        println('Teste aprovado · ' + p.name + ' · ' + model);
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
    println('Nenhum teste aprovado. A seleção foi mantida. Use /byok copilot ou /byok help.');
    return;
}

/** @param {(line:string)=>void} println @param {()=>void} clearRuntimeSelectors */
export async function returnToCopilot(println, clearRuntimeSelectors) {
    const inventory = await listTerminalSdkSessionInventory().catch(() => null);
    if (inventory?.currentSessionId) {
        try {
            const request = await requestTerminalLiveByokRouteSwitch(
                {
                    providerId: 'github-copilot-sdk',
                    providerModel: 'auto',
                    selectorSyntax: 'auto',
                    baseUrl: null,
                    openAICompatibleBaseUrl: null,
                    wireApi: null,
                    providerProfile: null,
                    routeProfile: null,
                    selectedRouteKey: 'github-copilot-sdk:auto',
                },
                {
                    source: 'terminal.byok_use_sdk',
                    reason: 'solicitação manual /byok use sdk',
                },
            );
            println(terminalThemeRow('Rota viva', request.detail, { role: 'success' }));
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            println(
                terminalThemeRow('Rota viva', `reattach falhou · ${message}; nenhuma sessão nova foi criada`, {
                    role: 'warn',
                }),
            );
            println('Confira /byok status e /sdk doctor. Se necessário, reabra a task terminal:llm-b.');
            return;
        }
    }
    process.env['COPILOT_BYOK_ENABLED'] = 'false';
    clearRuntimeSelectors();
    println(
        terminalThemeRow(
            'SDK Copilot',
            inventory?.currentSessionId
                ? 'selecionado · modelo automático'
                : 'seleção preparada. Sem sessão ativa, reabra a task terminal:llm-b.',
            { role: inventory?.currentSessionId ? 'success' : 'warn' },
        ),
    );
    println('');
    return;
}
