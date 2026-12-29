// @ts-check
import { readModelGatewayByokProfileSummaries } from '../../../model-gateway/profiles/env-profile-store.js';
import { canonicalGatewayProviderId } from '../../../model-gateway/providers/endpoints/index.js';

/**
 * A prepared route can be ahead of the last committed binding during a failed reattach.
 * Never take credentials or a replacement endpoint from that route.
 * @param {Pick<import('../../lifecycle/state/index.js').AliveAgentState, 'model' | 'byokSessionBinding'> | null} state
 * @param {Record<string,unknown> | null} route
 * @param {Record<string,string | undefined>} env
 * @returns {{model:string,route: Record<string,unknown> | null, unavailable:boolean}}
 */
export function resolveTerminalResumeModel(state, route, env) {
    const fallback = { model: 'auto', route: null, unavailable: true };
    const binding = state?.byokSessionBinding;
    if (!binding?.enabled) {
        if (route && route['providerId'] !== 'github-copilot-sdk') return fallback;
        return { model: state?.model?.trim() || 'auto', route: null, unavailable: false };
    }
    const ingress = route?.['bindingStrategy'] === 'ingress';
    const sdkModel = binding.model?.trim();
    const model = ingress && typeof route['providerModel'] === 'string' ? route['providerModel'].trim() : sdkModel;
    // Ingress exposes a stable local alias to the SDK. Never send that alias upstream.
    if (
        ingress &&
        (!sdkModel ||
            sdkModel !== (route['sdkVisibleModel'] ?? model) ||
            !binding.baseUrl?.includes('/v1/model-gateway-ingress/') ||
            (!route['baseUrl'] && !route['openAICompatibleBaseUrl']) ||
            (state?.model !== model && state?.model !== sdkModel))
    )
        return fallback;
    if (!ingress && binding.baseUrl?.includes('/v1/model-gateway-ingress/')) return fallback;
    if (!model || model === 'auto' || !binding.profile) return fallback;
    const profile = readModelGatewayByokProfileSummaries(env).find((p) => p.name === binding.profile);
    if (!profile?.ready || !profile.preset || !profile.baseUrl) return fallback;
    if (!ingress && (profile.baseUrl !== binding.baseUrl || profile.providerType !== binding.providerType))
        return fallback;
    if (
        route &&
        (canonicalGatewayProviderId(route['providerId']) !== canonicalGatewayProviderId(profile.preset) ||
            route['providerModel'] !== model ||
            (route['providerProfile'] && route['providerProfile'] !== profile.name) ||
            (route['baseUrl'] && route['baseUrl'] !== profile.baseUrl) ||
            (route['openAICompatibleBaseUrl'] && route['openAICompatibleBaseUrl'] !== profile.baseUrl))
    )
        return fallback;
    return {
        model,
        unavailable: false,
        route: {
            ...route,
            providerId: route?.['providerId'] ?? profile.preset,
            providerModel: model,
            providerProfile: profile.name,
            baseUrl: profile.baseUrl,
            openAICompatibleBaseUrl: profile.baseUrl,
        },
    };
}
