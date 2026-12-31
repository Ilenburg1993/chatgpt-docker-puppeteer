// @ts-check
import { createProfileScopes, profileTag } from '../../model-gateway/account-access/profile-access.js';
import { canonicalGatewayProviderId } from '../../model-gateway/providers/endpoints/index.js';
import { rankTerminalProfiles } from '../../model-gateway/profiles/selection.js';
import { readModelGatewayByokProfileSummaries } from '../../model-gateway/profiles/env-profile-store.js';
import { readHydratedByokProviderHealthSnapshot } from '../../model-gateway/health/provider-health.js';

/** @typedef {{sessionId:string,profile:string,model:string,provider:string,baseUrl:string,wireApi:string|null,tag:string}} Reserve */
/** @type {(Reserve & {at:number})|null} */
let reserve = null;
const ttl = 15 * 60_000;
export function cancelReserve() {
    reserve = null;
}
/** @param {Reserve} candidate @param {number} [now] */
export function armReserve(candidate, now = Date.now()) {
    if (!candidate.tag || profileTag(candidate.profile) !== candidate.tag) return false;
    reserve = { ...candidate, at: now };
    return true;
}
/** @param {number} [now] */
export function reserveStatus(now = Date.now()) {
    if (!reserve) return null;
    const { profile, model, at, tag } = reserve;
    if (now < at || now - at >= ttl || profileTag(profile) !== tag || createProfileScopes().changedAt(profile) > at) {
        cancelReserve();
        return null;
    }
    return { profile, model, seconds: Math.ceil((ttl - (now - at)) / 1000) };
}
/** @param {{sessionId:string,profile:string,model:string,kind:string}} failed */
export async function consumeReserve(failed) {
    const candidate = reserve;
    if (!candidate || candidate.sessionId !== failed.sessionId || !reserveStatus()) return null;
    const { profile, model, provider, baseUrl, wireApi } = candidate;
    try {
        const { records } = await readHydratedByokProviderHealthSnapshot({ refresh: true });
        const { SqliteModelGatewayCatalogStore } = await import('#copilot/model-gateway');
        if (reserve !== candidate || !reserveStatus()) return null;
        const profiles = readModelGatewayByokProfileSummaries();
        const p = profiles.find((x) => x.name === profile);
        const origin = profiles.find((x) => x.name === failed.profile);
        if (!p || !origin || p.preset !== provider || p.baseUrl !== baseUrl) return null;
        const scopes = createProfileScopes();
        const id = canonicalGatewayProviderId(provider);
        if (failed.profile === profile && failed.model === model) return null;
        const sameProvider = id === canonicalGatewayProviderId(origin.preset);
        if (
            sameProvider &&
            (failed.kind === 'upstream' ||
                (failed.model === model && !['auth', 'credits', 'rate-limit'].includes(failed.kind)))
        )
            return null;
        if (failed.kind === 'auth' && scopes.sameCredential(profile, failed.profile)) return null;
        if (['credits', 'rate-limit'].includes(failed.kind) && scopes.sameQuota(profile, failed.profile)) return null;
        const store = new SqliteModelGatewayCatalogStore();
        const relevant = records.filter(
            (r) =>
                r.routeProfile === profile &&
                canonicalGatewayProviderId(r.providerId) === id &&
                r.providerModel === model,
        );
        if (
            relevant.some(
                (r) => (r.lastFailureAt ?? 0) >= candidate.at || (r.lastAgentProbeFailureAt ?? 0) >= candidate.at,
            )
        )
            return null;
        const [row] = rankTerminalProfiles(
            [{ ...p, model }],
            () => relevant[0] ?? null,
            Date.now(),
            (providerId, m) => store.readDefaultModelProjection(providerId, m),
            records,
            store.readAccountOverlays?.() ?? [],
        );
        if (!row?.automatic || !row.free || row.covered) return null;
        return {
            providerId: provider,
            providerModel: model,
            selectorSyntax: model,
            providerProfile: profile,
            routeProfile: profile,
            baseUrl,
            openAICompatibleBaseUrl: baseUrl,
            wireApi,
            selectedRouteKey: null,
        };
    } finally {
        if (reserve === candidate) cancelReserve();
    }
}
