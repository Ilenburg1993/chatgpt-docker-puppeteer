// @ts-check
import { describe, expect, it } from 'vitest';
import { routeIsFree, freeSelectionOnly } from '../../../../src/copilot/model-gateway/routing/cost.js';
import {
    accountAdmission,
    accountCooldown,
    probeTokenLimit,
} from '../../../../src/copilot/model-gateway/probes/admission.js';
import { readModelGatewayByokProfileSummaries } from '../../../../src/copilot/model-gateway/profiles/env-profile-store.js';
import { planCostBoundedCatalogProbes } from '../../../../src/copilot/model-gateway/probes/planner.js';
import { scoreGatewayModelCandidate } from '../../../../src/copilot/model-gateway/routing/policy-engine.js';
import { buildWorkflowProbeCandidateChain } from '../../../../src/copilot/tools/model-gateway/workflow-planning.js';
const zero = { inputUsdPerMillion: 0, outputUsdPerMillion: 0 };
const route = { providerId: 'kilo', providerModel: 'kilo-auto/free' };
describe('seleção gratuita antes de sondas', () => {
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
