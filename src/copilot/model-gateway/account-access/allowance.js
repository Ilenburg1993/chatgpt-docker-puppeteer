// @ts-check
import { createHmac, randomBytes } from 'node:crypto';

/** @param {unknown} value @returns {value is Record<string,unknown>} */
function record(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Only the provider's free-model counter is denominated in free requests.
 * @param {unknown} raw
 */
export function parseFreeRequests(raw) {
    if (!record(raw)) return null;
    const { limit, used, remaining } = raw;
    if (
        typeof limit !== 'number' ||
        typeof used !== 'number' ||
        typeof remaining !== 'number' ||
        ![limit, used, remaining].every((n) => Number.isSafeInteger(n) && n >= 0) ||
        remaining !== Math.max(0, limit - used)
    )
        return null;
    return { limit, used, remaining };
}

/** @typedef {{profile:string,provider:string,baseUrl:string,secret:string}} Binding */
/**
 * Only a trusted account adapter can supply a grant. Profile JSON, catalog rows, credit balances
 * and provider payloads are never deserialized as grants. Units are whole agent admissions.
 * @typedef {{model:string, remaining:number,expiresAt:number,overageBlocked:boolean,includesAllCharges:boolean}} AgentGrant
 */
/** @typedef {{observedAt:number,expiresAt:number,keyExpiresAt:number|null,trial?:{model:string,used:boolean}|null,grant:AgentGrant|null,reason:string|null,requests:ReturnType<typeof parseFreeRequests>}} Observation */
const salt = randomBytes(32);
/** @param {Binding} binding */
function keyFor(binding) {
    return createHmac('sha256', salt)
        .update(JSON.stringify([binding.profile, binding.provider, binding.baseUrl, binding.secret]))
        .digest('hex');
}

/** Per-process, short-lived observations. Do not persist account identifiers, raw responses or key digests. */
export class AccountAllowanceStore {
    /** @type {Map<string,{key:string, value:Observation|null}>} */
    #byProfile = new Map();
    /** @param {string} name */
    has(name) {
        return this.#byProfile.has(name);
    }
    /** @param {Binding} binding @param {number} [now] */
    begin(binding, now = Date.now()) {
        const key = keyFor(binding);
        const provider = binding.provider;
        const name = binding.profile;
        const previous = this.#byProfile.get(name);
        /** @type {{key:string,value:Observation|null}} */
        const slot = {
            key,
            value: previous?.key === key && previous.value ? { ...previous.value, trial: null, grant: null } : null,
        };
        this.#byProfile.set(name, slot);
        let finished = false;
        /** @param {number} status @param {unknown} body @param {AgentGrant|null} [verified] @param {string|null} [trialModel] */
        return (status, body, verified = null, trialModel = null) => {
            if (finished) return;
            finished = true;
            if (this.#byProfile.get(name) !== slot) return;
            const data = record(body) && record(body['data']) ? body['data'] : null;
            const openrouter = provider === 'openrouter' && status === 200 && data !== null;
            const requests = openrouter ? parseFreeRequests(data['free_model_daily_requests']) : null;
            const expires = openrouter && typeof data['expires_at'] === 'string' ? Date.parse(data['expires_at']) : NaN;
            const error = record(body) && record(body['error']) ? body['error'] : null;
            const denied =
                Array.isArray(error?.['details']) &&
                error['details'].some(
                    (x) => record(x) && ['API_KEY_INVALID', 'API_KEY_SERVICE_BLOCKED'].includes(String(x['reason'])),
                );
            const reason =
                record(body) && body['code'] === 'api_key_expired'
                    ? 'chave expirada'
                    : status === 401 || denied
                      ? 'credencial recusada'
                      : openrouter &&
                          (data['disabled'] === true ||
                              data['is_management_key'] === true ||
                              data['is_provisioning_key'] === true)
                        ? 'chave sem acesso à inferência'
                        : openrouter && Number.isFinite(expires) && expires <= now
                          ? 'chave expirada'
                          : null;
            if (!reason && status !== 200) {
                if (slot.value) slot.value = { ...slot.value, grant: null };
                return;
            }
            const grant =
                status === 200 &&
                !reason &&
                verified?.overageBlocked === true &&
                verified.includesAllCharges === true &&
                Number.isFinite(verified.expiresAt) &&
                verified.expiresAt > now &&
                Number.isSafeInteger(verified.remaining) &&
                verified.remaining >= 0 &&
                typeof verified.model === 'string' &&
                verified.model.trim() &&
                verified.model !== 'auto' &&
                provider !== 'opencode' &&
                provider !== 'openrouter'
                    ? { ...verified }
                    : null;
            slot.value = {
                trial:
                    ['cerebras', 'cloudflare-workers-ai', 'nvidia-nim'].includes(provider) &&
                    status === 200 &&
                    !reason &&
                    trialModel &&
                    trialModel !== 'auto'
                        ? { model: trialModel, used: false }
                        : null,
                grant,
                observedAt: now,
                expiresAt: now + 60000,
                reason,
                requests,
                keyExpiresAt: Number.isFinite(expires) ? expires : null,
            };
        };
    }

    /** @param {Binding} binding @param {string} model @param {number} [now] */
    read(binding, model, now = Date.now()) {
        const slot = this.#byProfile.get(binding.profile);
        if (!slot) return null;
        if (slot.key !== keyFor(binding)) {
            this.#byProfile.delete(binding.profile);
            return null;
        }
        const value = slot.value;
        if (!value) return null;
        if (!Number.isFinite(now) || now < value.observedAt || now >= value.expiresAt) {
            this.clear(binding.profile);
            return null;
        }
        if (value.keyExpiresAt !== null && value.keyExpiresAt <= now)
            return { blocked: true, scope: 'credential', detail: 'chave expirada' };
        if (value.reason) return { blocked: true, scope: 'credential', detail: value.reason };
        if (value.trial?.model === model)
            return {
                blocked: value.trial.used,
                trial: !value.trial.used,
                detail: value.trial.used
                    ? 'tentativa utilizada · atualize /byok access'
                    : 'plano Free declarado · saldo desconhecido · uma tentativa manual',
            };
        const grant = value.grant;
        if (grant && grant.model === model && now < grant.expiresAt) {
            return {
                blocked: grant.remaining === 0,
                covered: grant.remaining > 0,
                detail: 'franquia de agente sem excedente pago · ' + grant.remaining + ' disponíveis',
            };
        }
        if (
            binding.provider !== 'openrouter' ||
            !(model === 'openrouter/free' || model.endsWith(':free')) ||
            !value.requests
        )
            return null;
        const { remaining, limit } = value.requests;
        return {
            scope: 'quota',
            blocked: remaining === 0,
            detail:
                'franquia diária OpenRouter · ' +
                remaining +
                '/' +
                limit +
                ' restantes' +
                (remaining === 0 ? ' · esgotada' : ''),
        };
    }
    /** Reserve synchronously before awaiting any SDK call. Never refund uncertain attempts.
     * @param {Binding} binding @param {string} model @param {number} [now]
     */
    reserve(binding, model, now = Date.now()) {
        const decision = this.read(binding, model, now);
        if (decision?.trial) {
            const trial = this.#byProfile.get(binding.profile)?.value?.trial;
            if (!trial || trial.used || trial.model !== model) return false;
            trial.used = true;
            return true;
        }
        if (!decision?.covered) return false;
        const grant = this.#byProfile.get(binding.profile)?.value?.grant;
        if (!grant || grant.remaining <= 0) return false;
        grant.remaining--;
        return true;
    }
    /** @param {string} profile */
    clear(profile) {
        this.#byProfile.delete(profile);
    }
}
export const accountAllowances = new AccountAllowanceStore();
