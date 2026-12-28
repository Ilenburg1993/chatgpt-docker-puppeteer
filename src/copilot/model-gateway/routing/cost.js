// @ts-check
/** @param {Record<string,string|undefined>} [env] */
export function freeSelectionOnly(env = process.env) {
    return env['COPILOT_MODEL_GATEWAY_COST_POLICY'] !== 'allow-metered';
}

/** Price is independent of authentication and availability.
 * @param {Record<string,unknown>} model
 * @returns {boolean|null}
 */
export function routeIsFree(model) {
    const pricing = model['pricing'];
    const prices =
        pricing && typeof pricing === 'object'
            ? Object.entries(pricing).filter(([key, value]) => /usd/iu.test(key) && value != null)
            : [];
    if (prices.some(([, value]) => typeof value === 'number' && value > 0)) return false;
    if (prices.some(([, value]) => value !== 0)) return null;
    const p = Object.fromEntries(prices);
    if (p['inputUsdPerMillion'] === 0 && p['outputUsdPerMillion'] === 0) return true;
    if (prices.length) return null;
    const routing = model['routing'];
    if (routing && typeof routing === 'object' && 'tier' in routing && routing.tier === 'free') return true;
    const provider = model['providerId'];
    const id = model['providerModel'];
    if ((provider === 'kilo-code' || provider === 'kilo') && id === 'kilo-auto/free') return true;
    if (provider === 'openrouter' && typeof id === 'string' && (id === 'openrouter/free' || id.endsWith(':free')))
        return true;
    return null;
}
