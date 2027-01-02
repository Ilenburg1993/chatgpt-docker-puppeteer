// @ts-check
import { createAllowanceLookup, createProfileScopes } from '../account-access/profile-access.js';
import { createCatalogLimits } from '../account-access/catalog-limits.js';
import { evaluateModelGatewayModelLifecycle } from '../contracts/model-lifecycle.js';
import { createAccountSelector, MODEL_GATEWAY_PROBE_REQUEST_FLOOR_TOKENS } from '../probes/admission.js';
import { canonicalGatewayProviderId } from '../providers/endpoints/index.js';
import { createEligibilityDecisionIndex, findEligibilityDecisionForModelInIndex } from './policy-engine.js';
import { routeIsFree } from './cost.js';
import {
    createAccountHealthIndexLookup,
    evaluateGatewayModelHealthRoute,
    isGatewayModelProbeActivelyFailed,
} from './health-routing.js';

/** @param {unknown} value @returns {Record<string,unknown>} */
function fields(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {};
}
/**
 * Discovery only. The catalog describes potential, the probe planner and live switch retain final authority.
 * @param {{projections:Record<string,unknown>[],modelEligibilityDecisions?:Record<string,unknown>[],accountOverlays?:Record<string,unknown>[]}} snapshot
 * @param {ReturnType<typeof import('../profiles/env-profile-store.js').readModelGatewayByokProfileSummaries>} profiles
 * @param {Record<string,unknown>[]} records
 * @param {Record<string,string|undefined>} [env]
 * @param {number} [now]
 */
export function rankCodingRoutes(snapshot, profiles, records, env = process.env, now = Date.now()) {
    const scopes = createProfileScopes(env);
    const select = createAccountSelector(
        profiles,
        records,
        now,
        createAllowanceLookup(env),
        env['COPILOT_BYOK_PROFILE'],
        scopes,
        createCatalogLimits(snapshot.accountOverlays ?? [], now, scopes),
    );
    const indexFor = createAccountHealthIndexLookup(records, profiles, scopes, (m) => ({
        profile: typeof m['providerProfile'] === 'string' ? m['providerProfile'] : null,
    }));
    const eligibility = createEligibilityDecisionIndex(snapshot.modelEligibilityDecisions ?? [], { id: 'repo_agent' });
    const ranked = [];
    for (const m of snapshot.projections) {
        if (routeIsFree(m) !== true) continue;
        const providerId = canonicalGatewayProviderId(m['providerId']);
        const providerModel = m['providerModel'];
        if (!providerId || typeof providerModel !== 'string' || !providerModel.trim()) continue;
        const caps = fields(m['capabilities']);
        const limits = fields(m['limits']);
        const output = fields(m['modalities'])['output'];
        const lifecycle = fields(m['lifecycle']);
        const decision = findEligibilityDecisionForModelInIndex(m, eligibility);
        const context = typeof limits['contextWindowTokens'] === 'number' ? limits['contextWindowTokens'] : null;
        const reasoning = caps['reasoningEffort'] === true || caps['reasoning'] === true;
        const code =
            caps['codeCompletion'] === true ||
            caps['codeExecution'] === true ||
            /(?:^|[._/-])(?:coder|codestral|devstral|code)(?:$|[._/-])/iu.test(providerModel);
        const pool = /(?:^|\/)free$/iu.test(providerModel);
        const accounts = profiles.filter((p) => canonicalGatewayProviderId(p.preset) === providerId);
        for (const account of accounts.length ? accounts : [null]) {
            const providerProfile = account?.name ?? null;
            const model = { providerId, providerModel, providerProfile };
            const health = evaluateGatewayModelHealthRoute(model, {
                runtimeHealthIndex: indexFor(model),
                routeProfile: 'repo_agent',
                now,
            });
            const proof = health.runtimeProof;
            const agent = !!account && proof?.agentFresh === true;
            const streaming = !!account && proof?.freshProbeKinds.includes('streaming') === true;
            const tools = caps['tools'] === true || (caps['tools'] == null && agent);
            const blockers = [];
            const admission = select(providerId, providerModel, providerProfile);
            if (!account) blockers.push('profile_missing');
            else if (admission.reason) blockers.push(admission.reason);
            if (
                m['enabled'] === false ||
                ['disabled', 'inactive'].includes(String(lifecycle['status'])) ||
                !evaluateModelGatewayModelLifecycle(m, { now }).routable
            )
                blockers.push('inactive');
            if (decision?.['include'] === false)
                blockers.push(
                    ...(Array.isArray(decision['hardExclusions']) && decision['hardExclusions'].length
                        ? decision['hardExclusions'].map(String)
                        : ['catalog_excluded']),
                );
            if (
                caps['chat'] === false ||
                caps['text'] === false ||
                (Array.isArray(output) && output.length && !output.includes('text')) ||
                /(?:^|[/_-])(?:lyria|embeddings?|rerank)(?:$|[-_/])/iu.test(providerModel)
            )
                blockers.push('non_chat');
            if (caps['tools'] === false) blockers.push('text_only');
            if (caps['streaming'] === false) blockers.push('no_streaming');
            if (!health.include) blockers.push(health.reason);
            for (const kind of ['agent', 'streaming'])
                if (health.health && isGatewayModelProbeActivelyFailed(health.health, kind, { now }))
                    blockers.push(kind + '_cooldown');
            if (context !== null && context < MODEL_GATEWAY_PROBE_REQUEST_FLOOR_TOKENS)
                blockers.push('context_below_agent_budget');
            if (!/^[a-z0-9~@._:/+-]+$/iu.test(providerModel)) blockers.push('unsupported_selector');
            const factors = {
                agent: agent ? 120 : 0,
                tools: tools ? 40 : 0,
                streaming: streaming ? 35 : caps['streaming'] === true ? 12 : 0,
                coding: code ? 18 : 0,
                reasoning: reasoning ? 12 : 0,
                context: context === null ? 0 : Math.round(16 * Math.min(1, Math.max(0, context / 128000))),
                output: Number(limits['maxOutputTokens']) >= 8192 ? 6 : 0,
                parallel: caps['parallelToolCalls'] === true ? 4 : 0,
                pool: pool ? 4 : 0,
                configured: account?.model === providerModel ? 3 : 0,
            };
            const score = Object.values(factors).reduce((a, b) => a + b, 0);
            const next = blockers.length
                ? 'review'
                : !agent
                  ? 'agent'
                  : !streaming && caps['streaming'] !== true
                    ? 'streaming'
                    : 'route_plan';
            ranked.push({
                ...model,
                score,
                factors,
                blockers,
                next,
                tools,
                reasoning,
                streaming: streaming || caps['streaming'] === true,
                agent,
                context,
                routeProfile: m['routeProfile'] ?? 'default',
                eligible: decision?.['include'] === true,
            });
        }
    }
    return ranked.sort(
        (a, b) =>
            Number(!b.blockers.length) - Number(!a.blockers.length) ||
            b.score - a.score ||
            a.providerId.localeCompare(b.providerId) ||
            a.providerModel.localeCompare(b.providerModel) ||
            String(a.providerProfile).localeCompare(String(b.providerProfile)),
    );
}
