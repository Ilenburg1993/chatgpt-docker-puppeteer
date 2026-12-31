// @ts-check
import { accountSignals } from '../health/account-signals.js';
import { createProfileScopes } from '../account-access/profile-access.js';
import { canonicalGatewayProviderId } from '../providers/endpoints/index.js';
/**
 * Conservative admission policy for disposable Model Gateway probes.
 *
 * @module copilot/model-gateway/probes/admission
 */

import { utf8ByteLength } from '#copilot/infra/public/platform/buffer';

/**
 * @param {{maxRequestTokens?:number|null,tokensPerMinute?:number|null}} [limits]
 */
export function probeTokenLimit(limits = {}) {
    const values = [limits.maxRequestTokens, limits.tokensPerMinute]
        .filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
        .map(Number);
    return values.length ? Math.min(...values) : null;
}

export const MODEL_GATEWAY_AUTH_COOLDOWN_MS = 15 * 60_000;
export const MODEL_GATEWAY_PROBE_LOW_REQUEST_TOKEN_LIMIT = 8_000;
export const MODEL_GATEWAY_PROBE_RESPONSE_RESERVE_TOKENS = 1_024;
export const MODEL_GATEWAY_PROBE_REQUEST_FLOOR_TOKENS = 16_384;

/**
 * @param {string} message
 * @returns {number}
 */
function estimateMessageTokens(message) {
    return Math.ceil(utf8ByteLength(message, 'model gateway probe budget estimate') / 4);
}

/**
 * @param {ReturnType<typeof import('#copilot/sdk/session').readConfiguredByokState>['summary']} byok
 * @param {'chat' | 'agent'} mode
 * @param {string} prompt
 */
export function evaluateModelGatewayProbeAdmission(byok, mode, prompt) {
    const limit = probeTokenLimit(byok.limits);
    const estimatedRequestTokens = Math.max(
        MODEL_GATEWAY_PROBE_REQUEST_FLOOR_TOKENS,
        estimateMessageTokens(prompt) + MODEL_GATEWAY_PROBE_RESPONSE_RESERVE_TOKENS,
    );
    if (byok.enabled !== true || byok.ready !== true || limit === null) {
        return {
            shouldWarn: false,
            shouldBlock: false,
            severity: 'none',
            label: 'sem limite BYOK declarado',
            estimatedRequestTokens,
            limit,
            utilization: limit !== null && limit > 0 ? estimatedRequestTokens / limit : null,
        };
    }
    if (estimatedRequestTokens > limit || limit < MODEL_GATEWAY_PROBE_LOW_REQUEST_TOKEN_LIMIT) {
        return {
            shouldWarn: true,
            shouldBlock: true,
            severity: 'block',
            label:
                `probe ${mode} estimado em ${estimatedRequestTokens} tokens > limite BYOK ${limit}; ` +
                `o envelope SDK precisa de headroom >= ${MODEL_GATEWAY_PROBE_REQUEST_FLOOR_TOKENS} tokens`,
            estimatedRequestTokens,
            limit,
            utilization: limit !== null && limit > 0 ? estimatedRequestTokens / limit : null,
        };
    }
    if (estimatedRequestTokens > limit * 0.85) {
        return {
            shouldWarn: true,
            shouldBlock: false,
            severity: 'warn',
            label: `probe ${mode} estimado em ${estimatedRequestTokens}/${limit} tokens; margem BYOK estreita`,
            estimatedRequestTokens,
            limit,
            utilization: limit !== null && limit > 0 ? estimatedRequestTokens / limit : null,
        };
    }
    return {
        shouldWarn: false,
        shouldBlock: false,
        severity: 'none',
        label: 'orçamento BYOK suficiente para o probe',
        estimatedRequestTokens,
        limit,
        utilization: limit !== null && limit > 0 ? estimatedRequestTokens / limit : null,
    };
}

/** @typedef {ReturnType<typeof import('../profiles/env-profile-store.js').readModelGatewayByokProfileSummaries>[number]} Profile */
/**
 * @param {Profile[]} profiles
 * @param {string} provider
 * @param {string|null} [name]
 */
export function accountAdmission(profiles, provider, name = null) {
    const accounts = profiles.filter(
        (p) => canonicalGatewayProviderId(p.preset) === canonicalGatewayProviderId(provider),
    );
    const profile = name ? accounts.find((p) => p.name === name) : accounts.length === 1 ? accounts[0] : null;
    const limit = profile ? probeTokenLimit(profile) : null;
    const reason =
        name && !profile
            ? 'profile_provider_mismatch'
            : accounts.length > 1 && !profile
              ? 'ambiguous_provider_profile'
              : profile && !profile.ready
                ? 'profile_not_ready'
                : limit !== null && limit < MODEL_GATEWAY_PROBE_REQUEST_FLOOR_TOKENS
                  ? 'probe_token_limit'
                  : null;
    return {
        profile: profile?.name ?? null,
        limit,
        requiredTokens: MODEL_GATEWAY_PROBE_REQUEST_FLOOR_TOKENS,
        reason,
        providerAttempted: false,
    };
}

/** A task name such as repo_agent is not an account. Only propagate an attributed credential failure.
 * @param {Record<string,unknown>[]} records
 * @param {string} provider
 * @param {string|null} profile
 * @param {number} now
 */
