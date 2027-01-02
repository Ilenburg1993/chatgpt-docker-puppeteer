// @ts-check
import { resolveModelGatewayAccountAccess } from '../../../../src/copilot/model-gateway/account-access/resolver.js';
import { deriveModelGatewayRuntimeAccountOverlaysFromHealth } from '../../../../src/copilot/model-gateway/account-access/runtime-overlays.js';
import { rankCodingRoutes } from '../../../../src/copilot/model-gateway/routing/coding-ranking.js';
import { MODEL_GATEWAY_TASK_PROFILES } from '../../../../src/copilot/model-gateway/routing/task-profiles.js';
import {
    buildModelGatewayRuntimeSelectorPlan,
    buildModelGatewayRuntimeSelectorProbeEnv,
} from '../../../../src/copilot/model-gateway/routing/runtime-selector.js';
import { createAccountHealthIndexLookup } from '../../../../src/copilot/model-gateway/routing/health-routing.js';
import { planModelGatewayProbeBackoff } from '../../../../src/copilot/model-gateway/probes/backoff-planner.js';
import { describe, expect, it } from 'vitest';
import { rankTerminalProfiles } from '../../../../src/copilot/model-gateway/profiles/selection.js';
import {
    AccountAllowanceStore,
    accountAllowances,
    parseFreeRequests,
} from '../../../../src/copilot/model-gateway/account-access/allowance.js';
import {
    checkProfileAccess,
    createProfileScopes,
    captureProfileReload,
    profileAllowance,
    reserveProfileAllowance,
} from '../../../../src/copilot/model-gateway/account-access/profile-access.js';
import {
    normalizeModelLifecycle,
    normalizeGatewayPricing,
} from '../../../../src/copilot/model-gateway/catalog/normalizers.js';
import { routeIsFree, freeSelectionOnly } from '../../../../src/copilot/model-gateway/routing/cost.js';
import {
    accountAdmission,
    createAccountSelector,
    createAccountBackoff,
    accountCooldown,
    probeTokenLimit,
} from '../../../../src/copilot/model-gateway/probes/admission.js';
import { readModelGatewayByokProfileSummaries } from '../../../../src/copilot/model-gateway/profiles/env-profile-store.js';
import { planCostBoundedCatalogProbes } from '../../../../src/copilot/model-gateway/probes/planner.js';
import { scoreGatewayModelCandidate } from '../../../../src/copilot/model-gateway/routing/policy-engine.js';
import { buildWorkflowProbeCandidateChain } from '../../../../src/copilot/tools/model-gateway/workflow-planning.js';
import { recommendCatalogDiffProbes } from '../../../../src/copilot/model-gateway/probes/recommendations.js';
import { listProviderWireProbeMatrix } from '../../../../src/copilot/model-gateway/probes/matrix.js';
import { MODEL_GATEWAY_CATALOG_SCHEMA_VERSION } from '../../../../src/copilot/model-gateway/catalog/contracts.js';
import { searchModelGatewayCatalogEntries } from '../../../../src/copilot/model-gateway/catalog/search.js';
const zero = { inputUsdPerMillion: 0, outputUsdPerMillion: 0 };
const route = { providerId: 'kilo', providerModel: 'kilo-auto/free' };
describe('seleção gratuita antes de sondas', () => {
    it('reconhece os aliases no catálogo e no cooldown sem vazar para outros provedores', () => {
        const snapshot = {
            schemaVersion: MODEL_GATEWAY_CATALOG_SCHEMA_VERSION,
            projections: [route, { ...route, providerId: 'other' }],
        };
        for (const providerId of ['kilo', 'kilo-code', 'kilo-gateway']) {
            expect(
                searchModelGatewayCatalogEntries(snapshot, { providerId, query: 'free' }).map((x) => x.providerId),
            ).toEqual(['kilo']);
            expect(
                accountCooldown(
                    [
                        {
                            providerId: 'kilo',
                            probes: {
                                chat: {
                                    lastAt: 10,
                                    accountProfile: 'demo',
                                    providerAttempted: true,
                                    lastFailureStatusCode: 401,
                                },
                            },
                        },
                    ],
                    providerId,
                    'demo',
                    11,
                ),
            ).toBe('account_auth_cooldown');
        }
    });
    it('não recomenda conversa para embeddings e respeita negativas explícitas', () => {
        const capabilities = { tools: false, streaming: false, vision: true };
        const projection = { ...route, capabilities, supportedParameters: ['tools', 'stream'] };
        const diff = { added: ['kilo:kilo-auto/free:default'] };
        expect(
            recommendCatalogDiffProbes({ diff, projections: [{ ...projection, runtimeKind: 'openai_embeddings' }] }),
        ).toEqual([]);
        expect(recommendCatalogDiffProbes({ diff, projections: [projection] })[0]?.probeKinds).toEqual([
            'chat',
            'vision',
        ]);
        const kinds = listProviderWireProbeMatrix({
            traits: [{ providerId: 'kilo', runtimeKinds: ['chat_completions'], capabilities }],
        })[0]?.probeKinds;
        expect(kinds).toContain('vision');
        expect(kinds).not.toContain('agent');
        expect(kinds).not.toContain('streaming');
    });
    it('deduplica kinds sem deslocar o comando depois de uma lacuna', () => {
        const plan = planCostBoundedCatalogProbes({
            projections: [route],
            recommendations: [
                {
                    ...route,
                    probeKinds: ['chat', null, 'chat', 'agent'],
                    commands: ['first', 'unused', 'duplicate', 'last'],
                },
            ],
        });
        expect(plan.selected.map((x) => x.command)).toEqual(['first', 'last']);
    });
    it('não confunde custo nulo, adicional, desconhecido e restrição de cliente', () => {
        const base = { prompt: '0', completion: '0' };
        /** @param {Record<string,unknown>} extra */
        const price = (extra) => routeIsFree({ ...route, pricing: normalizeGatewayPricing({ ...base, ...extra }) });
        expect(price({})).toBe(true);
        for (const field of ['request', 'image', 'audio', 'internal_reasoning', 'input_cache_write_1h', 'prompt']) {
            expect(price({ [field]: '0.00000000000001' })).toBe(false);
            expect(price({ [field]: '  ' })).toBeNull();
        }
        expect(price({ overrides: [{ price: 1 }] })).toBeNull();
        expect(routeIsFree({ ...route, pricing: { ...zero, currency: 'EUR' } })).toBeNull();
        expect(routeIsFree({ providerId: 'opencode', providerModel: 'big-pickle', pricing: zero })).toBeNull();
        expect(routeIsFree({ ...route, providerId: 'kilo-gateway' })).toBe(true);
    });
    it('consulta apenas o endpoint autenticado do perfil sem reutilizar segredos nem exibir respostas brutas', async () => {
        const env = {
            COPILOT_BYOK_API_KEY: 'other',
            COPILOT_BYOK_BEARER_TOKEN: 'old',
            COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
                sample: { preset: 'gemini', model: 'm', apiKey: 'specific' },
                missing: { preset: 'groq', model: 'm' },
                custom: { preset: 'groq', baseUrl: 'https://example.invalid', apiKey: 'private', model: 'm' },
            }),
        };
        let calls = 0;
        /** @type {typeof fetch} */
        const request = async (url, init) => {
            calls++;
            expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models');
            expect(init?.redirect).toBe('error');
            expect(new Headers(init?.headers).get('x-goog-api-key')).toBe('specific');
            return Response.json({ models: [{ name: 'models/m' }], message: 'private' });
        };
        const output = await checkProfileAccess('sample', env, request);
        expect(output).toContain('padrão listado');
        expect(output).not.toContain('private');
        expect(await checkProfileAccess('missing', env, request)).toContain('Falta credencial');
        expect(await checkProfileAccess('custom', env, request)).toContain('Nenhuma chamada');
        expect(calls).toBe(1);
        expect(env.COPILOT_BYOK_API_KEY).toBe('other');
        expect(
            await checkProfileAccess('sample', env, async () =>
                Response.json({ error: { details: [{ reason: 'API_KEY_INVALID' }] } }, { status: 400 }),
            ),
        ).toContain('chave inválida');
    });
    it('bloqueia no plano de agente uma rota inativa ou explicitamente sem ferramentas mesmo com preço zero', () => {
        const profiles = readModelGatewayByokProfileSummaries({
            COPILOT_BYOK_PROFILES_JSON: JSON.stringify({ a: { preset: 'groq', apiKey: 'test', model: 'one' } }),
        });
        for (const data of [{ capabilities: { tools: false } }, { lifecycle: { status: 'inactive' } }]) {
            expect(
                rankTerminalProfiles(
                    profiles,
                    () => null,
                    100,
                    () => ({ pricing: zero, ...data }),
                )[0],
            ).toMatchObject({ automatic: false, canTest: false, free: true });
        }
    });
    it('não usa a chave nem o nome do perfil como prova', () => {
        for (const apiKeyConfigured of [true, false]) {
            const candidate = { providerId: 'example', providerModel: 'm', profile: 'provider-free', apiKeyConfigured };
            expect(routeIsFree(candidate)).toBeNull();
            expect(routeIsFree({ ...candidate, pricing: zero })).toBe(true);
        }
        expect(freeSelectionOnly({})).toBe(true);
        expect(freeSelectionOnly({ COPILOT_MODEL_GATEWAY_COST_POLICY: 'typo' })).toBe(true);
    });
    it('recusa preços incompletos, inválidos e taxas positivas mesmo em pools gratuitos', () => {
        expect(routeIsFree({ ...route, pricing: { inputUsdPerMillion: 0 } })).toBeNull();
        expect(routeIsFree({ ...route, pricing: { ...zero, requestUsd: -1 } })).toBeNull();
        for (const field of ['requestUsd', 'outputUsdPerMillion', 'cacheWriteUsdPerMillion']) {
            expect(routeIsFree({ ...route, pricing: { ...zero, [field]: 0.01 } })).toBe(false);
        }
        expect(routeIsFree({ ...route, providerId: 'custom' })).toBeNull();
    });
    it('preserva a vaga para uma sonda gratuita quando a primeira tem preço desconhecido', () => {
        const projections = [{ providerId: 'test', providerModel: 'x' }, route];
        const recommendations = projections.map((p) => ({ ...p, probeKinds: ['agent'] }));
        const result = planCostBoundedCatalogProbes({
            recommendations,
            projections,
            maxProbeCount: 1,
            unknownCostPolicy: 'allow',
        });
        expect(result.selected.map((row) => row.key)).toEqual(['kilo:kilo-auto/free:default']);
        expect(result.skipped[0]?.reason).toBe('probe_cost_unknown');
    });
    it('compara o menor orçamento local antes de chamar o SDK', () => {
        expect(probeTokenLimit({ maxRequestTokens: 32000, tokensPerMinute: 6000 })).toBe(6000);
        const profiles = readModelGatewayByokProfileSummaries({
            COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
                test: { preset: 'groq', apiKey: 'unit-test', model: 'tiny', tokensPerMinute: 6000 },
            }),
        });
        expect(accountAdmission(profiles, 'groq')).toMatchObject({
            reason: 'probe_token_limit',
            requiredTokens: 16384,
            limit: 6000,
            providerAttempted: false,
        });
    });
    it('aplica cooldown somente a falha externa de credencial da mesma conta', () => {
        const p = {
            accountProfile: 'one',
            providerAttempted: true,
            lastAt: 1000,
            lastFailureStatusCode: 401,
            ok: false,
        };
        /** @param {Record<string,unknown>} probe */
        const row = (probe) => ({ providerId: 'a', probes: { agent: probe } });
        expect(accountCooldown([row(p)], 'a', 'one', 1001)).toBe('account_auth_cooldown');
        expect(accountCooldown([row(p)], 'a', 'two', 1001)).toBeNull();
        expect(accountCooldown([row(p)], 'a', 'one', 901000)).toBeNull();
        expect(accountCooldown([row(p), row({ ...p, ok: true, lastAt: 1001 })], 'a', 'one', 1002)).toBeNull();
        for (const change of [
            { providerAttempted: false },
            { lastFailureStatusCode: 404 },
            { lastFailureStatusCode: 402 },
            { lastFailureStatusCode: 429 },
        ]) {
            expect(accountCooldown([row({ ...p, ...change })], 'a', 'one', 1001)).toBeNull();
        }
    });
    it('exige prova dedicada, fresca e no escopo correto para suprir streaming omitido', () => {
        const profile = { id: 'repo_agent', requires: ['streaming'] };
        /** @param {string} kind @param {string} routeProfile @param {number} lastAt @param {Record<string,boolean>} [capabilities] */
        const rejects = (kind, routeProfile, lastAt, capabilities = {}) =>
            scoreGatewayModelCandidate({ ...route, capabilities }, profile, {
                now: 100000000,
                routeProfile: 'repo_agent',
                runtimeHealthRecords: [
                    { ...route, routeProfile, probes: { [kind]: { ok: true, providerAttempted: true, lastAt } } },
                ],
            }).rejectedReasons.includes('missing_capability:streaming');
        expect(rejects('agent', 'repo_agent', 99999999)).toBe(true);
        expect(rejects('streaming', 'repo_agent', 99999999)).toBe(false);
        expect(rejects('streaming', 'repo_agent', 99999999, { streaming: false })).toBe(true);
        expect(rejects('streaming', 'other', 99999999)).toBe(true);
        expect(rejects('streaming', 'repo_agent', 1)).toBe(true);
    });
    it('ordena shortlist por score e não inventa rota excluída', () => {
        const chain = buildWorkflowProbeCandidateChain(
            {
                candidates: [
                    { ...route, score: 10 },
                    { ...route, providerModel: 'other', score: 42 },
                ],
            },
            { candidateModelIds: ['missing', 'kilo-auto/free', 'other'], providerId: 'kilo', maxCandidates: 3 },
        );
        expect(chain.map((c) => c['providerModel'])).toEqual(['other', 'kilo-auto/free']);
    });
});

