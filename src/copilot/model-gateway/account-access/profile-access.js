// @ts-check
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { readBoundedResponseJson } from '#copilot/infra/public/platform/http-response';
import { canonicalGatewayProviderId } from '../providers/endpoints/index.js';
import { accountAllowances, parseFreeRequests } from './allowance.js';
import { resolveModelGatewayProviderSecretRefs } from '../secrets/requirements.js';
import { createModelGatewayEnvProfileStore } from '../profiles/env-profile-store.js';

// Fixed provider endpoints. NIM discovery is public and must never receive a credential.
const checks = new Map([
    ['chutes', 'https://llm.chutes.ai/v1'],
    ['nvidia-nim', 'https://integrate.api.nvidia.com/v1'],
    ['groq', 'https://api.groq.com/openai/v1'],
    ['cerebras', 'https://api.cerebras.ai/v1'],
    ['mistral', 'https://api.mistral.ai/v1'],
    ['gemini', 'https://generativelanguage.googleapis.com/v1beta'],
    ['zai', 'https://api.z.ai/api/paas/v4'],
    ['openrouter', 'https://openrouter.ai/api/v1'],
    ['huggingface', 'https://router.huggingface.co/v1'],
    ['opencode', 'https://opencode.ai/zen/v1'],
]);

// Documented Workers Free examples, not an assertion of remaining Neurons.
// https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/
export const workersFreeCandidates = Object.freeze([
    '@cf/google/gemma-4-26b-a4b-it',
    '@cf/zai-org/glm-4.7-flash',
    '@cf/nvidia/nemotron-3-120b-a12b',
]);
/**
 * Exact selection only. A public catalog hit does not authenticate a developer key.
 * @param {string} provider @param {string} model
 */
export function supportsTrialTarget(provider, model) {
    if (provider === 'cloudflare-workers-ai') return workersFreeCandidates.includes(model);
    return (
        provider === 'nvidia-nim' &&
        /^[a-z0-9._-]+\/[a-z0-9._-]+$/iu.test(model) &&
        !/(?:embed|guard|gliner|detector|rerank|nvclip|translate|decider|decision|retriever|calibration|safety)/iu.test(
            model,
        )
    );
}

/** @param {string} provider @param {string|undefined} url */
function checkedBase(provider, url) {
    if (!url) return null;
    if (provider === 'cloudflare-workers-ai')
        return /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[a-f0-9]{32}\/ai\/v1$/u.test(url) ? url : null;
    return checks.get(provider) === url ? url : null;
}

/** @param {unknown} x @returns {x is Record<string,unknown>} */
function record(x) {
    return x !== null && typeof x === 'object' && !Array.isArray(x);
}

/** @param {string} name @param {Record<string,string|undefined>} env */
function resolveAccount(name, env) {
    /** @type {Record<string,string|undefined>} */
    const local = { ...env, COPILOT_BYOK_PROFILE: name };
    for (const key of [
        'COPILOT_BYOK_API_KEY',
        'COPILOT_BYOK_BEARER_TOKEN',
        'COPILOT_BYOK_HEADERS_JSON',
        'COPILOT_BYOK_PROVIDER_TYPE',
        'COPILOT_BYOK_WIRE_API',
        'COPILOT_BYOK_PROVIDER_PRESET',
        'COPILOT_BYOK_BASE_URL',
        'COPILOT_BYOK_MODEL',
        'COPILOT_MODEL_GATEWAY_PROVIDER_ID',
    ])
        delete local[key];
    const { profile, env: resolved } = createModelGatewayEnvProfileStore({ env: local }).materializeActiveEnv({
        preserveGatewayRoute: false,
    });

    return { profile, resolved };
}

/** Read only local account evidence. No profile hint or spending balance grants free access.
 * @param {string} name @param {string} model @param {Record<string,string|undefined>} [env]
 */
export function profileAllowance(name, model, env = process.env) {
    return createAllowanceLookup(env)(name, model);
}