export function accountCooldown(records, provider, profile, now, cooldownMs = MODEL_GATEWAY_AUTH_COOLDOWN_MS) {
    if (!profile) return null;
    const decision = createAccountBackoff(records, now, createProfileScopes({}), cooldownMs)(provider, profile, '');
    return decision?.reason === 'account_auth_cooldown' ? decision.reason : null;
}

/**
 * Only externally attempted, attributed failures cross task boundaries. A 429 is model-specific.
 * @param {Record<string,unknown>[]} records
 * @param {number} now
 * @param {ReturnType<typeof createProfileScopes>} scopes
 */
export function createAccountBackoff(records, now, scopes, authMs = MODEL_GATEWAY_AUTH_COOLDOWN_MS) {
    /** @type {Map<string,{name:string,model:string,at:number,until:number,kind:string}[]>} */
    const index = new Map();
    for (const row of records) {
        const id = canonicalGatewayProviderId(row['providerId']);
        if (!id) continue;
        const model = String(row['providerModel'] ?? '');
        for (const { name, at, kind, reset, retry } of accountSignals(row)) {
            if (at > now || ((kind === 'auth' || kind === 'success') && at < scopes.changedAt(name))) continue;
            const until =
                kind === 'auth'
                    ? at + authMs
                    : (reset ?? at + (retry === null ? MODEL_GATEWAY_AUTH_COOLDOWN_MS : retry * 1000));
            const entries = index.get(id) ?? [];
            entries.push({ name, model, at, until, kind });
            index.set(id, entries);
        }
    }
    /** @param {string} provider @param {string} name @param {string} model */
    return (provider, name, model) => {
        const entries = index.get(canonicalGatewayProviderId(provider)) ?? [];
        let authOk = 0,
            quotaOk = 0,
            authUntil = 0,
            quotaUntil = 0;
        for (const e of entries) {
            if (e.kind !== 'success') continue;
            if (scopes.sameCredential(name, e.name)) authOk = Math.max(authOk, e.at);
            if (e.model === model && scopes.sameQuota(name, e.name)) quotaOk = Math.max(quotaOk, e.at);
        }
        for (const e of entries) {
            if (e.until <= now || e.kind === 'success') continue;
            if (e.kind === 'auth') {
                if (e.at > authOk && scopes.sameCredential(name, e.name)) authUntil = Math.max(authUntil, e.until);
            } else if (e.at > quotaOk && (e.kind === 'credits' || e.model === model) && scopes.sameQuota(name, e.name))
                quotaUntil = Math.max(quotaUntil, e.until);
        }
        if (authUntil) return { reason: 'account_auth_cooldown', until: authUntil };
        return quotaUntil ? { reason: 'account_quota_cooldown', until: quotaUntil } : null;
    };
}

/** Scope selection to a snapshot. Explicit pins never silently select another credential.
 * @param {Profile[]} profiles
 * @param {Record<string,unknown>[]} records
 * @param {number} now
 * @param {(name:string,model:string)=>{blocked:boolean}|null} allowance
 * @param {string|undefined} [active]
 * @param {ReturnType<typeof createProfileScopes>} [scopes]
 * @param {ReturnType<typeof import('../account-access/catalog-limits.js').createCatalogLimits>} [catalog]
 */
export function createAccountSelector(
    profiles,
    records,
    now,
    allowance,
    active,
    scopes = createProfileScopes(),
    catalog,
) {
    const backoff = createAccountBackoff(records, now, scopes);
    /** @type {Map<string,(ReturnType<typeof accountAdmission> & {endpoint:string|null})[]>} */
    const cache = new Map();
    /** @param {string} provider @param {string} model @param {string|null} [pin] */
    return (provider, model, pin = null) => {
        const id = canonicalGatewayProviderId(provider);
        let entries = cache.get(id);
        if (!entries) {
            const pool = profiles
                .filter((p) => canonicalGatewayProviderId(p.preset) === id)
                .sort((a, b) => Number(b.name === active) - Number(a.name === active) || a.name.localeCompare(b.name));
            entries = pool.map((p) => {
                const decision = accountAdmission([p], id, p.name);

                return { ...decision, endpoint: p.baseUrl };
            });
            cache.set(id, entries);
        }
        const choices = pin ? entries.filter((e) => e.profile === pin) : entries;
        if (!choices.length) return accountAdmission([], provider, pin);
        if (choices.length > 1 && new Set(choices.map((e) => e.endpoint)).size > 1)
            return accountAdmission(profiles, provider);
        const available = choices.find(
            (e) =>
                !e.reason &&
                e.profile &&
                !backoff(id, e.profile, model) &&
                !allowance(e.profile, model)?.blocked &&
                !catalog?.(id, e.profile).reason,
        );
        const first = available ?? choices.find((e) => !e.reason) ?? choices[0];
        if (!first) return accountAdmission([], provider, pin);
        const decision = {
            profile: first.profile,
            limit: first.limit,
            reason: first.reason,
            requiredTokens: first.requiredTokens,
            providerAttempted: first.providerAttempted,
        };
        if (!available)
            decision.reason ??=
                backoff(id, first.profile ?? '', model)?.reason ??
                catalog?.(id, first.profile).reason ??
                'account_access_blocked';
        return decision;
    };
}