describe('franquia e identidade da conta', () => {
    const binding = {
        profile: 'test-grant',
        provider: 'groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        secret: 'unit-secret',
    };
    const grant = { model: 'model-a', remaining: 1, expiresAt: 4000, overageBlocked: true, includesAllCharges: true };
    it('exige autorização completa e não aceita a mesma declaração no corpo do catálogo', () => {
        const store = new AccountAllowanceStore();
        store.begin(binding, 1000)(200, { ...grant, is_free_tier: true, credits: 100 });
        expect(store.reserve(binding, grant.model, 1100)).toBe(false);
        for (const patch of [
            { remaining: 0 },
            { remaining: -1 },
            { remaining: 1.2 },
            { overageBlocked: false },
            { includesAllCharges: false },
            { expiresAt: 1000 },
        ]) {
            store.begin(binding, 1000)(200, {}, { ...grant, ...patch });
            expect(store.reserve(binding, grant.model, 1100)).toBe(false);
        }
        store.begin(binding, 1000)(200, {}, grant);
        expect(store.reserve(binding, 'model-b', 1200)).toBe(false);
        expect(store.reserve(binding, grant.model, 900)).toBe(false);
        store.begin(binding, 1000)(200, {}, grant);
        expect(store.reserve(binding, grant.model, 4000)).toBe(false);
        store.begin(binding, 1000)(200, {}, grant);
        expect([store.reserve(binding, grant.model, 2000), store.reserve(binding, grant.model, 2000)]).toEqual([
            true,
            false,
        ]);
        expect(store.read(binding, grant.model, 2100)?.blocked).toBe(true);
    });
    it('não ressuscita franquia após rotação, revogação, mudança de origem ou resposta fora de ordem', () => {
        const store = new AccountAllowanceStore();
        for (const patch of [
            { profile: 'other' },
            { secret: 'changed' },
            { provider: 'other' },
            { baseUrl: 'https://other.invalid' },
        ]) {
            store.begin(binding, 1000)(200, {}, grant);
            expect(store.reserve({ ...binding, ...patch }, grant.model, 1200)).toBe(false);
        }
        const old = store.begin(binding, 1000);
        store.begin(binding, 1100)(401, {});
        old(200, {}, grant);
        expect(store.read(binding, grant.model, 1200)?.blocked).toBe(true);
        store.begin(binding, 1300)(200, {}, grant);
        store.clear(binding.profile);
        expect(store.reserve(binding, grant.model, 1400)).toBe(false);
    });
    it('aplica o saldo OpenRouter somente às variantes gratuitas e preserva tarifa comercial', async () => {
        const sample = { limit: 50, remaining: 0, used: 50 };
        expect(parseFreeRequests({ ...sample, remaining: 1 })).toBeNull();
        expect(parseFreeRequests({ ...sample, used: '50' })).toBeNull();
        const env = {
            COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
                quota: { preset: 'openrouter', model: 'openrouter/free', apiKey: 'test' },
            }),
        };
        const info = await checkProfileAccess('quota', env, async () =>
            Response.json({ data: { is_free_tier: true, free_model_daily_requests: sample } }),
        );
        expect(info).toContain('0/50');
        expect(profileAllowance('quota', 'vendor/model:free', env)?.blocked).toBe(true);
        expect(profileAllowance('quota', 'vendor/model', env)).toBeNull();
        expect(
            profileAllowance('quota', 'openrouter/free', {
                ...env,
                COPILOT_BYOK_PROFILES_JSON: env.COPILOT_BYOK_PROFILES_JSON.replace('test', 'new'),
            }),
        ).toBeNull();
        const store = new AccountAllowanceStore();
        const key = { ...binding, provider: 'openrouter' };
        store.begin(key, 1000)(200, { data: { free_model_daily_requests: sample } });
        expect(store.read(key, 'openrouter/free', 61000)).toBeNull();
    });
    it('revalida o destino materializado antes de reservar a única sonda', () => {
        const env = {
            COPILOT_MODEL_GATEWAY_PROVIDER_PROFILE: binding.profile,
            COPILOT_MODEL_GATEWAY_PROVIDER_ID: binding.provider,
            COPILOT_BYOK_API_KEY: binding.secret,
            COPILOT_BYOK_BASE_URL: binding.baseUrl,
            COPILOT_BYOK_MODEL: grant.model,
        };
        accountAllowances.begin(binding)(200, {}, { ...grant, expiresAt: Date.now() + 5000 });
        try {
            expect(
                reserveProfileAllowance(binding.profile, grant.model, { ...env, COPILOT_BYOK_HEADERS_JSON: '{}' }),
            ).toBe(false);
            expect(reserveProfileAllowance(binding.profile, grant.model, env)).toBe(true);
            expect(reserveProfileAllowance(binding.profile, grant.model, env)).toBe(false);
        } finally {
            accountAllowances.clear(binding.profile);
        }
    });
});