/** @param {string} name @param {Record<string,string|undefined>} env */
function resolveAllowanceBinding(name, env) {
    if (!name || !accountAllowances.has(name)) return null;
    try {
        const { profile, resolved } = resolveAccount(name, env);
        const provider = profile?.providerId ?? '';
        const baseUrl = resolved['COPILOT_BYOK_BASE_URL'] ?? '';
        const secret = resolved['COPILOT_BYOK_API_KEY'] || resolved['COPILOT_BYOK_BEARER_TOKEN'];
        if (!secret || !checkedBase(provider, baseUrl)) {
            accountAllowances.clear(name);
            return null;
        }
        return { profile: name, provider, baseUrl, secret };
    } catch {
        accountAllowances.clear(name);
        return null;
    }
}

/** Scope materialization to a single synchronous ranking pass, never to the lifetime of a terminal.
 * @param {Record<string,string|undefined>} env
 */
export function createAllowanceLookup(env) {
    const scopes = createProfileScopes(env);
    /** @type {Map<string,ReturnType<typeof resolveAllowanceBinding>>} */
    const entries = new Map();
    /** @param {string} name @param {string} model */
    function read(name, model) {
        if (!entries.has(name)) entries.set(name, resolveAllowanceBinding(name, env));
        const binding = entries.get(name);
        return binding && model ? accountAllowances.read(binding, model) : null;
    }
    /** @param {string} name @param {string} model */
    return (name, model) => {
        const direct = read(name, model);
        if (direct?.blocked) return direct;
        for (const peer of scopes.names) {
            if (peer === name || !accountAllowances.has(peer)) continue;
            const observation = read(peer, model);
            if (!observation?.blocked) continue;
            if (observation.scope === 'quota' && scopes.sameQuota(name, peer))
                return { blocked: true, scope: 'quota', detail: 'cota compartilhada esgotada · ' + peer };
            if (observation.scope === 'credential' && scopes.sameCredential(name, peer))
                return { blocked: true, scope: 'credential', detail: 'mesma credencial recusada · ' + peer };
        }
        return direct;
    };
}

/**
 * Match the final, materialized SDK destination with the binding that received the evidence.
 * @param {string} name @param {string} model @param {Record<string,string|undefined>} candidate
 */
export function reserveProfileAllowance(name, model, candidate) {
    const secret = candidate['COPILOT_BYOK_API_KEY'] || candidate['COPILOT_BYOK_BEARER_TOKEN'];
    const provider = candidate['COPILOT_MODEL_GATEWAY_PROVIDER_ID'] ?? '';
    const baseUrl = candidate['COPILOT_BYOK_BASE_URL'] ?? '';
    if (
        !secret ||
        !checkedBase(provider, baseUrl) ||
        candidate['COPILOT_MODEL_GATEWAY_PROVIDER_PROFILE'] !== name ||
        candidate['COPILOT_BYOK_MODEL'] !== model ||
        candidate['COPILOT_BYOK_HEADERS_JSON'] ||
        (candidate['COPILOT_BYOK_API_KEY'] && candidate['COPILOT_BYOK_BEARER_TOKEN'])
    )
        return false;
    return accountAllowances.reserve({ profile: name, provider, baseUrl, secret }, model);
}

/** Validate one named profile, without inference, persistence, redirects or raw provider output.
 * @param {string} name
 * @param {Record<string,string|undefined>} [env]
 * @param {typeof fetch} [request]
 * @param {boolean} [allowTrial]
 * @param {string} [requestedModel]
 */
