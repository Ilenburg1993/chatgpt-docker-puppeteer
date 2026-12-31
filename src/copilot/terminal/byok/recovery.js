// @ts-check
import { profileTag } from '../../model-gateway/account-access/profile-access.js';
import { consumeReserve, reserveStatus, cancelReserve } from './reserve.js';
import { requestTerminalLiveByokRouteSwitch } from './live/index.js';
import { listTerminalSdkSessionInventory } from '../frontend/index.js';
import { terminalThemeRow } from '../state/theme/index.js';
export const BYOK_RUNTIME_SELECTOR_ENV_KEYS = Object.freeze([
    'COPILOT_MODEL_GATEWAY_PROVIDER_ID',
    'COPILOT_MODEL_GATEWAY_PROVIDER_PROFILE',
    'COPILOT_MODEL_GATEWAY_BINDING_SOURCE',
    'COPILOT_BYOK_PROFILE',
    'COPILOT_BYOK_PROVIDER_PRESET',
    'COPILOT_BYOK_PROVIDER_TYPE',
    'COPILOT_BYOK_BASE_URL',
    'COPILOT_BYOK_WIRE_API',
    'COPILOT_BYOK_AZURE_API_VERSION',
    'COPILOT_BYOK_HEADERS_JSON',
    'COPILOT_BYOK_MODEL',
    'COPILOT_BYOK_MODELS',
    'COPILOT_BYOK_MODELS_JSON',
    'COPILOT_BYOK_MODELS_ENDPOINT',
    'COPILOT_BYOK_CONTEXT_WINDOW_TOKENS',
    'COPILOT_BYOK_MAX_REQUEST_TOKENS',
    'COPILOT_BYOK_TOKENS_PER_MINUTE',
    'COPILOT_BYOK_REQUESTS_PER_MINUTE',
    'COPILOT_BYOK_DAILY_REQUESTS',
    'COPILOT_BYOK_SUPPORTS_REASONING',
    'COPILOT_BYOK_SUPPORTS_VISION',
]);
/**
 * Remove apenas seletores efêmeros de runtime. Segredos e perfis permanecem no ambiente e/ou .env.local.
 *
 * @param {Iterable<string>} [except]
 * @returns {void}
 */
export function clearRuntimeSelectors(except = []) {
    const keep = new Set(except);
    for (const key of BYOK_RUNTIME_SELECTOR_ENV_KEYS) {
        if (!keep.has(key)) delete process.env[key];
    }
}
const modeKey = 'COPILOT_BYOK_FAILURE_FALLBACK';
/** @param {string[]} args @param {(line:string)=>void} println */
export function fallbackCommand(args, println) {
    const mode = args[0] ?? 'status';
    if (args.length > 1 || !['off', 'copilot', 'status'].includes(mode))
        return println('Uso: /byok fallback [status|off|copilot]');
    if (mode !== 'status') {
        process.env[modeKey] = mode;
        cancelReserve();
    }
    const fallback = reserveStatus();
    if (fallback)
        println(
            'Reserva · ' +
                fallback.profile +
                ' · ' +
                fallback.model +
                ' · ' +
                fallback.seconds +
                ' s · depois Copilot Auto',
        );
    println(
        'Retorno após falha BYOK · ' +
            (process.env[modeKey] === 'copilot'
                ? fallback
                    ? 'reserva BYOK, depois Copilot Auto'
                    : 'Copilot Auto'
                : 'desligado') +
            ' · neste terminal · sem reenvio · automação avançada tem prioridade',
    );
}
/** @param {{kind:string,statusCode:number|null}} failure */
export function shouldRecover(failure) {
    if (process.env[modeKey] !== 'copilot') return false;
    return (
        ['auth', 'credits', 'rate-limit', 'model-or-route', 'capability-unsupported'].includes(failure.kind) ||
        (failure.kind === 'upstream' && [500, 502, 503, 504].includes(failure.statusCode ?? 0))
    );
}
/** @param {(line:string)=>void} println @param {{sessionId:string,profile:string,model:string,baseUrl:string,kind:string}} [expected] */
export async function returnToCopilot(println, expected) {
    const previous = expected ? reserveStatus() : null;
    const previousTag = previous ? profileTag(previous.profile) : null;
    const alternative =
        expected && previous && process.env[modeKey] === 'copilot'
            ? await consumeReserve(expected).catch(() => null)
            : null;
    if (previous && !alternative)
        println('Reserva indisponível ou incompatível com a falha. Verificando retorno ao Copilot.');
    const inventory = await listTerminalSdkSessionInventory().catch(() => null);
    if (!inventory) return println('Inventário indisponível. Seleção preservada. Use /sdk doctor.');
    const live = inventory.persistedByokBinding;
    if (
        expected &&
        (process.env[modeKey] !== 'copilot' ||
            inventory.currentSessionId !== expected.sessionId ||
            inventory.persistedSessionId !== expected.sessionId ||
            live?.['enabled'] !== true ||
            live['profile'] !== expected.profile ||
            live['model'] !== expected.model ||
            live['baseUrl'] !== expected.baseUrl)
    )
        return println(
            'Retorno automático suspenso. Vínculo alterado ou não confirmado. Confira /byok status e /byok sync.',
        );
    if (alternative && (profileTag(alternative.providerProfile) !== previousTag || reserveStatus()))
        return println('A reserva mudou durante a recuperação. Seleção preservada. Use /byok status.');
    if (inventory.currentSessionId) {
        try {
            const request = await requestTerminalLiveByokRouteSwitch(
                alternative ?? {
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
                    source: expected ? 'terminal.byok_fallback' : 'terminal.byok_use_sdk',
                    reason: expected ? 'falha BYOK · ' + expected.kind : 'solicitação manual /byok use sdk',
                },
            );
            println(terminalThemeRow('Rota viva', request.detail, { role: 'success' }));
            if (alternative) {
                clearRuntimeSelectors();
                process.env['COPILOT_BYOK_ENABLED'] = 'true';
                process.env['COPILOT_BYOK_PROFILE'] = alternative.providerProfile;
                process.env['COPILOT_MODEL_GATEWAY_PROVIDER_ID'] = alternative.providerId;
                process.env['COPILOT_BYOK_MODEL'] = alternative.providerModel;
                return println(
                    'Reserva ativada · ' +
                        alternative.providerProfile +
                        ' · ' +
                        alternative.providerModel +
                        ' · próximo envio manual. O turno não foi repetido. Confira /byok status.',
                );
            }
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
    cancelReserve();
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
    if (expected)
        println(
            'Próxima mensagem no Copilot. O turno não foi repetido. Confira as ações já executadas antes de continuar.',
        );
    return;
}