it('separates credentials, quota groups and independent accounts', async () => {
    const p = { preset: 'openrouter', model: 'openrouter/free', metadata: { quotaGroup: 'org1' } };
    const env = {
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
            a: { ...p, apiKey: 'a' },
            alias: { ...p, apiKey: 'a', metadata: {} },
            b: { ...p, apiKey: 'b' },
            c: { ...p, apiKey: 'c', metadata: { quotaGroup: 'org2' } },
        }),
    };
    const scopes = createProfileScopes(env);
    expect(scopes.sameCredential('a', 'alias')).toBe(true);
    expect(scopes.sameCredential('a', 'b')).toBe(false);
    expect(scopes.sameQuota('a', 'b')).toBe(true);
    expect(scopes.sameQuota('alias', 'b')).toBe(true);
    expect(scopes.sameQuota('b', 'alias')).toBe(true);
    expect(scopes.sameCredential('alias', 'b')).toBe(false);
    expect(scopes.sameQuota('a', 'c')).toBe(false);
    await checkProfileAccess('a', env, async () => Response.json({}, { status: 401 }));
    expect(profileAllowance('alias', p.model, env)?.blocked).toBe(true);
    expect(profileAllowance('b', p.model, env)).toBeNull();
    await checkProfileAccess('a', env, async () =>
        Response.json({ data: { free_model_daily_requests: { used: 50, limit: 50, remaining: 0 } } }),
    );
    expect(profileAllowance('b', p.model, env)?.blocked).toBe(true);
    expect(profileAllowance('c', p.model, env)).toBeNull();
    const select = createAccountSelector(
        readModelGatewayByokProfileSummaries(env),
        [],
        Date.now(),
        (n, m) => profileAllowance(n, m, env),
        'a',
    );
    expect(select('openrouter', p.model)).toMatchObject({ profile: 'c', reason: null });
    expect(select('openrouter', p.model, 'b')).toMatchObject({ profile: 'b', reason: 'account_access_blocked' });
    expect(select('openrouter', p.model, 'ghost').reason).toBe('profile_provider_mismatch');
    accountAllowances.clear('a');
});
it('offers one explicit Cerebras attempt without manufacturing a balance or allowing another model', async () => {
    const env = {
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({ trial: { preset: 'cerebras', apiKey: 'unit', model: 'm' } }),
        COPILOT_MODEL_GATEWAY_FREE_PROFILES: 'trial',
    };
    const catalog = async () => Response.json({ data: [{ id: 'm' }] });
    await checkProfileAccess('trial', { ...env, COPILOT_MODEL_GATEWAY_FREE_PROFILES: '' }, catalog);
    expect(profileAllowance('trial', 'm', env)).toBeNull();
    expect(await checkProfileAccess('trial', env, catalog)).toContain('/byok test trial');
    expect(profileAllowance('trial', 'm', env)?.covered).not.toBe(true);
    const target = {
        COPILOT_MODEL_GATEWAY_PROVIDER_ID: 'cerebras',
        COPILOT_MODEL_GATEWAY_PROVIDER_PROFILE: 'trial',
        COPILOT_BYOK_MODEL: 'm',
        COPILOT_BYOK_BASE_URL: 'https://api.cerebras.ai/v1',
        COPILOT_BYOK_API_KEY: 'unit',
    };
    expect(reserveProfileAllowance('trial', 'other', target)).toBe(false);
    expect(reserveProfileAllowance('trial', 'm', target)).toBe(true);
    expect(reserveProfileAllowance('trial', 'm', target)).toBe(false);
    accountAllowances.clear('trial');
});