export async function checkProfileAccess(
    name,
    env = process.env,
    request = fetch,
    allowTrial = true,
    requestedModel = undefined,
) {
    const { profile, resolved } = resolveAccount(name, env);
    const provider = profile?.providerId ?? '';
    const base = checkedBase(provider, resolved['COPILOT_BYOK_BASE_URL']);
    if (!base) return 'Sem verificação autenticada para este endpoint. Nenhuma chamada enviada.';
    const secret = resolved['COPILOT_BYOK_API_KEY'] || resolved['COPILOT_BYOK_BEARER_TOKEN'];
    if (!secret) return 'Falta credencial própria do perfil. Confira /byok env.';
    if (
        resolved['COPILOT_BYOK_HEADERS_JSON'] ||
        (resolved['COPILOT_BYOK_API_KEY'] && resolved['COPILOT_BYOK_BEARER_TOKEN'])
    )
        return 'Autenticação composta. Nenhuma chamada enviada.';
    const tag = bindingTag(resolved);

    const workers = provider === 'cloudflare-workers-ai';
    const nim = provider === 'nvidia-nim';
    const chutes = provider === 'chutes';
    if (requestedModel !== undefined && !supportsTrialTarget(provider, requestedModel))
        return 'Alvo sem verificação manual. Use /byok rank.';
    const url = chutes
        ? 'https://api.chutes.ai/users/me/quotas'
        : workers && requestedModel
          ? base.slice(0, -2) + 'models/search?search=' + encodeURIComponent(requestedModel)
          : workers
            ? base.slice(0, -2) + 'models/search?per_page=100'
            : provider === 'openrouter'
              ? base + '/key'
              : provider === 'huggingface'
                ? 'https://huggingface.co/api/whoami-v2'
                : provider === 'opencode'
                  ? 'https://opencode.ai/console/api/v1/models'
                  : base + '/models';
    const commit = accountAllowances.begin({ profile: name, provider, baseUrl: base, secret });
    try {
        const response = await request(url, {
            method: 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(8000),
            headers: nim
                ? {}
                : provider === 'gemini'
                  ? { 'x-goog-api-key': secret }
                  : { authorization: 'Bearer ' + secret },
        });
        const body = await readBoundedResponseJson(response, { maxBytes: 4194304 }).catch(() => null);
        if (tag !== profileTag(name, env)) return 'Perfil alterado durante a consulta. Repita /byok access.';
        if (chutes && response.status === 200) {
            if (!Array.isArray(body)) return 'HTTP 200 · formato de cotas inconclusivo.';
            const defaults = body.filter((x) => record(x) && x['is_default'] === true);
            const quota = defaults.length === 1 ? defaults[0]['quota'] : null;
            commit(200, null);
            return (
                'HTTP 200 · Chutes · cota padrão ' +
                (Number.isSafeInteger(quota) && quota >= 0 ? String(quota) : 'desconhecida') +
                ' · saldo por modelo não comprovado · sem seleção automática.'
            );
        }
        if (nim) {
            if (response.status !== 200 || !record(body) || !Array.isArray(body['data']))
                return 'HTTP ' + response.status + ' · catálogo NVIDIA inconclusivo · chave não avaliada.';
            const id = requestedModel ?? profile?.model;
            const listed =
                !!id && supportsTrialTarget(provider, id) && body['data'].some((x) => record(x) && x['id'] === id);
            const trial =
                listed &&
                allowTrial &&
                env['COPILOT_MODEL_GATEWAY_FREE_PROFILES']?.split(',').some((x) => x.trim() === name)
                    ? id
                    : null;
            commit(200, null, null, trial ?? null);
            return (
                'HTTP 200 · catálogo público NVIDIA · chave e saldo não avaliados · ' +
                (listed ? 'modelo listado' : 'alvo ausente ou incompatível · /byok rank ' + name) +
                (trial && profileAllowance(name, trial, env)?.trial
                    ? ' · uma tentativa manual em 60 s · /byok test ' + name + ' ' + trial
                    : '')
            );
        }
        // One explicit trial is a local attempt budget. The catalog never attests a balance.
        const catalog =
            workers && record(body) && body['success'] === true && Array.isArray(body['result'])
                ? body['result']
                : null;
        if (workers && response.status === 200 && !catalog) return 'HTTP 200 · catálogo Workers AI inconclusivo.';
        const listed = workersFreeCandidates.filter((id) => catalog?.some((x) => record(x) && x['name'] === id));
        const target = requestedModel
            ? listed.find((id) => id === requestedModel)
            : (listed.find((id) => id === profile?.model) ?? listed[0]);
        const trial =
            allowTrial &&
            response.status === 200 &&
            profile?.model &&
            env['COPILOT_MODEL_GATEWAY_FREE_PROFILES']
                ?.split(',')
                .map((x) => x.trim())
                .includes(name)
                ? workers
                    ? (target ?? null)
                    : provider === 'cerebras' &&
                        record(body) &&
                        Array.isArray(body['data']) &&
                        body['data'].some((x) => record(x) && x['id'] === profile.model)
                      ? profile.model
                      : null
                : null;

        if (response.status === 200 && (!record(body) || (provider === 'openrouter' && !record(body['data']))))
            return 'HTTP 200 · resposta inconclusiva.';
        commit(response.status, body, null, trial);
        const http = 'HTTP ' + response.status + ' · ';
        if (!response.ok) {
            const details = record(body) && record(body['error']) ? body['error']['details'] : null;
            const reasons = Array.isArray(details) ? details.map((x) => (record(x) ? x['reason'] : null)) : [];
            if (reasons.includes('API_KEY_SERVICE_BLOCKED'))
                return http + 'API bloqueada para a chave. Confira as restrições do projeto.';
            if (reasons.includes('API_KEY_INVALID')) return http + 'chave inválida. Gere outra no Google AI Studio.';
            if (record(body) && body['code'] === 'api_key_expired') return http + 'chave expirada.';
            if (response.status === 429) return http + 'limite atingido. Aguarde antes de repetir.';
            return (
                http +
                ([401, 403].includes(response.status)
                    ? 'acesso recusado. Confira credencial e escopo.'
                    : 'verificação inconclusiva.')
            );
        }
        if (!record(body)) return http + 'resposta inconclusiva.';
        const models = body['data'] ?? body['models'];
        if (provider === 'openrouter' && record(models)) {
            const verdict = profileAllowance(name, 'openrouter/free', env);
            const quota = parseFreeRequests(models['free_model_daily_requests']);
            return (
                http +
                'acesso à chave confirmado' +
                (models['is_free_tier'] === true ? ' · conta free' : '') +
                ' · ' +
                (verdict?.detail ?? (quota ? 'consulta substituída' : 'franquia diária desconhecida')) +
                ' · somente variantes gratuitas'
            );
        }
        if (provider === 'huggingface' && typeof body['name'] === 'string') return http + 'identidade confirmada.';
        if (catalog) {
            const found = catalog.some((x) => record(x) && x['name'] === profile?.model);
            return (
                http +
                'Workers AI · ' +
                (requestedModel
                    ? 'alvo ' + (listed.includes(requestedModel) ? 'listado' : 'ausente nesta página')
                    : 'padrão ' + (found ? 'listado' : 'ausente nesta página')) +
                ' · saldo de Neurons desconhecido · candidatos Free nesta página: ' +
                (listed.join(', ') || 'nenhum') +
                (trial && profileAllowance(name, trial, env)?.trial
                    ? ' · uma tentativa manual em 60 s · /byok test ' + name + ' ' + trial
                    : '')
            );
        }
        if (trial && profileAllowance(name, trial, env)?.trial)
            return (
                http +
                'modelo listado · plano Free declarado · saldo desconhecido · /byok test ' +
                name +
                ' em até 60 s'
            );
        if (provider === 'opencode' && Array.isArray(body['providers']))
            return http + 'acesso ao catálogo. Chat gratuito restrito ao cliente OpenCode.';
        if (!Array.isArray(models)) return http + 'formato de catálogo inconclusivo.';
        const found = models.some(
            (x) => record(x) && (x['id'] === profile?.model || x['name'] === 'models/' + profile?.model),
        );
        return (
            http +
            'acesso ao catálogo · modelo padrão ' +
            (found ? 'listado' : 'ausente nesta resposta') +
            (provider === 'mistral' ? ' · franquia Vibe não cobre uso da API. Confira o plano da API.' : '')
        );
    } catch {
        return 'Falha de transporte ou tempo esgotado. Credencial não avaliada.';
    }
}

