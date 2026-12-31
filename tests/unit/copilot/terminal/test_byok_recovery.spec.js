// @ts-check
import { profileTag } from '../../../../src/copilot/model-gateway/account-access/profile-access.js';
import {
    armReserve,
    reserveStatus,
    cancelReserve,
    consumeReserve,
} from '../../../../src/copilot/terminal/byok/reserve.js';
vi.mock('#copilot/model-gateway', () => ({
    SqliteModelGatewayCatalogStore: class {
        readDefaultModelProjection() {
            return null;
        }
    },
}));
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    shouldRecover,
    returnToCopilot,
    fallbackCommand,
    BYOK_RUNTIME_SELECTOR_ENV_KEYS,
} from '../../../../src/copilot/terminal/byok/recovery.js';
import { buildModelGatewayRuntimeAutomationDecision as decide } from '../../../../src/copilot/model-gateway/automation/decision.js';
const { inventory, change } = vi.hoisted(() => ({ inventory: vi.fn(), change: vi.fn() }));
vi.mock('../../../../src/copilot/terminal/frontend/index.js', () => ({ listTerminalSdkSessionInventory: inventory }));
vi.mock('../../../../src/copilot/terminal/byok/live/index.js', () => ({ requestTerminalLiveByokRouteSwitch: change }));
const expected = { sessionId: 's', profile: 'a', model: 'm', baseUrl: 'https://example.invalid', kind: 'credits' };
const active = { currentSessionId: 's', persistedSessionId: 's', persistedByokBinding: { ...expected, enabled: true } };
afterEach(() => {
    cancelReserve();
    vi.unstubAllEnvs();
    vi.resetAllMocks();
});
describe('recuperação de rota', () => {
    it('respeita desligamento e não confunde problemas de transporte com recusa de cota', () => {
        vi.stubEnv('COPILOT_BYOK_FAILURE_FALLBACK', 'copilot');
        expect(shouldRecover({ kind: 'credits', statusCode: 402 })).toBe(true);
        expect(shouldRecover({ kind: 'upstream', statusCode: 503 })).toBe(true);
        for (const kind of ['unknown', 'network', 'invalid-request', 'timeout'])
            expect(shouldRecover({ kind, statusCode: null })).toBe(false);
        fallbackCommand(['off'], vi.fn());
        expect(shouldRecover({ kind: 'credits', statusCode: 402 })).toBe(false);
    });
    it('preserva a escolha mais recente e só limpa a seleção após confirmação', async () => {
        vi.stubEnv('COPILOT_BYOK_FAILURE_FALLBACK', 'copilot');
        for (const key of BYOK_RUNTIME_SELECTOR_ENV_KEYS) vi.stubEnv(key, process.env[key]);
        vi.stubEnv('COPILOT_BYOK_PROFILE', 'a');
        vi.stubEnv('COPILOT_BYOK_ENABLED', 'true');
        inventory
            .mockResolvedValueOnce({
                ...active,
                persistedByokBinding: { ...active.persistedByokBinding, profile: 'b' },
            })
            .mockResolvedValueOnce({ ...active, currentSessionId: 'other' })
            .mockResolvedValue(active);
        const print = vi.fn();
        await returnToCopilot(print, expected);
        await returnToCopilot(print, expected);
        expect(change).not.toHaveBeenCalled();
        change.mockRejectedValueOnce(new Error('not committed')).mockResolvedValueOnce({ detail: 'ok' });
        await returnToCopilot(print, expected);
        expect(process.env['COPILOT_BYOK_PROFILE']).toBe('a');
        await returnToCopilot(print, expected);
        expect(process.env['COPILOT_BYOK_PROFILE']).toBeUndefined();
        expect(process.env['COPILOT_BYOK_ENABLED']).toBe('false');
        expect(change).toHaveBeenLastCalledWith(
            expect.objectContaining({ providerId: 'github-copilot-sdk', providerModel: 'auto' }),
            expect.objectContaining({ source: 'terminal.byok_fallback' }),
        );
        expect(print).toHaveBeenCalledWith(expect.stringContaining('não foi repetido'));
    });
    it('reconhece aliases e preserva a conta da alternativa após uma falha', () => {
        const selected = { providerId: 'kilo-code', providerModel: 'm', providerProfile: 'a' };
        const route = {
            profileId: 'repo_agent',
            status: 'selected',
            selected,
            selectedRouteKey: 'failed',
            candidateAlternatives: [
                { selected: { ...selected, providerModel: 'm2' } },
                { selected: { ...selected, providerProfile: 'b' }, selectedRouteKey: 'other-key' },
                {
                    selected: { providerId: 'openrouter', providerModel: 'openrouter/free', providerProfile: 'c' },
                    selectedRouteKey: 'independent',
                },
            ],
        };
        const turnFailure = {
            profile: 'repo_agent',
            provider: 'kilo',
            model: 'm',
            accountProfile: 'a',
            failureKind: 'auth',
        };
        const input = { runtimeSelectorPlan: { routes: [route] }, turnFailure };
        expect(decide(input).selectedRouteKey).toBe('other-key');
        expect(decide(input).targetRoute?.['providerProfile']).toBe('b');
        expect(
            decide({ ...input, turnFailure: { ...turnFailure, failureKind: 'credits', accountWide: true } })
                .selectedRouteKey,
        ).toBe('independent');
    });
});