it('mantém 429 na cota e no modelo corretos, com perfil fixo e vencimento exato', () => {
    const base = { preset: 'openrouter', model: 'm', metadata: { quotaGroup: 'org' } };
    const env = {
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
            a: { ...base, apiKey: 'a' },
            b: { ...base, apiKey: 'b' },
            c: { ...base, apiKey: 'c', metadata: { quotaGroup: 'other' } },
        }),
    };
    const scopes = createProfileScopes(env);
    const profiles = readModelGatewayByokProfileSummaries(env);
    const identity = { providerId: 'openrouter', providerModel: 'm', routeProfile: 'repo_agent' };
    const row = {
        ...identity,
        lastStatus: 'failed',
        lastFailureStatusCode: 429,
        accountProfile: 'a',
        lastFailureAt: 1000,
        lastRetryAfterSeconds: 60,
    };
    const select = createAccountSelector(profiles, [row], 2000, () => null, 'a', scopes);
    expect(select('openrouter', 'm').profile).toBe('c');
    expect(select('openrouter', 'm', 'b').reason).toBe('account_quota_cooldown');
    expect(select('openrouter', 'other').profile).toBe('a');
    expect(createAccountSelector(profiles, [row], 61000, () => null, 'a', scopes)('openrouter', 'm').profile).toBe('a');
    const opts = { recommendations: [{ ...identity, probeKinds: ['agent'] }], healthRecords: [row], now: 2000, scopes };
    expect(planModelGatewayProbeBackoff({ ...opts, accountFor: () => 'c' }).ready).toHaveLength(1);
    expect(planModelGatewayProbeBackoff({ ...opts, accountFor: () => 'b' }).deferred).toHaveLength(1);
    expect(
        planModelGatewayProbeBackoff({
            ...opts,
            accountFor: () => 'c',
            healthRecords: [{ ...row, accountProfile: null }],
        }).deferred,
    ).toHaveLength(1);
    const agent = {
        ...identity,
        probes: {
            agent: {
                ok: false,
                accountProfile: 'a',
                lastAt: 1000,
                lastFailureStatusCode: 401,
                providerAttempted: true,
            },
        },
    };
    expect(planModelGatewayProbeBackoff({ ...opts, accountFor: () => 'b', healthRecords: [agent] }).ready).toHaveLength(
        1,
    );
    expect(
        planModelGatewayProbeBackoff({ ...opts, accountFor: () => 'a', healthRecords: [agent] }).deferred,
    ).toHaveLength(1);
});