/** A group identifies a shared quota, never authority to use another credential.
 * @param {Record<string,string|undefined>} [env]
 */
export function createProfileScopes(env = process.env) {
    /** @type {Record<string,unknown>} */
    let profiles = {};
    try {
        const value = JSON.parse(env['COPILOT_BYOK_PROFILES_JSON'] ?? '{}');
        if (record(value)) profiles = value;
    } catch {
        profiles = {};
    }
    const names = Object.keys(profiles);
    const now = Date.now();
    /** @type {Map<string,number>} */
    const declared = new Map();
    /** @type {Set<string>} */
    const invalid = new Set();
    let hasGroups = false;
    for (const name of names) {
        const raw = profiles[name];
        if (!record(raw) || !record(raw['metadata'])) continue;
        const meta = raw['metadata'];
        if (typeof meta['quotaGroup'] === 'string' && meta['quotaGroup'].trim()) hasGroups = true;
        const value = meta['credentialChangedAt'];
        if (value === undefined) continue;
        const at = typeof value === 'string' ? Date.parse(value) : NaN;
        if (
            at > 0 &&
            at <= now &&
            (new Date(at).toISOString() === value || new Date(at).toISOString().replace('.000Z', 'Z') === value)
        )
            declared.set(name, at);
        else invalid.add(name);
    }
    /** @type {Map<string,ReturnType<typeof identity>>} */
    const cache = new Map();
    /** @param {string} name */
    function identity(name) {
        const raw = profiles[name];
        if (!record(raw)) return null;
        try {
            const { profile, resolved } = resolveAccount(name, env);
            const group = record(raw['metadata']) ? raw['metadata']['quotaGroup'] : null;
            const secret = resolved['COPILOT_BYOK_API_KEY'] || resolved['COPILOT_BYOK_BEARER_TOKEN'];
            const base = resolved['COPILOT_BYOK_BASE_URL'];
            if (!profile?.providerId || !base || !secret) return null;
            return {
                provider: canonicalGatewayProviderId(profile.providerId),
                base,
                secret,
                singleAuth:
                    !resolved['COPILOT_BYOK_HEADERS_JSON'] &&
                    !(resolved['COPILOT_BYOK_API_KEY'] && resolved['COPILOT_BYOK_BEARER_TOKEN']),
                group: typeof group === 'string' ? group.trim() : '',
            };
        } catch {
            return null;
        }
    }
    /** @param {string} name */
    function get(name) {
        if (!cache.has(name)) cache.set(name, identity(name));
        return cache.get(name);
    }
    /** @param {string} a @param {string} b @param {boolean} quota */
    function same(a, b, quota) {
        if (a === b) return true;
        const x = get(a),
            y = get(b);
        return (
            !!x &&
            !!y &&
            x.provider === y.provider &&
            x.base === y.base &&
            (x.secret === y.secret || (quota && !!x.group && x.group === y.group))
        );
    }
    // An alias can connect two quota groups. Never propagate authentication through a quota link.
    /** @type {Map<string,Set<string>>} */
    const components = new Map();
    /** @param {string} a @param {string} b */
    function sameQuota(a, b) {
        if (same(a, b, true)) return true;
        if (!hasGroups) return false;
        if (!get(a) || !get(b)) return false;
        let members = components.get(a);
        if (!members) {
            members = new Set([a]);
            for (const peer of members) {
                components.set(peer, members);
                for (const name of names) {
                    if (!members.has(name) && same(peer, name, true)) members.add(name);
                }
            }
        }
        return members.has(b);
    }
    // Identify a configured quota group, never a key. A bare variable name cannot prove ownership.
    /** @type {Map<string,{name:string,id:string}|null>} */
    const bindings = new Map();
    /** @param {string} provider @param {string} ref @param {string} origin */
    function catalogOwner(provider, ref, origin) {
        const key = JSON.stringify([provider, ref, origin]);
        if (bindings.has(key)) return bindings.get(key);
        if (!resolveModelGatewayProviderSecretRefs(provider).allowedRefs.includes(ref) || !env[ref]) return null;
        // Alias variables may resolve to one credential. Compare only in memory at both ends.
        const matches = names.filter((name) => {
            if (invalid.has(name)) return false;
            const binding = get(name);
            return (
                binding?.singleAuth &&
                binding.provider === provider &&
                binding.secret === env[ref] &&
                URL.canParse(binding.base) &&
                new URL(binding.base).origin === origin
            );
        });
        const name = matches.sort()[0];
        const group = name && get(name)?.group;
        const result =
            name && matches.every((n) => get(n)?.group === group && get(n)?.base === get(name)?.base)
                ? {
                      name,
                      id: createHash('sha256')
                          .update(JSON.stringify([key, name, group, get(name)?.base]))
                          .digest('hex'),
                  }
                : null;
        bindings.set(key, result);
        return result;
    }
    return {
        names,
        /** @param {string} provider @param {string} ref @param {string} url */
        catalogBinding(provider, ref, url) {
            if (!URL.canParse(url)) return null;
            const origin = new URL(url).origin;
            return catalogOwner(canonicalGatewayProviderId(provider), ref, origin)?.id ?? null;
        },
        /** @param {string} name @param {string} provider @param {string} ref @param {string} id @param {number} at @param {boolean} quota */
        independentCatalogAccount(name, provider, ref, id, at, quota) {
            if (invalid.has(name)) return false;
            const target = get(name);
            if (!target?.singleAuth || target.provider !== provider || !URL.canParse(target.base)) return false;
            const owner = catalogOwner(provider, ref, new URL(target.base).origin);
            if (!owner || owner.id !== id || get(owner.name)?.base !== target.base) return false;
            const rotated = at < Math.max(declared.get(owner.name) ?? 0, rotations.get(env)?.get(owner.name) ?? 0);
            if (rotated) return !quota && name === owner.name;
            if (!quota) return !same(owner.name, name, false);
            return Boolean(target.group && get(owner.name)?.group) && !sameQuota(owner.name, name);
        },
        /** @param {string} name */
        invalidRotation: (name) => invalid.has(name),
        /** @param {string} name */
        changedAt: (name) => Math.max(declared.get(name) ?? 0, rotations.get(env)?.get(name) ?? 0),
        /** @param {string} a @param {string} b */
        sameQuota,
        /** @param {string} a @param {string} b */
        sameCredential: (a, b) => same(a, b, false),
    };
}

