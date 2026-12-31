// @ts-check
import { expect, it } from 'vitest';
import { createCatalogLimits } from '../../../../src/copilot/model-gateway/account-access/catalog-limits.js';
import {
    createProfileScopes,
    captureProfileReload,
} from '../../../../src/copilot/model-gateway/account-access/profile-access.js';
import { readModelGatewayByokProfileSummaries } from '../../../../src/copilot/model-gateway/profiles/env-profile-store.js';
import { createDefaultModelGatewayCatalogImporters } from '../../../../src/copilot/model-gateway/catalog/default-importers.js';
import { runCatalogImporters } from '../../../../src/copilot/model-gateway/catalog/importer-runner.js';
import { createAccountSelector } from '../../../../src/copilot/model-gateway/probes/admission.js';
import { planModelGatewayProbeBackoff } from '../../../../src/copilot/model-gateway/probes/backoff-planner.js';
import { scoreGatewayModelCandidate } from '../../../../src/copilot/model-gateway/routing/policy-engine.js';

const base = { preset: 'gemini', model: 'm' };
const env = {
    GOOGLE_AI_STUDIO_API_KEY: 'sentinel-secret-1',
    COPILOT_BYOK_ACCOUNT_ALT__GEMINI_API_KEY: 'sentinel-secret-2',
    COPILOT_BYOK_ACCOUNT_PEER__GEMINI_API_KEY: 'sentinel-secret-3',
    COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
        a: { ...base, apiKeyEnv: 'GOOGLE_AI_STUDIO_API_KEY', metadata: { quotaGroup: 'main' } },
        b: { ...base, apiKeyEnv: 'COPILOT_BYOK_ACCOUNT_ALT__GEMINI_API_KEY', metadata: { quotaGroup: 'other' } },
        peer: { ...base, apiKeyEnv: 'COPILOT_BYOK_ACCOUNT_PEER__GEMINI_API_KEY', metadata: { quotaGroup: 'main' } },
    }),
};
const rec = { providerId: 'gemini', providerModel: 'm', routeProfile: 'default', probeKinds: ['agent'] };
const project = 'RequestsPerMinutePerProject';
async function failure(status = 429, ids = [project]) {
    const importers = createDefaultModelGatewayCatalogImporters({
        env,
        includePublic: false,
        fetchImpl: async () =>
            Response.json(
                {
                    error: {
                        message: 'sentinel-secret-1',
                        details: [
                            {
                                '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
                                violations: ids.map((quotaId) => ({ quotaId })),
                            },
                            { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '4.2s' },
                        ],
                    },
                },
                { status },
            ),
    });
    const snapshot = await runCatalogImporters({ importers });
    expect(JSON.stringify(snapshot)).not.toContain('sentinel-secret');
    const row = snapshot.accountOverlays[0];
    if (!row) throw new Error('missing failure evidence');
    return row;
}
it('selects an independent project before scheduling, preserving pins and shared quotas', async () => {
    const row = await failure();
    expect(row.secretRef).toBe('GOOGLE_AI_STUDIO_API_KEY');
    const now = Date.parse(row.observedAt);
    const scopes = createProfileScopes(env);
    const catalog = createCatalogLimits([row], now, scopes);
    const select = createAccountSelector(
        readModelGatewayByokProfileSummaries(env),
        [],
        now,
        () => null,
        'a',
        scopes,
        catalog,
    );
    expect(select('gemini', 'm')).toMatchObject({ profile: 'b', reason: null });
    expect(select('gemini', 'm', 'a').reason).toBe('account_rate_limited');
    const opts = { recommendations: [rec], accountOverlays: [row], scopes, now };
    expect(planModelGatewayProbeBackoff({ ...opts, accountFor: () => 'peer' }).deferred[0]?.retryAfterSeconds).toBe(5);
    expect(planModelGatewayProbeBackoff({ ...opts, accountFor: () => 'b' }).ready).toHaveLength(1);
    expect(planModelGatewayProbeBackoff({ ...opts, accountFor: () => 'a', now: now + 5000 }).ready).toHaveLength(1);
    expect(planModelGatewayProbeBackoff(opts).deferred).toHaveLength(1);
});
it('keeps generic, mixed, unknown and rotated quotas conservative', async () => {
    const scopes = createProfileScopes(env);
    for (const ids of [[], [project, 'GlobalRequests']]) {
        const row = await failure(429, ids);
        expect(createCatalogLimits([row], Date.parse(row.observedAt), scopes)('gemini', 'b').reason).toBe(
            'account_rate_limited',
        );
    }
    const row = await failure();
    const now = Date.parse(row.observedAt);
    const local = { ...env };
    const finish = captureProfileReload(local);
    local.GOOGLE_AI_STUDIO_API_KEY = 'replacement';
    finish(now + 1);
    expect(createCatalogLimits([row], now + 2, createProfileScopes(local))('gemini', 'b').reason).toBe(
        'account_rate_limited',
    );
    expect(createCatalogLimits([{ ...row, providerMetadata: {} }], now, scopes)('gemini', 'b').reason).toBe(
        'account_rate_limited',
    );
});
it('does not propagate an authentication denial to a different key in the same quota group', async () => {
    const row = await failure(401, []);
    const now = Date.parse(row.observedAt);
    const catalog = createCatalogLimits([row], now, createProfileScopes(env));
    expect(catalog('gemini', 'peer').reason).toBeNull();
    expect(catalog('gemini', 'a').reason).toBe('account_key_disabled');
    const model = { ...rec, id: 'gemini:m', enabled: true };
    const decision = {
        ...rec,
        include: false,
        hardExclusions: ['account_key_disabled'],
        overlayRefs: [row.accountOverlayId],
    };
    const score = (reasons = decision.hardExclusions) =>
        scoreGatewayModelCandidate(
            model,
            { id: 'default' },
            {
                accountLimitsFor: () => catalog('gemini', 'b'),
                eligibilityDecisions: [{ ...decision, hardExclusions: reasons }],
                accountOverlays: [row],
                evaluateEligibility: true,
            },
        );
    expect(score().rejectedReasons).not.toContain('eligibility:account_key_disabled');
    expect(score(['account_key_disabled', 'health_fatal']).rejectedReasons).toContain('eligibility:health_fatal');
});
it('drops expired catalog limits, respects longer server deadlines and ignores unattempted probes', () => {
    const row = {
        providerId: 'gemini',
        observedAt: new Date(1000).toISOString(),
        expiresAt: new Date(3000).toISOString(),
        rateLimits: { limited: true },
    };
    const opts = { recommendations: [rec], accountOverlays: [row], now: 3000 };
    expect(planModelGatewayProbeBackoff({ ...opts, now: 2999 }).deferred).toHaveLength(1);
    expect(
        planModelGatewayProbeBackoff({
            ...opts,
            healthRecords: [
                {
                    ...rec,
                    agentProbeStatus: 'failed',
                    lastAgentProbeFailureAt: 2000,
                    probes: { agent: { ok: false, providerAttempted: false, lastAt: 2000 } },
                },
            ],
        }).ready,
    ).toHaveLength(1);
    expect(
        planModelGatewayProbeBackoff({ ...opts, accountOverlays: [{ ...row, rateLimits: { retryAfterSeconds: 5 } }] })
            .deferred,
    ).toHaveLength(1);
});
it('attributes the fallback failure to the selected alias instead of the first possible variable', async () => {
    const importers = createDefaultModelGatewayCatalogImporters({
        env: { OPEN_ROUTER_KEY: 'sentinel' },
        includePublic: false,
        fetchImpl: async () => Response.json({}, { status: 429 }),
    });
    const snapshot = await runCatalogImporters({ importers });
    expect(snapshot.accountOverlays[0]?.secretRef).toBe('OPEN_ROUTER_KEY');
    expect(JSON.stringify(snapshot)).not.toContain('sentinel');
});
it('rejects repeated Gemini page tokens rather than publishing a partial catalog', async () => {
    let count = 0;
    const importers = createDefaultModelGatewayCatalogImporters({
        env,
        includePublic: false,
        fetchImpl: async () => {
            count++;
            return Response.json({ models: [{ name: 'models/test' }], nextPageToken: 'repeated' });
        },
    });
    const snapshot = await runCatalogImporters({ importers });
    expect(count).toBe(2);
    expect(snapshot.importRuns[0]?.status).toBe('failed');
    expect(snapshot.evidences).toEqual([]);
});