it('reavalia vencimento entre a captura e a seleção e respeita arquivamento explícito', () => {
    const expiresAt = '2026-12-31T00:00:00.000Z';
    const now = Date.parse(expiresAt);
    const profiles = readModelGatewayByokProfileSummaries({
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
            demo: { preset: 'openrouter', model: 'openrouter/free', apiKey: 'unit' },
        }),
    });
    const lifecycle = normalizeModelLifecycle({ expiresAt, nowMs: now - 1 });
    const lookup = () => ({ providerId: 'openrouter', providerModel: 'openrouter/free', pricing: zero, lifecycle });
    expect(rankTerminalProfiles(profiles, () => null, now - 1, lookup)[0]?.automatic).toBe(true);
    expect(rankTerminalProfiles(profiles, () => null, now, lookup)[0]?.automatic).toBe(false);
    expect(normalizeModelLifecycle({ lifecycle: 'retired', expiresAt, nowMs: now - 1 })['status']).toBe('retired');
});

it('a rotação libera apenas a autenticação antiga e preserva a cota compartilhada', () => {
    const env = {
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
            a: { preset: 'openrouter', model: 'openrouter/free', apiKeyEnv: 'OPENROUTER_API_KEY' },
        }),
        OPENROUTER_API_KEY: 'first',
    };
    const observe = captureProfileReload(env);
    env.OPENROUTER_API_KEY = 'new';
    expect(observe(1500)).toEqual(['a']);
    const row = {
        providerId: 'openrouter',
        providerModel: 'm',
        accountProfile: 'a',
        lastStatus: 'failed',
        lastFailureAt: 1000,
        lastFailureStatusCode: 401,
    };
    const scopes = createProfileScopes(env);
    expect(createAccountBackoff([row], 2000, scopes)('openrouter', 'a', 'm')).toBeNull();
    expect(createAccountBackoff([{ ...row, lastFailureAt: 1600 }], 2000, scopes)('openrouter', 'a', 'm')?.reason).toBe(
        'account_auth_cooldown',
    );
    expect(
        createAccountBackoff([{ ...row, lastFailureStatusCode: 429 }], 2000, scopes)('openrouter', 'a', 'm')?.reason,
    ).toBe('account_quota_cooldown');
});

it('aplica a data explícita em outro processo lógico sem apagar cota ou recusa posterior', () => {
    const p = { preset: 'openrouter', model: 'm', apiKey: 'new' };
    const env = {
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
            a: { ...p, metadata: { credentialChangedAt: '1970-01-01T00:00:01.500Z' } },
            b: { ...p, metadata: { credentialChangedAt: '2099-01-01T00:00:00Z' } },
            c: { ...p, metadata: { credentialChangedAt: '2026-02-30T00:00:00Z' } },
            d: { ...p, metadata: { credentialChangedAt: '1970-01-01T00:00:01Z' } },
        }),
    };
    const scopes = createProfileScopes({ ...env });
    expect(scopes.changedAt('a')).toBe(1500);
    expect(scopes.changedAt('d')).toBe(1000);
    for (const name of ['b', 'c']) {
        expect(scopes.invalidRotation(name)).toBe(true);
        expect(scopes.changedAt(name)).toBe(0);
    }
    const row = {
        providerId: 'openrouter',
        providerModel: 'm',
        accountProfile: 'a',
        lastStatus: 'failed',
        lastFailureAt: 1000,
        lastFailureStatusCode: 401,
    };
    expect(createAccountBackoff([row], 2000, scopes)('openrouter', 'a', 'm')).toBeNull();
    expect(createAccountBackoff([{ ...row, lastFailureAt: 1500 }], 2000, scopes)('openrouter', 'a', 'm')?.reason).toBe(
        'account_auth_cooldown',
    );
    for (const code of [402, 429])
        expect(
            createAccountBackoff([{ ...row, lastFailureStatusCode: code }], 2000, scopes)('openrouter', 'a', 'm')
                ?.reason,
        ).toBe('account_quota_cooldown');
});

