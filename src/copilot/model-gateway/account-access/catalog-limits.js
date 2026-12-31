// @ts-check
import { canonicalGatewayProviderId } from '../providers/endpoints/index.js';
import { evaluateModelGatewayAccountOverlayFreshness } from './freshness.js';
import { normalizeModelGatewayAccountLimitState } from './limits.js';

/** @typedef {Record<string,unknown>} Row */
/** @param {unknown} value @returns {value is Row} */
function record(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * One index per snapshot. A provider-wide 429 remains global even on an authenticated request.
 * @param {Row[]} rows
 * @param {number} now
 * @param {{independentCatalogAccount?:(name:string,provider:string,ref:string,id:string,at:number,quota:boolean)=>boolean}} [scopes]
 */
export function createCatalogLimits(rows, now, scopes) {
    const entries = rows.map((row) => {
        const provider = canonicalGatewayProviderId(row['providerId']);
        const meta = record(row['providerMetadata']) ? row['providerMetadata'] : {};
        const rates = record(row['rateLimits']) ? row['rateLimits'] : {};
        const limits = normalizeModelGatewayAccountLimitState(row, { now });
        const freshness = evaluateModelGatewayAccountOverlayFreshness(row, { now });
        const at = Date.parse(freshness.observedAt ?? '');
        const binding = meta['catalogBinding'];
        const ref = row['secretRef'];
        const projectLimit = provider === 'gemini' && rates['scope'] === 'project';
        const eligible =
            typeof binding === 'string' &&
            typeof ref === 'string' &&
            at <= now &&
            row['accountScope'] === 'default' &&
            ['authenticated_api', 'authenticated_account_api'].includes(String(row['sourceKind'])) &&
            !limits.spendingExhausted &&
            !limits.quotaExhausted &&
            (!Array.isArray(row['blockedModels']) || !row['blockedModels'].length) &&
            (!limits.rateLimited || projectLimit) &&
            (limits.keyDisabled || projectLimit);
        return { provider, row, limits, expired: freshness.expired, ref, binding, at, eligible };
    });
    /** @type {Map<string,ReturnType<typeof collect>>} */
    const cache = new Map();
    /** @param {string} provider @param {string|null} name */
    function collect(provider, name) {
        const relevant = entries.filter((e) => e.provider === provider);
        const kept = relevant.filter(
            (e) =>
                !(
                    name &&
                    e.eligible &&
                    typeof e.ref === 'string' &&
                    typeof e.binding === 'string' &&
                    scopes?.independentCatalogAccount?.(name, provider, e.ref, e.binding, e.at, e.limits.rateLimited)
                ),
        );
        const active = kept.filter(
            (e) => !e.expired || (e.limits.rateLimited && Date.parse(e.limits.rateLimit.resetAt ?? '') > now),
        );
        // If multiple windows overlap, show the last deadline. Do not promise a retry for an unknown deadline.
        const windows = active.filter((e) => e.limits.rateLimited).map((e) => e.limits);
        const rate = windows.length
            ? windows.reduce((longest, next) => {
                  if (!longest.rateLimit.resetAt) return longest;
                  return !next.rateLimit.resetAt || next.rateLimit.resetAt > longest.rateLimit.resetAt ? next : longest;
              })
            : null;
        const disabled = active.some(
            (e) =>
                e.limits.keyDisabled &&
                ['authenticated_api', 'authenticated_account_api'].includes(String(e.row['sourceKind'])),
        );
        return {
            rate,
            reason: rate ? 'account_rate_limited' : disabled ? 'account_key_disabled' : null,
            // Cached account decisions are invalid after expiry or reset, even if the overlay ID is unchanged.
            reconsider: relevant
                .filter(
                    (e) =>
                        !active.includes(e) ||
                        (!e.limits.keyDisabled &&
                            !e.limits.rateLimited &&
                            e.limits.rateLimit.resetAt &&
                            Date.parse(e.limits.rateLimit.resetAt) <= now),
                )
                .map((e) => e.row),
            overlays: kept.map((e) => e.row),
        };
    }
    /** @param {string} id @param {string|null} name */
    return (id, name) => {
        const provider = canonicalGatewayProviderId(id);
        const key = JSON.stringify([provider, name]);
        const hit = cache.get(key);
        if (hit) return hit;
        const result = collect(provider, name);
        cache.set(key, result);
        return result;
    };
}
