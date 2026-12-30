// @ts-check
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
    let success = 0,
        failure = 0;
    for (const record of records) {
        const id = record['providerId'];
        if (canonicalGatewayProviderId(id) !== canonicalGatewayProviderId(provider)) continue;
        const probes = record['probes'];
        if (!probes || typeof probes !== 'object') continue;
        for (const p of Object.values(probes)) {
            if (
                p?.accountProfile !== profile ||
                p.providerAttempted !== true ||
                typeof p.lastAt !== 'number' ||
                !Number.isFinite(p.lastAt) ||
                p.lastAt > now
            )
                continue;
            if (p.ok === true) success = Math.max(success, p.lastAt);
            else if (
                p.lastFailureStatusCode === 401 ||
                ([400, 403].includes(p.lastFailureStatusCode) &&
                    p.lastFailureKind === 'auth' &&
                    /invalid api key|api[_ ]key[_ ](?:not valid|invalid|expired|disabled|service_blocked)/iu.test(
                        p.lastMessage ?? '',
                    ))
            )
                failure = Math.max(failure, p.lastAt);
        }
    }
    return failure > success && now - failure < cooldownMs ? 'account_auth_cooldown' : null;
}