it('propaga cotas entre aliases sem confundir autenticação ou atravessar provedores', () => {
    const p = { preset: 'openrouter', model: 'm', metadata: { quotaGroup: 'first' } };
    const q = { ...p, metadata: { quotaGroup: 'second' } };
    const scopes = createProfileScopes({
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
            a: { ...p, apiKey: 'a' },
            b: { ...p, apiKey: 'bridge' },
            c: { ...q, apiKey: 'bridge' },
            d: { ...q, apiKey: 'd' },
            other: { ...q, preset: 'groq', apiKey: 'd' },
        }),
    });
    expect(scopes.sameCredential('b', 'c')).toBe(true);
    expect(scopes.sameQuota('a', 'd')).toBe(true);
    expect(scopes.sameQuota('d', 'a')).toBe(true);
    expect(scopes.sameQuota('a', 'other')).toBe(false);
    const row = {
        providerId: 'openrouter',
        providerModel: 'm',
        accountProfile: 'a',
        lastStatus: 'failed',
        lastFailureAt: 1000,
        lastFailureStatusCode: 429,
    };
    expect(createAccountBackoff([row], 2000, scopes)('openrouter', 'd', 'm')?.reason).toBe('account_quota_cooldown');
    expect(
        createAccountBackoff([{ ...row, lastFailureStatusCode: 401 }], 2000, scopes)('openrouter', 'd', 'm'),
    ).toBeNull();
});

it('isolates exact, global and dedicated proofs across profiles, rotations and shared quota', () => {
    const p = { preset: 'kilo', model: route.providerModel, metadata: { quotaGroup: 'g' } };
    const env = {
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
            a: { ...p, apiKey: 'a' },
            b: { ...p, apiKey: 'b' },
            c: {
                ...p,
                apiKey: 'c',
                metadata: { quotaGroup: 'other', credentialChangedAt: '1970-01-01T00:00:01.500Z' },
            },
        }),
    };
    const profiles = readModelGatewayByokProfileSummaries(env);
    const scopes = createProfileScopes(env);
    const success = { ok: true, lastAt: 1200, accountProfile: 'a' };
    const global = { ...route, agentProbeStatus: 'ok', lastAgentProbeSuccessAt: 1200, probes: { agent: success } };
    const exact = {
        ...route,
        routeProfile: 'repo_agent',
        accountProfile: 'a',
        lastStatus: 'ok',
        lastSuccessAt: 1200,
        probes: { streaming: success },
    };
    /** @param {string} name @param {Record<string,unknown>[]} rows */
    function score(name, rows) {
        const runtimeHealthIndexFor = createAccountHealthIndexLookup(rows, profiles, scopes, () => ({ profile: name }));
        expect(runtimeHealthIndexFor(route)).toBe(runtimeHealthIndexFor(route));
        return scoreGatewayModelCandidate(
            route,
            { id: 'repo_agent' },
            { now: 2000, routeProfile: 'repo_agent', requireAgentProbeOk: true, runtimeHealthIndexFor },
        );
    }
    expect(score('b', [global, exact]).runtimeProof?.hasFreshProof).toBe(false);
    expect(score('a', [global, exact]).runtimeProof).toMatchObject({
        agentFresh: true,
        chatFresh: true,
        freshProbeKinds: ['agent', 'streaming'],
    });
    expect(
        score('b', [{ ...exact, probes: { agent: { ...success, accountProfile: 'b' } } }]).runtimeProof,
    ).toMatchObject({ agentFresh: true, chatFresh: false });
    for (const accountProfile of [null, 'c'])
        expect(
            score('c', [{ ...global, probes: { agent: { ...success, accountProfile } } }]).runtimeProof?.agentFresh,
        ).toBe(false);
    const denied = { ...exact, lastStatus: 'failed', lastFailureAt: 1400, lastFailureStatusCode: 401 };
    expect(score('b', [denied]).rejectedReasons).not.toContain('chat_health_failed');
    expect(score('a', [denied]).rejectedReasons).toContain('chat_health_failed');
    const limited = { ...denied, lastFailureStatusCode: 429, lastFailureKind: 'rate-limit' };
    expect(score('b', [limited]).rejectedReasons).toContain('chat_health_failed');
    expect(score('c', [limited]).rejectedReasons).not.toContain('chat_health_failed');
    expect(
        score('a', [{ ...global, probes: { agent: { ...success, providerAttempted: false } } }]).runtimeProof
            ?.agentFresh,
    ).toBe(false);
});

it('keeps two accounts for one model and binds the alternate with its own proof', () => {
    const p = { preset: 'kilo', model: route.providerModel };
    const env = { COPILOT_BYOK_PROFILES_JSON: JSON.stringify({ a: { ...p, apiKey: 'a' }, b: { ...p, apiKey: 'b' } }) };
    const selected = { ...route, providerProfile: 'a' };
    const input = {
        rows: [
            {
                profileId: 'repo_agent',
                selected,
                hasRuntimeProof: true,
                candidateAlternates: [{ ...route, providerProfile: 'b' }],
            },
        ],
    };
    const options = { env, requireRuntimeProof: true, now: 2000 };
    expect(buildModelGatewayRuntimeSelectorPlan(input, options).routes[0]?.selected).toBeNull();
    const plan = buildModelGatewayRuntimeSelectorPlan(input, {
        ...options,
        runtimeHealthRecords: [
            {
                ...route,
                routeProfile: 'repo_agent',
                probes: { agent: { ok: true, lastAt: 1000, accountProfile: 'b' } },
            },
        ],
    });
    const target = plan.routes[0]?.selected ?? null;
    expect(target).toMatchObject({ providerProfile: 'b', hasRuntimeProof: true });
    expect(buildModelGatewayRuntimeSelectorProbeEnv(target, env)['COPILOT_BYOK_PROFILE']).toBe('b');
});

