// @ts-check

import {
    probeCorsPreflightWithRetry,
    DISALLOWED_CORS_PREFLIGHT_ORIGIN,
    REQUIRED_CORS_PREFLIGHT_ORIGINS,
    isTransientOAuthSmokeHttpStatus,
    retryOAuthSmokeOperation,
} from '#copilot/testing/mcp/diagnostics/oauth-smoke';
import assert from 'node:assert/strict';
import { describe, it, vi } from 'vitest';

describe('MCP OAuth smoke retry policy', () => {
    it('requires all supported origins and rejects reflection of an unauthorized origin', async () => {
        const check = () =>
            probeCorsPreflightWithRetry('https://issuer.example', 'GET', {
                timeoutMs: 2000,
                retryAttempts: 1,
                retryBaseDelayMs: 0,
                retryMaxDelayMs: 0,
            });
        let reflect = false;
        vi.stubGlobal('fetch', async (_url, options) => {
            const origin = options.headers.origin;
            if (origin === DISALLOWED_CORS_PREFLIGHT_ORIGIN && !reflect) return new Response(null, { status: 403 });
            return new Response(null, {
                status: 204,
                headers: {
                    'access-control-allow-origin': origin,
                    'access-control-allow-methods': 'GET, OPTIONS',
                    'access-control-allow-headers': 'authorization, content-type',
                },
            });
        });
        try {
            const result = await check();
            assert.equal(result.ok, true);
            assert.deepEqual(Object.keys(result.byOrigin), [
                ...REQUIRED_CORS_PREFLIGHT_ORIGINS,
                DISALLOWED_CORS_PREFLIGHT_ORIGIN,
            ]);
            reflect = true;
            assert.equal((await check()).ok, false);
        } finally {
            vi.unstubAllGlobals();
        }
    });
    it('retries a 429 transient failure and preserves the successful attempt count', async () => {
        let calls = 0;
        const result = await retryOAuthSmokeOperation(
            async () => {
                calls += 1;
                return calls === 1
                    ? { ok: false, status: 429, transient: isTransientOAuthSmokeHttpStatus(429) }
                    : { ok: true, status: 200, transient: false };
            },
            { retryAttempts: 3, retryBaseDelayMs: 0, retryMaxDelayMs: 0 },
            (probe) => probe.ok === false && probe.transient === true,
        );
        assert.equal(calls, 2);
        assert.equal(result.ok, true);
        assert.equal(result.status, 200);
        assert.equal(result.attempts, 2);
    });

    it('does not retry a non-transient 4xx failure', async () => {
        let calls = 0;
        const result = await retryOAuthSmokeOperation(
            async () => {
                calls += 1;
                return { ok: false, status: 400, transient: isTransientOAuthSmokeHttpStatus(400) };
            },
            { retryAttempts: 3, retryBaseDelayMs: 0, retryMaxDelayMs: 0 },
            (probe) => probe.ok === false && probe.transient === true,
        );
        assert.equal(calls, 1);
        assert.equal(result.status, 400);
        assert.equal(result.attempts, 1);
    });
});
