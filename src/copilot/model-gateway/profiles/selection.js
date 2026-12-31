// @ts-check
import { createCatalogLimits } from '../account-access/catalog-limits.js';
import { evaluateModelGatewayModelLifecycle } from '../contracts/model-lifecycle.js';
import { canonicalGatewayProviderId } from '../providers/endpoints/index.js';
import { createAllowanceLookup, createProfileScopes } from '../account-access/profile-access.js';
import { explainRouteCost } from '../routing/cost.js';
import {
    createAccountBackoff,
    probeTokenLimit,
    MODEL_GATEWAY_PROBE_REQUEST_FLOOR_TOKENS as floor,
} from '../probes/admission.js';
/** @typedef {ReturnType<typeof import('./env-profile-store.js').readModelGatewayByokProfileSummaries>[number]} Profile */
/** @typedef {{lastResetAt?:string|null,lastRetryAfterSeconds?:number|null,lastAt?:number|null}} Limit */
/** @typedef {Limit & {probes?:Record<string,Limit>,agentProbeStatus?:string|null,lastAgentProbeSuccessAt?:number|null,lastAgentProbeFailureAt?:number|null,lastStatus?:string|null,lastFailureAt?:number|null}} Health */

/**
 * @param {number} timestamp
 * @param {Limit|null|undefined} evidence
 */
function retryDeadline(timestamp, evidence) {
    const explicit = Date.parse(evidence?.lastResetAt ?? '');
    if (Number.isFinite(explicit)) return explicit;
    const wait = evidence?.lastRetryAfterSeconds;
    return timestamp + (typeof wait === 'number' && Number.isFinite(wait) && wait >= 0 ? wait * 1000 : 900000);
}

/** @param {Profile[]} profiles @param {(p:Profile)=>Health|null} health @param {number} [now] @param {(provider:string,model:string)=>Record<string,unknown>|null} [lookup] @param {Record<string,unknown>[]} [records] @param {Record<string,unknown>[]} [overlays] */
export function rankTerminalProfiles(
    profiles,
    health,
    now = Date.now(),
    lookup = () => null,
    records = [],
    overlays = [],
) {
    const profileAllowance = createAllowanceLookup(process.env);
    const scopes = createProfileScopes();
    const catalog = createCatalogLimits(overlays, now, scopes);
    const backoff = createAccountBackoff(records, now, scopes);
    return profiles
        .map((profile) => {
            const h = health(profile);
            const changedAt = scopes.changedAt(profile.name);
            const success = (h?.lastAgentProbeSuccessAt ?? 0) >= changedAt ? (h?.lastAgentProbeSuccessAt ?? 0) : 0;
            const failure = Math.max(
                h?.lastStatus === 'failed' ? (h.lastFailureAt ?? 0) : 0,
                h?.lastAgentProbeFailureAt ?? 0,
            );
            const agentFailure = h?.lastAgentProbeFailureAt ?? 0;
            const chatFailure = h?.lastStatus === 'failed' ? (h.lastFailureAt ?? 0) : 0;
            const agentEvidence = h?.probes?.['agent'];
            const cooling =
                (agentFailure >= changedAt &&
                    agentFailure > success &&
                    now < retryDeadline(agentFailure, agentEvidence?.lastAt === agentFailure ? agentEvidence : null)) ||
                (chatFailure >= changedAt && chatFailure > success && now < retryDeadline(chatFailure, h));
            const proven =
                h?.agentProbeStatus === 'ok' && success > failure && success <= now && now - success < 86400000;
            const model = profile.model?.trim();
            const configured = profile.ready === true && Boolean(model && model !== 'auto') && !profile.errors?.length;
            const provider = canonicalGatewayProviderId(profile.preset);
            const projection = provider && model ? lookup(provider, model) : null;
            const { free: cost, reason: costReason } = explainRouteCost(
                projection ?? { providerId: provider, providerModel: model },
            );
            const free = cost === true;
            const limit = probeTokenLimit(profile);
            const blocked = limit !== null && limit < floor;
            const accountBlocked = backoff(provider, profile.name, model ?? '');
            const caps = projection?.['capabilities'];
            const lifecycle = projection?.['lifecycle'];
            const invalidRoute =
                (projection && !evaluateModelGatewayModelLifecycle(projection, { now }).routable) ||
                (lifecycle &&
                    typeof lifecycle === 'object' &&
                    'status' in lifecycle &&
                    ['inactive', 'disabled'].includes(String(lifecycle.status)));
            const noTools = caps && typeof caps === 'object' && 'tools' in caps && caps.tools === false;
            const allowance = profileAllowance(profile.name, model ?? '');
            const catalogReason = catalog(provider, profile.name).reason;
            const routeBlock = catalogReason
                ? catalogReason === 'account_rate_limited'
                    ? 'limite ativo no catálogo · /byok gateway catalog refresh'
                    : 'credencial recusada no catálogo · /byok gateway catalog refresh'
                : allowance?.blocked
                  ? allowance.detail
                  : invalidRoute
                    ? 'modelo inativo no catálogo'
                    : noTools
                      ? 'modelo sem suporte a ferramentas'
                      : null;
            const covered = cost === false && allowance?.covered === true;
            const automatic = configured && !routeBlock && (free || covered) && !cooling && !blocked && !accountBlocked;
            // A free pool can route around an unavailable individual model. Never trust the label without a live test.
            const pool = /(?:^|\/)free$/iu.test(model ?? '');
            const score =
                Number(automatic) * 100 +
                Number(configured) * 50 +
                Number(proven) * 20 +
                Number(pool) * 8 +
                Number(profile.profileCostSource?.startsWith('metadata.') === true) * 4 +
                Number(free);
            const status = !configured
                ? 'configuração incompleta'
                : routeBlock
                  ? routeBlock
                  : blocked
                    ? 'limite ' + limit + ' < ' + floor + ' tokens'
                    : accountBlocked
                      ? (accountBlocked.reason === 'account_auth_cooldown'
                            ? 'autenticação recusada · confira a chave'
                            : 'cota ou limite da conta') +
                        ' · reavaliar em ' +
                        Math.ceil((accountBlocked.until - now) / 1000) +
                        ' s'
                      : cooling
                        ? 'falha recente'
                        : !free && !covered
                          ? cost === false
                              ? 'tarifa positiva'
                              : 'gratuidade não confirmada'
                          : proven
                            ? 'teste recente aprovado'
                            : 'sem teste recente';
            return {
                profile,
                automatic,
                score,
                status,
                free,
                covered,
                trial: allowance?.trial === true,
                costReason: costReason + (allowance ? ' · ' + allowance.detail : ''),
                canTest: configured && !routeBlock && !cooling && !accountBlocked && !blocked,
            };
        })
        .sort((a, b) => b.score - a.score || a.profile.name.localeCompare(b.profile.name));
}
