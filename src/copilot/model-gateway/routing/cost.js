// @ts-check
/** @param {Record<string,string|undefined>} [env] */
export function freeSelectionOnly(env = process.env) {
    return env['COPILOT_MODEL_GATEWAY_COST_POLICY'] !== 'allow-metered';
}

/** @param {Record<string,unknown>} model */
export function explainRouteCost(model) {
    const provider = model['providerId'];
    const id = model['providerModel'];
    const pricing = model['pricing'];
    const prices =
        pricing && typeof pricing === 'object'
            ? Object.entries(pricing).filter(([key, value]) => /usd/iu.test(key) && value != null)
            : [];
    const fee = prices.find(([, value]) => typeof value === 'number' && Number.isFinite(value) && value > 0);
    if (fee) return { free: false, reason: 'tarifa positiva em pricing.' + fee[0] + ' = ' + String(fee[1]) };
    if (pricing && typeof pricing === 'object' && 'unverified' in pricing && pricing.unverified === true)
        return { free: null, reason: 'tarifa não verificada no catálogo' };
    const invalid = prices.find(([, value]) => value !== 0);
    if (invalid) return { free: null, reason: 'valor inválido em pricing.' + invalid[0] };
    if (pricing && typeof pricing === 'object' && 'currency' in pricing && pricing.currency !== 'USD')
        return { free: null, reason: 'moeda diferente de USD' };
    // Console free-tier chat requires the OpenCode client. A zero price alone cannot authorize SDK traffic.
    if (provider === 'opencode') return { free: null, reason: 'chat gratuito restrito ao cliente OpenCode' };
    const p = Object.fromEntries(prices);
    if (p['inputUsdPerMillion'] === 0 && p['outputUsdPerMillion'] === 0)
        return { free: true, reason: 'pricing.inputUsdPerMillion e outputUsdPerMillion = 0' };
    if (prices.length) return { free: null, reason: 'preço incompleto de entrada ou saída' };
    const routing = model['routing'];
    if (routing && typeof routing === 'object' && 'tier' in routing && routing.tier === 'free')
        return { free: true, reason: 'routing.tier = free' };
    if ((provider === 'kilo-code' || provider === 'kilo' || provider === 'kilo-gateway') && id === 'kilo-auto/free')
        return { free: true, reason: 'pool oficial kilo-auto/free' };
    if (provider === 'openrouter' && typeof id === 'string' && (id === 'openrouter/free' || /^[^\s:]+:free$/u.test(id)))
        return { free: true, reason: 'pool ou variante gratuita OpenRouter' };
    return { free: null, reason: 'sem evidência de preço zero para este modelo' };
}

/** @param {Record<string,unknown>} model
 * @returns {boolean|null}
 */
export function routeIsFree(model) {
    return explainRouteCost(model).free;
}