// Fingerprints are scoped to this process and never enter diagnostics or persistent health.
const bindingSalt = randomBytes(32);
/** @type {WeakMap<object,Map<string,number>>} */
const rotations = new WeakMap();
/** @param {Record<string,string|undefined>} resolved */
export function bindingTag(resolved) {
    const keys = [
        'COPILOT_MODEL_GATEWAY_PROVIDER_PROFILE',
        'COPILOT_MODEL_GATEWAY_PROVIDER_ID',
        'COPILOT_BYOK_BASE_URL',
        'COPILOT_BYOK_PROVIDER_TYPE',
        'COPILOT_BYOK_WIRE_API',
        'COPILOT_BYOK_API_KEY',
        'COPILOT_BYOK_BEARER_TOKEN',
        'COPILOT_BYOK_HEADERS_JSON',
    ];
    if (!keys.slice(5).some((k) => resolved[k])) return null;
    return createHmac('sha256', bindingSalt)
        .update(JSON.stringify(keys.map((k) => resolved[k] ?? null)))
        .digest('hex');
}
/** @param {string} name @param {Record<string,string|undefined>} [env] */
export function profileTag(name, env = process.env) {
    try {
        return bindingTag(resolveAccount(name, env).resolved);
    } catch {
        return null;
    }
}
/** Compare both sides of a synchronous reload without retaining either environment.
 * @param {Record<string,string|undefined>} [env] */