it('keeps compact and unverified free coding models visible without approving paid or blocked agents', () => {
    const env = {
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
            dev: { preset: 'kilo', model: route.providerModel, apiKey: 'fixture' },
        }),
    };
    const profiles = readModelGatewayByokProfileSummaries(env);
    const base = { ...route, pricing: zero, capabilities: { tools: true }, limits: { contextWindowTokens: 32000 } };
    const snapshot = {
        projections: [
            base,
            { ...base, providerModel: 'coder', capabilities: { tools: true, reasoning: true } },
            { ...base, providerModel: 'pending', capabilities: {} },
            { ...base, providerModel: 'chat', capabilities: { tools: false } },
            { ...base, providerModel: 'paid', pricing: { inputUsdPerMillion: 1 } },
            { ...base, providerModel: 'blocked' },
        ],
        modelEligibilityDecisions: [
            { ...route, providerModel: 'coder', accountScope: 'other', include: false },
            { ...route, providerModel: 'coder', taskProfile: 'vision', include: false },
            {
                ...route,
                providerModel: 'blocked',
                selectorKind: 'provider_model',
                include: false,
                hardExclusions: ['account_model_not_visible'],
            },
        ],
    };
    const ranked = rankCodingRoutes(snapshot, profiles, [], env, 2000);
    expect(ranked.map((r) => r.providerModel)).toEqual(['coder', route.providerModel, 'pending', 'blocked', 'chat']);
    expect(ranked[0]).toMatchObject({ next: 'agent', streaming: false });
    expect(ranked.find((r) => r.providerModel === 'chat')?.blockers).toContain('text_only');
    const compact = scoreGatewayModelCandidate(
        { ...base, capabilities: { tools: true, streaming: true } },
        MODEL_GATEWAY_TASK_PROFILES.repo_agent,
        { requireAgentProbeOk: false, runtimeHealthRecords: [] },
    );
    expect(compact.include).toBe(true);
    expect(compact.reasons).toContain('compact_context:32000');
});
it('does not turn successful probes, local failures or protocol messages into fresh quota failures', () => {
    const latest = {
        ...route,
        lastStatus: 'ok',
        lastMessage: 'rate limit 429',
        probes: {
            agent: { ok: true, lastAt: 5000, lastMessage: '429' },
            live: { ok: false, lastFailureKind: 'tool_protocol', lastMessage: 'rate limit', lastAt: 1000 },
            local: { ok: false, providerAttempted: false, lastFailureKind: 'credits' },
        },
    };
    expect(deriveModelGatewayRuntimeAccountOverlaysFromHealth([latest])).toEqual([]);
    const [limit] = deriveModelGatewayRuntimeAccountOverlaysFromHealth([
        {
            ...latest,
            probes: {
                ...latest.probes,
                chat: { ok: false, lastFailureStatusCode: 429, lastAt: 1000, lastRetryAfterSeconds: 60 },
            },
        },
    ]);
    expect(limit).toMatchObject({ observedAt: new Date(1000).toISOString(), expiresAt: new Date(61000).toISOString() });
});
it('requires fresh proof from one account before treating unknown access as observed', () => {
    const model = { ...route, routeProfile: 'default', capabilities: { tools: true } };
    const opts = {
        now: 2000,
        routeProfile: 'repo_agent',
        requireKnownEligibility: true,
        allowVerifiedAccountAccess: true,
        eligibilityDecisions: [{ ...model, include: true, disposition: 'unknown_policy_allows_probe' }],
    };
    const p = { ok: true, lastAt: 1000, providerAttempted: true, accountProfile: 'a' };
    /** @param {string} name */
    const score = (name) =>
        scoreGatewayModelCandidate(model, MODEL_GATEWAY_TASK_PROFILES.repo_agent, {
            ...opts,
            runtimeHealthRecords: [
                {
                    ...route,
                    routeProfile: 'repo_agent',
                    agentProbeStatus: 'ok',
                    lastAgentProbeSuccessAt: 1000,
                    probes: { agent: p, streaming: { ...p, accountProfile: name } },
                },
            ],
        });
    expect(score('a').reasons).toContain('account_access_verified_by_agent');
    expect(score('a').model['providerProfile']).toBe('a');
    expect(score('b').include).toBe(false);
});

it('scopes a runtime 429 to the affected model unless explicitly account-wide', () => {
    const failure = { ...route, lastStatus: 'failed', lastFailureAt: 1000, lastFailureStatusCode: 429 };
    for (const wide of [true, false]) {
        const accountOverlays = deriveModelGatewayRuntimeAccountOverlaysFromHealth([failure], {
            accountWideFailureKinds: wide ? ['rate-limit'] : [],
        });
        const args = { ...route, accountOverlays, now: 2000 };
        expect(resolveModelGatewayAccountAccess(args).hardReasons).toContain('account_rate_limited');
        const peer = resolveModelGatewayAccountAccess({ ...args, providerModel: 'other' });
        expect(peer.hardReasons.includes('account_rate_limited')).toBe(wide);
        expect(peer.hardReasons).not.toContain('account_model_not_visible');
    }
});

