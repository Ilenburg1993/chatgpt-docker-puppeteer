// @ts-check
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