export function captureProfileReload(env = process.env) {
    const names = createProfileScopes(env).names;
    const before = new Map(names.map((n) => [n, profileTag(n, env)]));
    return (now = Date.now()) => {
        const changed = names.filter((n) => before.get(n) !== profileTag(n, env));
        const epochs = rotations.get(env) ?? new Map();
        for (const n of changed) {
            epochs.set(n, now);
            if (env === process.env) accountAllowances.clear(n);
        }
        rotations.set(env, epochs);
        return changed;
    };
}

/** One provider GET per distinct credential. Only the named single-profile command can enable a trial.
 * @param {string} anchor
 * @param {{peers?:boolean,apply?:boolean,modelId?:string,env?:Record<string,string|undefined>,request?:typeof fetch}} [options]
 */
export async function inspectGatewayAccounts(
    anchor,
    { peers = false, apply = false, modelId, env = process.env, request = fetch } = {},
) {
    const store = createModelGatewayEnvProfileStore({ env });
    const all = store.list();
    const first = all.find((p) => p.name === anchor);
    if (!first?.providerId) throw new Error('MODEL_GATEWAY_PROFILE_NOT_FOUND');
    const providerId = canonicalGatewayProviderId(first.providerId);
    if (modelId !== undefined && (peers || !supportsTrialTarget(providerId, modelId)))
        throw new Error('MODEL_GATEWAY_INVALID_ACCESS_MODEL');
    const scopes = createProfileScopes(env);
    const candidates = [
        first,
        ...(peers
            ? all.filter((p) => p.name !== anchor && canonicalGatewayProviderId(p.providerId) === providerId)
            : []),
    ];
    /** @type {{name:string,model:string|null,aliases:string[],tag:string|null}[]} */
    const groups = [];
    for (const p of candidates) {
        const existing = groups.find((g) => scopes.sameCredential(g.name, p.name));
        if (existing) {
            existing.aliases.push(p.name);
            continue;
        }
        groups.push({
            name: p.name,
            model: p.model,
            aliases: [],
            tag: profileTag(p.name, env),
        });
    }
    let calls = 0;
    const observations = [];
    for (const g of groups) {
        const shared = groups
            .filter((other) => other !== g && scopes.sameQuota(g.name, other.name))
            .map((other) => other.name);
        let statusCode = null;
        let attempted = false;
        let detail = null;
        if (apply) {
            if (!g.tag || profileTag(g.name, env) !== g.tag)
                detail = 'Credencial ausente ou alterada. Confira /byok env.';
            else if (calls >= 3) detail = 'Limite do lote. Consulte este perfil individualmente.';
            else {
                try {
                    detail = await checkProfileAccess(
                        g.name,
                        env,
                        async (url, init) => {
                            calls++;
                            attempted = true;
                            const response = await request(url, init);
                            statusCode = response.status;
                            return response;
                        },
                        !peers,
                        modelId,
                    );
                } catch {
                    detail = 'Falha local ao resolver perfil.';
                }
            }
        }
        observations.push({
            profileId: g.name,
            aliases: g.aliases,
            sharedQuotaWith: shared,
            attempted,
            statusCode,
            detail,
            model: g.model,
        });
    }
    const lookup = createAllowanceLookup(env);
    const entries = observations.map(({ model, ...row }) => {
        const observation = lookup(row.profileId, modelId ?? model ?? '');
        return {
            ...row,
            evidenceKind:
                providerId === 'nvidia-nim'
                    ? 'public_catalog'
                    : providerId === 'chutes'
                      ? 'account_quotas'
                      : 'account_access',
            requestedModel: modelId ?? null,
            manualTrialModel:
                !apply || peers || !row.attempted || row.statusCode !== 200
                    ? null
                    : ((providerId === 'cloudflare-workers-ai' ? workersFreeCandidates : [modelId ?? model]).find(
                          (id) => id && lookup(row.profileId, id)?.trial,
                      ) ?? null),
            blocked: observation?.blocked ?? null,
            scope: observation?.scope ?? null,
            limitDetail: observation?.detail ?? null,
        };
    });
    return { providerId, entries, calls, maxCalls: peers ? 3 : 1, inference: false };
}