it('matches the profile by effective alias and drops a stale denial after a declared rotation', async () => {
    const alias = { ...env, GEMINI_API_KEY: env.GOOGLE_AI_STUDIO_API_KEY };
    const importers = createDefaultModelGatewayCatalogImporters({
        env: alias,
        includePublic: false,
        fetchImpl: async () => Response.json({}, { status: 401 }),
    });
    const row = (await runCatalogImporters({ importers })).accountOverlays[0];
    if (!row) throw new Error('missing alias');
    expect(row.secretRef).toBe('GEMINI_API_KEY');
    const now = Date.parse(row.observedAt);
    expect(createCatalogLimits([row], now, createProfileScopes(alias))('gemini', 'b').reason).toBeNull();
    const observe = captureProfileReload(alias);
    alias.GEMINI_API_KEY = alias.GOOGLE_AI_STUDIO_API_KEY = 'new-value';
    observe(now + 1);
    expect(createCatalogLimits([row], now + 2, createProfileScopes(alias))('gemini', 'a').reason).toBeNull();
    const diverged = { ...alias, GEMINI_API_KEY: 'unmatched' };
    expect(createCatalogLimits([row], now + 2, createProfileScopes(diverged))('gemini', 'b').reason).toBe(
        'account_key_disabled',
    );
});
it('stops detail requests at a 429 and reports the longest active retry window', async () => {
    let count = 0;
    const importers = createDefaultModelGatewayCatalogImporters({
        env,
        includePublic: false,
        fetchImpl: async () =>
            ++count === 1
                ? Response.json({ models: [{ name: 'models/a' }, { name: 'models/b' }] })
                : Response.json({}, { status: 429 }),
    });
    const snapshot = await runCatalogImporters({ importers });
    expect(count).toBe(2);
    expect(snapshot.importRuns[0]?.status).toBe('failed');
    const rows = [3, 10].map((retryAfterSeconds) => ({
        providerId: 'gemini',
        observedAt: 1000,
        rateLimits: { retryAfterSeconds },
    }));
    expect(createCatalogLimits(rows, 2000)('gemini', null).rate?.retryAfterSeconds).toBe(9);
});