it('isolates Workers Free discovery, exact catalog checks and single-use attempts from zero-price selection', async () => {
    const id = '@cf/google/gemma-4-26b-a4b-it';
    const other = '@cf/zai-org/glm-4.7-flash';
    const provider = 'cloudflare-workers-ai';
    const baseUrl = 'https://api.cloudflare.com/client/v4/accounts/' + 'a'.repeat(32) + '/ai/v1';
    const config = { preset: provider, baseUrl, model: 'old', apiKey: 'unit' };
    const env = {
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({ worker: config }),
        COPILOT_MODEL_GATEWAY_FREE_PROFILES: 'worker',
    };
    const profiles = readModelGatewayByokProfileSummaries(env);
    const route = {
        providerId: provider,
        providerModel: id,
        capabilities: { tools: true },
        pricing: { inputUsdPerMillion: 1 },
    };
    const snapshot = {
        projections: [route, { ...route, providerModel: '@cf/moonshotai/kimi-k2.7-code' }],
        modelEligibilityDecisions: [
            {
                ...route,
                observedAt: '2020-01-01T00:00:00Z',
                include: false,
                hardExclusions: ['account_quota_exhausted'],
            },
        ],
    };
    const discover = () => rankCodingRoutes(snapshot, profiles, [], env, Date.now(), 'trial');
    expect(rankCodingRoutes(snapshot, profiles, [], env)).toEqual([]);
    expect(discover()).toHaveLength(1);
    expect(discover()[0]).toMatchObject({ next: 'access', historical: ['account_quota_exhausted'], eligible: false });
    /** @type {unknown[]} */
    const calls = [];
    /** @type {typeof fetch} */
    const request = async (url, init) => {
        calls.push([String(url), init?.redirect]);
        return Response.json({ success: true, result: [{ name: id }] });
    };
    await checkProfileAccess('worker', env, request, true, other);
    expect(profileAllowance('worker', id, env)).toBeNull();
    await checkProfileAccess('worker', env, request, true, id);
    expect(calls[1]).toEqual([baseUrl.slice(0, -2) + 'models/search?search=' + encodeURIComponent(id), 'error']);
    expect(discover()[0]).toMatchObject({ next: 'manual_test', eligible: false });
    const target = {
        COPILOT_MODEL_GATEWAY_PROVIDER_ID: provider,
        COPILOT_MODEL_GATEWAY_PROVIDER_PROFILE: 'worker',
        COPILOT_BYOK_MODEL: id,
        COPILOT_BYOK_BASE_URL: baseUrl,
        COPILOT_BYOK_API_KEY: 'unit',
    };
    expect(reserveProfileAllowance('worker', id, target)).toBe(true);
    expect(reserveProfileAllowance('worker', id, target)).toBe(false);
    await checkProfileAccess('worker', env, request, true, '@cf/moonshotai/kimi-k2.7-code');
    await checkProfileAccess(
        'worker',
        {
            ...env,
            COPILOT_BYOK_PROFILES_JSON: JSON.stringify({ worker: { ...config, baseUrl: baseUrl + '.invalid' } }),
        },
        request,
    );
    expect(calls).toHaveLength(2);
    accountAllowances.clear('worker');
});

it('uses public NIM discovery without sending credentials or interpreting the catalog as key validation', async () => {
    const model = 'qwen/qwen4-35b-a3b';
    const env = {
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
            nim: { preset: 'nvidia-nim', model: 'retired', apiKey: 'fixture' },
        }),
        COPILOT_MODEL_GATEWAY_FREE_PROFILES: 'nim',
    };
    const profiles = readModelGatewayByokProfileSummaries(env);
    const snap = {
        projections: [model, 'nvidia/embed-qa-4'].map((providerModel) => ({ providerId: 'nvidia-nim', providerModel })),
    };
    let sent = false;
    /** @type {typeof fetch} */
    const request = async (url, init) => {
        sent = true;
        if (
            String(url) !== 'https://integrate.api.nvidia.com/v1/models' ||
            new Headers(init?.headers).has('authorization')
        )
            throw Error('unexpected destination or headers');
        return Response.json({ data: [{ id: model }] });
    };
    await checkProfileAccess('nim', env, request, true, 'nvidia/embed-qa-4');
    expect(sent).toBe(false);
    expect(await checkProfileAccess('nim', env, request, true, model)).toContain('chave e saldo não avaliados');
    expect(rankCodingRoutes(snap, profiles, [], env, Date.now(), 'trial').map((r) => r.next)).toEqual(['manual_test']);
    expect(rankCodingRoutes(snap, profiles, [], env)).toEqual([]);
    expect(profileAllowance('nim', 'retired', env)).toBeNull();
    await checkProfileAccess('nim', env, request, false, model);
    expect(profileAllowance('nim', model, env)).toBeNull();
    accountAllowances.clear('nim');
});
it('reports Chutes default quota without revealing identifiers or granting model coverage', async () => {
    const env = {
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({ ch: { preset: 'chutes', model: 'missing', apiKey: 'fixture' } }),
        COPILOT_MODEL_GATEWAY_FREE_PROFILES: 'ch',
    };
    const detail = await checkProfileAccess('ch', env, async (url, init) => {
        if (String(url) !== 'https://api.chutes.ai/users/me/quotas' || init?.redirect !== 'error')
            throw Error('unexpected request');
        return Response.json([
            { user_id: 'private', is_default: true, quota: 0 },
            { is_default: false, quota: 50 },
        ]);
    });
    expect(detail).toContain('cota padrão 0');
    expect(detail).not.toContain('private');
    expect(profileAllowance('ch', 'missing', env)).toBeNull();
    accountAllowances.clear('ch');
});
