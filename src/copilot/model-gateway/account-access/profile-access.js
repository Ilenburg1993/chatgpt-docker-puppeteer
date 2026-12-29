// @ts-check
import { readBoundedResponseJson } from '#copilot/infra/public/platform/http-response';
import { createModelGatewayEnvProfileStore } from '../profiles/env-profile-store.js';

// Only fixed, provider-owned endpoints that require authentication. A public /models is not a credential check.
const checks = new Map([
    ['groq', 'https://api.groq.com/openai/v1'],
    ['cerebras', 'https://api.cerebras.ai/v1'],
    ['mistral', 'https://api.mistral.ai/v1'],
    ['gemini', 'https://generativelanguage.googleapis.com/v1beta'],
    ['zai', 'https://api.z.ai/api/paas/v4'],
    ['openrouter', 'https://openrouter.ai/api/v1'],
    ['huggingface', 'https://router.huggingface.co/v1'],
    ['opencode', 'https://opencode.ai/zen/v1'],
]);

/** @param {unknown} x @returns {x is Record<string,unknown>} */
function record(x) {
    return x !== null && typeof x === 'object' && !Array.isArray(x);
}

/** Validate one named profile, without inference, persistence, redirects or raw provider output.
 * @param {string} name
 * @param {Record<string,string|undefined>} [env]
 * @param {typeof fetch} [request]
 */
export async function checkProfileAccess(name, env = process.env, request = fetch) {
    /** @type {Record<string,string|undefined>} */
    const local = { ...env, COPILOT_BYOK_PROFILE: name };
    for (const key of [
        'COPILOT_BYOK_API_KEY',
        'COPILOT_BYOK_BEARER_TOKEN',
        'COPILOT_BYOK_HEADERS_JSON',
        'COPILOT_BYOK_BASE_URL',
        'COPILOT_BYOK_MODEL',
        'COPILOT_MODEL_GATEWAY_PROVIDER_ID',
    ])
        delete local[key];
    const { profile, env: resolved } = createModelGatewayEnvProfileStore({ env: local }).materializeActiveEnv({
        preserveGatewayRoute: false,
    });
    const provider = profile?.providerId ?? '';
    const base = checks.get(provider);
    if (!base || resolved['COPILOT_BYOK_BASE_URL'] !== base)
        return 'Sem verificação autenticada para este endpoint. Nenhuma chamada enviada.';
    const secret = resolved['COPILOT_BYOK_API_KEY'] || resolved['COPILOT_BYOK_BEARER_TOKEN'];
    if (!secret) return 'Falta credencial própria do perfil. Confira /byok env.';
    const url =
        provider === 'openrouter'
            ? base + '/key'
            : provider === 'huggingface'
              ? 'https://huggingface.co/api/whoami-v2'
              : provider === 'opencode'
                ? 'https://opencode.ai/console/api/v1/models'
                : base + '/models';
    try {
        const response = await request(url, {
            method: 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(8000),
            headers: provider === 'gemini' ? { 'x-goog-api-key': secret } : { authorization: 'Bearer ' + secret },
        });
        const body = await readBoundedResponseJson(response, { maxBytes: 4194304 }).catch(() => null);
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
        if (provider === 'openrouter' && record(models))
            return http + 'acesso à chave confirmado' + (models['is_free_tier'] === true ? ' · conta free' : '');
        if (provider === 'huggingface' && typeof body['name'] === 'string') return http + 'identidade confirmada.';
        if (provider === 'opencode' && Array.isArray(body['providers']))
            return http + 'acesso ao catálogo. Chat gratuito restrito ao cliente OpenCode.';
        if (!Array.isArray(models)) return http + 'formato de catálogo inconclusivo.';
        const found = models.some(
            (x) => record(x) && (x['id'] === profile?.model || x['name'] === 'models/' + profile?.model),
        );
        return http + 'acesso ao catálogo · modelo padrão ' + (found ? 'listado' : 'ausente nesta resposta');
    } catch {
        return 'Falha de transporte ou tempo esgotado. Credencial não avaliada.';
    }
}
