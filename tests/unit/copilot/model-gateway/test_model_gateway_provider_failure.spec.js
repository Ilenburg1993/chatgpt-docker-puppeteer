import { describe, expect, it } from 'vitest';

import { classifyByokProviderFailure } from '../../../../src/copilot/model-gateway/health/provider-failure.js';
import { resolveModelGatewayRuntimeRetryDecision } from '../../../../src/copilot/model-gateway/routing/runtime-selector.js';

describe('model-gateway BYOK provider failure taxonomy', () => {
    it('classifica 422 encapsulado sem confundir schema, modelo e payload genérico', () => {
        for (const [text, kind] of [
            ['invalid model', 'model-or-route'],
            ['unsupported parameter', 'capability-unsupported'],
            ['unprocessable entity', 'invalid-request'],
        ]) {
            expect(classifyByokProviderFailure('Last error: 422 ' + text)).toMatchObject({ statusCode: 422, kind });
        }
    });
    it('classifica 402 sem body como bloqueio externo de credito/cota', () => {
        const failure = classifyByokProviderFailure(new Error('402 402 status code (no body)'));

        expect(failure).toEqual(
            expect.objectContaining({
                kind: 'credits',
                statusCode: 402,
                errorContext: 'provider.credits',
                external: true,
            }),
        );
        expect(failure.operatorLabel).toContain('credito');
        expect(failure.operatorAction).toContain('/byok probe agent');
    });

    it('recupera a falha do último retry do SDK e o bloqueio da API Google', () => {
        expect(
            classifyByokProviderFailure(
                'Failed to get response; retried 5 times (total retry wait time: 15.59 seconds) Last error: 503 Provider returned error',
            ),
        ).toMatchObject({ kind: 'upstream', statusCode: 503 });
        expect(classifyByokProviderFailure('API_KEY_SERVICE_BLOCKED').kind).toBe('auth');
    });
    it('preserva classes diferentes para auth, modelo/rota e rede', () => {
        expect(classifyByokProviderFailure(Object.assign(new Error('Forbidden'), { status: 403 })).kind).toBe('auth');
        expect(classifyByokProviderFailure('HTTP status code 404').kind).toBe('model-or-route');
        expect(
            classifyByokProviderFailure(
                new Error('400 This model supports text input only. This conversation contains an image.'),
            ).kind,
        ).toBe('capability-unsupported');
        expect(
            classifyByokProviderFailure(
                Object.assign(new Error('400 400 400 Invalid model: mistral-nemo-2407'), { status: 400 }),
            ).kind,
        ).toBe('model-or-route');
        expect(
            classifyByokProviderFailure(
                Object.assign(
                    new Error(
                        "400 'messages.2' : for 'role:assistant' the following must be satisfied[('messages.2' : property 'parsed' is unsupported)]",
                    ),
                    { status: 400 },
                ),
            ).kind,
        ).toBe('capability-unsupported');
        expect(classifyByokProviderFailure(Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' })).kind).toBe(
            'network',
        );
    });

    it('classifica rate-limit, timeout, upstream e desconhecido sem colapsar em fallback unico', () => {
        expect(classifyByokProviderFailure(Object.assign(new Error('too many requests'), { status: 429 })).kind).toBe(
            'rate-limit',
        );
        expect(classifyByokProviderFailure(new Error('provider timed out without progress')).kind).toBe('timeout');
        expect(classifyByokProviderFailure(Object.assign(new Error('bad gateway'), { statusCode: 502 })).kind).toBe(
            'upstream',
        );
        expect(
            classifyByokProviderFailure(Object.assign(new Error('400 400 400 Bad Request'), { status: 400 })),
        ).toEqual(
            expect.objectContaining({
                kind: 'invalid-request',
                statusCode: 400,
                errorContext: 'provider.invalid_request',
            }),
        );
        expect(classifyByokProviderFailure(new Error('unexpected provider envelope')).kind).toBe('unknown');
    });

    it('trata HTTP 400 residual como request permanente da rota, sem repetir a mesma chamada', () => {
        const failure = classifyByokProviderFailure(
            Object.assign(new Error('400 400 400 Bad Request'), { status: 400 }),
        );
        const decision = resolveModelGatewayRuntimeRetryDecision(
            /** @type {any} */ ({
                ok: false,
                status: 'failed',
                failureScope: 'provider',
                providerFailure: failure,
                probe: null,
            }),
        );

        expect(decision).toMatchObject({
            retryRoute: false,
            fallbackRoute: true,
            permanent: true,
            waitMs: 0,
            reason: 'permanent_provider_failure:invalid-request',
            failureKind: 'invalid-request',
        });
    });

    it('preserva retry-after e headers de limite para health e exclusão temporária', () => {
        const failure = classifyByokProviderFailure(
            Object.assign(new Error('too many requests'), {
                status: 429,
                headers: {
                    'retry-after': '42',
                    'x-ratelimit-remaining-requests': '0',
                    'x-ratelimit-reset-tokens': '7.5s',
                },
            }),
        );

        expect(failure.kind).toBe('rate-limit');
        expect(failure.retryAfterSeconds).toBe(42);
        expect(failure.resetAt).toEqual(expect.any(String));
        expect(failure.limitHeaders).toEqual(
            expect.objectContaining({
                'retry-after': 42,
                'x-ratelimit-remaining-requests': 0,
                'x-ratelimit-reset-tokens': '7.5s',
            }),
        );
    });
});