function prepare(group = 'separate', now = Date.now()) {
    const model = 'openrouter/free';
    const baseUrl = 'https://openrouter.ai/api/v1';
    const p = { preset: 'openrouter', model, baseUrl };
    vi.stubEnv(
        'COPILOT_BYOK_PROFILES_JSON',
        JSON.stringify({
            a: { ...p, metadata: { quotaGroup: 'org' }, apiKey: 'a' },
            b: { ...p, metadata: { quotaGroup: group }, apiKeyEnv: 'OPENROUTER_API_KEY' },
        }),
    );
    vi.stubEnv('OPENROUTER_API_KEY', 'b');
    const tag = profileTag('b');
    if (!tag) throw new Error('missing test binding');
    expect(
        armReserve({ sessionId: 's', profile: 'b', model, provider: 'openrouter', baseUrl, wireApi: null, tag }, now),
    ).toBe(true);
}
it('a reserva tem validade, respeita a sessão e é consumida uma única vez', async () => {
    prepare('separate', 1000);
    expect(reserveStatus(901000)).toBeNull();
    prepare();
    expect(await consumeReserve({ ...expected, sessionId: 'other' })).toBeNull();
    expect(await consumeReserve(expected)).toMatchObject({ providerProfile: 'b', providerModel: 'openrouter/free' });
    expect(await consumeReserve(expected)).toBeNull();
});
it('recusa cota compartilhada e invalida a reserva quando muda a chave', async () => {
    prepare('org');
    expect(await consumeReserve(expected)).toBeNull();
    prepare();
    vi.stubEnv('OPENROUTER_API_KEY', 'changed');
    expect(reserveStatus()).toBeNull();
    prepare();
    fallbackCommand(['copilot'], vi.fn());
    expect(reserveStatus()).toBeNull();
});
it('ativa somente a reserva escolhida e preserva a decisão após falha de confirmação', async () => {
    for (const key of BYOK_RUNTIME_SELECTOR_ENV_KEYS) vi.stubEnv(key, process.env[key]);
    vi.stubEnv('COPILOT_BYOK_PROFILE', 'a');
    vi.stubEnv('COPILOT_BYOK_ENABLED', 'true');
    vi.stubEnv('COPILOT_BYOK_FAILURE_FALLBACK', 'copilot');
    inventory.mockResolvedValue(active);
    prepare();
    change.mockRejectedValueOnce(new Error('not committed'));
    await returnToCopilot(vi.fn(), expected);
    expect(change).toHaveBeenCalledTimes(1);
    expect(process.env['COPILOT_BYOK_PROFILE']).toBe('a');
    prepare();
    change.mockResolvedValueOnce({ detail: 'ok' });
    await returnToCopilot(vi.fn(), expected);
    expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ providerProfile: 'b' }), expect.anything());
    expect(process.env['COPILOT_BYOK_PROFILE']).toBe('b');
});

it('não troca para credencial substituída enquanto o inventário está em trânsito', async () => {
    vi.stubEnv('COPILOT_BYOK_FAILURE_FALLBACK', 'copilot');
    prepare();
    inventory.mockImplementationOnce(async () => {
        vi.stubEnv('OPENROUTER_API_KEY', 'different');
        return active;
    });
    await returnToCopilot(vi.fn(), expected);
    expect(change).not.toHaveBeenCalled();
});
