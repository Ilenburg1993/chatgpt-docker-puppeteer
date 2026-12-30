// @ts-check
import { canonicalGatewayProviderId } from '../providers/endpoints/index.js';
/**
 * Pure runtime automation decisions for model-gateway routes.
 *
 * This module does not mutate env, does not call providers and does not touch the live SDK session. It only decides
 * what an automation adapter may do next.
 *
 * @module copilot/model-gateway/automation/decision
 */

/**
 * @param {unknown} value
 * @returns {Record<string, unknown> | null}
 */
function record(value) {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? /** @type {Record<string, unknown>} */ (value)
        : null;
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function text(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function textList(value) {
    return Array.isArray(value) ? value.map(text).filter((item) => item !== null) : [];
}

/**
 * @param {Record<string, unknown> | null | undefined} selected
 * @returns {string[]}
 */
function selectedPolicyTerms(selected) {
    const policy = record(selected?.['policy']);
    const terms = text(policy?.['terms']);
    return terms
        ? terms
              .split(/\s+/gu)
              .map(text)
              .filter((item) => item !== null)
        : [];
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @returns {Record<string, unknown> | null}
 */
function selectedRoute(route) {
    return record(route?.['selected']);
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @returns {string | null}
 */
function routeKey(route) {
    return text(route?.['selectedRouteKey']) ?? text(route?.['selected'] && record(route['selected'])?.['id']);
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @returns {string[]}
 */
function selectedRouteReasons(route) {
    const selected = selectedRoute(route);
    return [
        ...new Set([
            ...textList(route?.['reasons']),
            ...textList(selected?.['reasons']),
            ...selectedPolicyTerms(selected),
        ]),
    ];
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @returns {string | null}
 */
function selectedRouteConfidence(route) {
    const selected = selectedRoute(route);
    const verification = record(selected?.['verification']);
    const direct =
        text(verification?.['confidence']) ??
        text(selected?.['confidence']) ??
        text(route?.['confidence']) ??
        selectedRouteReasons(route)
            .map((reason) => reason.match(/^confidence:(?<value>.+)$/iu)?.groups?.['value'] ?? null)
            .find((value) => value !== null);
    return direct ?? null;
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @returns {{
 *     profile: string | null;
 *     preset: string | null;
 *     providerType: string | null;
 *     baseUrl: string | null;
 *     model: string | null;
 * }}
 */
function targetBoundary(route) {
    const selected = selectedRoute(route);
    const runtimeEnv = record(route?.['runtimeEnv']);
    return {
        profile:
            text(selected?.['providerProfile']) ?? text(runtimeEnv?.['profile']) ?? text(selected?.['byokProfile']),
        preset:
            text(runtimeEnv?.['providerId']) ?? text(selected?.['providerId']) ?? text(runtimeEnv?.['providerPreset']),
        providerType: text(selected?.['runtimeKind']) ?? text(selected?.['routeLayer']),
        baseUrl: text(selected?.['baseUrl']) ?? text(selected?.['openAICompatibleBaseUrl']),
        model: text(selected?.['selectorSyntax']) ?? text(selected?.['providerModel']) ?? text(selected?.['id']),
    };
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @returns {Record<string, unknown> | null}
 */
function liveRouteTarget(route) {
    const selected = selectedRoute(route);
    if (!selected) return null;
    const routing = record(selected['routing']) ?? {};
    const policy = record(selected['normalizedPolicy']) ?? {};
    const providerId = text(selected['providerId']);
    const providerModel = text(selected['providerModel']) ?? text(selected['selectorSyntax']);
    if (!providerId || !providerModel) return null;
    return {
        providerId,
        providerModel,
        selectorSyntax: text(selected['selectorSyntax']),
        baseUrl: text(selected['baseUrl']) ?? text(routing['baseUrl']) ?? text(policy['baseUrl']),
        openAICompatibleBaseUrl:
            text(selected['openAICompatibleBaseUrl']) ??
            text(routing['openAICompatibleBaseUrl']) ??
            text(policy['openAICompatibleBaseUrl']),
        wireApi: text(selected['wireApi']) ?? text(routing['wireApi']) ?? text(policy['wireApi']),
        providerProfile: targetBoundary(route).profile,
        routeProfile: text(route?.['profileId']) ?? text(selected['routeProfile']),
        selectedRouteKey: routeKey(route),
    };
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @param {string | null | undefined} fallbackProfile
 * @returns {{ routeProfile: string | null; providerId: string | null; providerModel: string | null }}
 */
function routeHealthIdentity(route, fallbackProfile) {
    const selected = selectedRoute(route);
    return {
        routeProfile:
            text(route?.['profileId']) ??
            text(selected?.['routeProfile']) ??
            text(selected?.['taskProfile']) ??
            text(fallbackProfile),
        providerId: text(selected?.['providerId']),
        providerModel:
            text(selected?.['providerModel']) ?? text(selected?.['selectorSyntax']) ?? text(selected?.['id']),
    };
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @param {string | null | undefined} routeProfile
 * @returns {string[]}
 */
function scopedRuntimeHealthClearCommands(route, routeProfile) {
    const identity = routeHealthIdentity(route, routeProfile);
    if (!identity.providerId || !identity.providerModel) return [];
    const profile = identity.routeProfile || 'repo_agent';
    return [
        `npm run model-gateway:runtime-health:clear -- --provider=${identity.providerId} --model=${identity.providerModel} --profile=${profile}`,
        `/byok health clear provider:${identity.providerId} model:${identity.providerModel} profile:${profile}`,
    ];
}

/**
 * @param {Record<string, unknown> | null | undefined} binding
 * @returns {{
 *     enabled: boolean;
 *     profile: string | null;
 *     preset: string | null;
 *     providerType: string | null;
 *     baseUrl: string | null;
 *     model: string | null;
 * }}
 */
function liveBoundary(binding) {
    return {
        enabled: binding?.['enabled'] === true,
        profile: text(binding?.['profile']),
        preset: text(binding?.['preset']),
        providerType: text(binding?.['providerType']),
        baseUrl: text(binding?.['baseUrl']),
        model: text(binding?.['model']),
    };
}

/**
 * @param {ReturnType<typeof targetBoundary>} target
 * @param {ReturnType<typeof liveBoundary>} live
 * @returns {boolean}
 */
function sameProviderBoundary(target, live) {
    if (!live.enabled) return false;
    if (target.profile && target.profile !== live.profile) return false;
    if (target.preset !== live.preset) return false;
    if (target.baseUrl && live.baseUrl && target.baseUrl !== live.baseUrl) return false;
    return true;
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @returns {string[]}
 */
function routeBlockers(route) {
    const reasons = textList(route?.['reasons']);
    const blockers = [];
    if (!route) blockers.push('runtime_selector_route_missing');
    if (route?.['status'] === 'blocked') blockers.push('runtime_selector_route_blocked');
    if (!selectedRoute(route)) blockers.push('selected_route_missing');
    for (const reason of reasons) {
        if (reason.startsWith('blocked:')) blockers.push(reason);
    }
    return [...new Set(blockers)];
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @param {object} options
 * @param {boolean} [options.allowLocalPrivate]
 * @returns {string[]}
 */
function policyBlockers(route, options) {
    const selected = selectedRoute(route);
    if (selected?.['localPrivate'] === true && options.allowLocalPrivate !== true) {
        return ['local_private_requires_explicit_opt_in'];
    }
    return [];
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @param {string | null} routeProfile
 * @param {string[]} blockers
 * @param {boolean} wait
 * @returns {string[]}
 */
function blockedRouteNextCommands(route, routeProfile, blockers, wait) {
    const healthClearCommands = scopedRuntimeHealthClearCommands(route, routeProfile);
    if (wait) {
        return [
            'npm run model-gateway:runtime-health:diff',
            ...healthClearCommands,
            'npm run model-gateway:runtime-selector -- --fail',
        ];
    }
    const profile = routeProfile || 'repo_agent';
    const needsRuntimeProofPlan = blockers.some((blocker) =>
        /selected_route_missing|runtime_selector_route_blocked|runtime_health|runtime_probe|runtime_proof|provider_health_cooldown/iu.test(
            blocker,
        ),
    );
    return [
        ...(needsRuntimeProofPlan
            ? [
                  `npm run model-gateway:auto:proof-plan -- --profile=${profile} --limit=12`,
                  `/byok auto proof-plan profile:${profile} 12`,
              ]
            : []),
        ...healthClearCommands,
        'npm run model-gateway:selection:audit -- --strict',
    ];
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @param {Record<string, unknown> | null | undefined} turnFailure
 * @returns {boolean}
 */
function routeMatchesTurnFailure(route, turnFailure) {
    if (!route || !turnFailure) return false;
    const selected = selectedRoute(route);
    const routeProfile =
        text(route?.['profileId']) ?? text(selected?.['routeProfile']) ?? text(selected?.['taskProfile']);
    const providerId = text(selected?.['providerId']);
    const providerModel =
        text(selected?.['providerModel']) ?? text(selected?.['selectorSyntax']) ?? text(selected?.['id']);
    const failedProfile = text(turnFailure?.['profile']) ?? text(turnFailure?.['routeProfile']);
    const failedProvider = text(turnFailure?.['provider']) ?? text(turnFailure?.['providerId']);
    const failedModel = text(turnFailure?.['model']) ?? text(turnFailure?.['providerModel']);
    if (failedProfile && routeProfile && failedProfile !== routeProfile) return false;
    if (
        !providerId ||
        !failedProvider ||
        canonicalGatewayProviderId(providerId) !== canonicalGatewayProviderId(failedProvider)
    )
        return false;
    const kind = text(turnFailure['failureKind']) ?? text(record(turnFailure['failure'])?.['kind']);
    const account = targetBoundary(route).profile;
    const failedAccount = text(turnFailure['accountProfile']);
    // Account-wide evidence cannot establish independent quota on another key.
    if (turnFailure['accountWide'] === true) return true;
    if (kind === 'auth') return !account || !failedAccount || account === failedAccount;
    return !!failedModel && (providerModel === failedModel || text(selected?.['selectorSyntax']) === failedModel);
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @param {Record<string, unknown> | null | undefined} turnFailure
 * @returns {string[]}
 */
function turnFailureBlockers(route, turnFailure) {
    if (!routeMatchesTurnFailure(route, turnFailure)) return [];
    const failureKind =
        text(turnFailure?.['failureKind']) ?? text(record(turnFailure?.['failure'])?.['kind']) ?? 'unknown_failure';
    return [`same_route_failed_this_turn:${failureKind}`];
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @returns {boolean}
 */
function shouldWaitForReset(route) {
    const reasons = textList(route?.['reasons']);
    const runtimeHealth = record(route?.['runtimeHealth']);
    const providerCooldown = record(route?.['providerCooldown']);
    return (
        reasons.some((reason) => reason.includes('rate-limit') || reason.includes('provider_health_cooldown')) ||
        text(runtimeHealth?.['reason']) === 'temporary_failure' ||
        providerCooldown?.['include'] === false
    );
}

/**
 * @param {Record<string, unknown> | null | undefined} route
 * @returns {{ active: boolean; reason: string | null; resetAt: string | null; retryAfterSeconds: number | null }}
 */
function routeCooldown(route) {
    const providerCooldown = record(route?.['providerCooldown']);
    const runtimeHealth = record(route?.['runtimeHealth']);
    const retryAfterSeconds =
        typeof providerCooldown?.['retryAfterSeconds'] === 'number' &&
        Number.isFinite(providerCooldown['retryAfterSeconds'])
            ? providerCooldown['retryAfterSeconds']
            : null;
    return {
        active: providerCooldown?.['include'] === false || shouldWaitForReset(route),
        reason: text(providerCooldown?.['reason']) ?? text(runtimeHealth?.['reason']),
        resetAt: text(providerCooldown?.['resetAt']) ?? text(runtimeHealth?.['resetAt']),
        retryAfterSeconds,
    };
}

/**
 * @param {string[]} blockers
 * @returns {'none'
 *     | 'quota_hard'
 *     | 'rate_limit_resettable'
 *     | 'auth_invalid'
 *     | 'model_unavailable'
 *     | 'local_private_policy'
 *     | 'new_session_policy'
 *     | 'route_blocked'}
 */
function blockerClass(blockers) {
    const textValue = blockers.join(' ').toLowerCase();
    if (!textValue) return 'none';
    if (/local_private/iu.test(textValue)) return 'local_private_policy';
    if (/new_session/iu.test(textValue)) return 'new_session_policy';
    if (/rate[_ -]?limit|cooldown|retry/iu.test(textValue)) return 'rate_limit_resettable';
    if (/quota|credit|balance|spending/iu.test(textValue)) return 'quota_hard';
    if (/\bauth\b|unauthori[sz]ed|forbidden|key_disabled|invalid[_ -]?key/iu.test(textValue)) return 'auth_invalid';
    if (/model[_ -]?unavailable|model-or-route|selected_route_missing|route_missing|not[_ -]?found/iu.test(textValue)) {
        return 'model_unavailable';
    }
    return 'route_blocked';
}

/**
 * @param {Record<string, unknown> | null | undefined} plan
 * @param {string | null | undefined} profileId
 * @returns {Record<string, unknown> | null}
 */
function chooseRoute(plan, profileId) {
    const routes = Array.isArray(plan?.['routes']) ? plan['routes'].map(record).filter((item) => item !== null) : [];
    const requested = text(profileId);
    return (
        routes.find((route) => text(route['profileId']) === requested) ??
        routes.find((route) => route['status'] === 'selected') ??
        routes[0] ??
        null
    );
}

/**
 * @param {Record<string, unknown>} route
 * @param {Record<string, unknown> | null | undefined} turnFailure
 * @returns {Record<string, unknown>}
 */
function routeWithPostTurnFallback(route, turnFailure) {
    if (!routeMatchesTurnFailure(route, turnFailure)) return route;
    const candidates = Array.isArray(route['candidateAlternatives'])
        ? route['candidateAlternatives'].map(record).filter((item) => item !== null)
        : [];
    const fallback = candidates.find((candidate) => {
        const selected = record(candidate['selected']);
        if (!selected) return false;
        return !routeMatchesTurnFailure(
            { ...route, selected, runtimeEnv: record(candidate['runtimeEnv']) },
            turnFailure,
        );
    });
    if (!fallback) return route;
    const selected = record(fallback['selected']);
    if (!selected) return route;
    const originalSelectedRouteKey = routeKey(route);
    return {
        ...route,
        selected,
        selectedRouteKey:
            text(fallback['selectedRouteKey']) ??
            text(selected['id']) ??
            [selected['providerId'], selected['providerModel']].join(':'),
        hasRuntimeProof: fallback['hasRuntimeProof'] === true,
        runtimeEnv: record(fallback['runtimeEnv']),
        reasons: ['post_turn_fallback_candidate', ...textList(fallback['reasons'])],
        fallbackFromSelectedRouteKey: originalSelectedRouteKey,
        fallbackReason:
            text(record(turnFailure)?.['failureKind']) ??
            text(record(record(turnFailure)?.['failure'])?.['kind']) ??
            'turn_failure',
    };
}

/**
 * @param {Record<string, unknown> | null | undefined} runtimeSelectorPlan
 * @param {string | null | undefined} [profileId]
 * @returns {{
 *     schema: 'model-gateway-runtime-automation-route';
 *     route: Record<string, unknown> | null;
 *     routeProfile: string | null;
 *     selectedRouteKey: string | null;
 *     selectedRouteReasons: string[];
 *     selectedRouteConfidence: string | null;
 *     blockers: string[];
 *     waitForReset: boolean;
 * }}
 */
export function selectModelGatewayRuntimeAutomationRoute(runtimeSelectorPlan, profileId) {
    const route = chooseRoute(record(runtimeSelectorPlan), profileId);
    const target = targetBoundary(route);
    return {
        schema: 'model-gateway-runtime-automation-route',
        route,
        routeProfile: text(route?.['profileId']) ?? target.profile,
        selectedRouteKey: routeKey(route),
        selectedRouteReasons: selectedRouteReasons(route),
        selectedRouteConfidence: selectedRouteConfidence(route),
        blockers: routeBlockers(route),
        waitForReset: shouldWaitForReset(route),
    };
}

/**
 * @param {object} input
 * @param {Record<string, unknown> | null | undefined} input.runtimeSelectorPlan
 * @param {string | null | undefined} [input.profileId]
 * @param {Record<string, unknown> | null | undefined} [input.liveByokBinding]
 * @param {string | null | undefined} [input.currentSessionId]
 * @param {object} [input.policy]
 * @param {boolean} [input.policy.allowLiveSetModel]
 * @param {boolean} [input.policy.allowNewSession]
 * @param {boolean} [input.policy.allowLocalPrivate]
 * @param {Record<string, unknown> | null | undefined} [input.turnFailure]
 * @returns {{
 *     schema: 'model-gateway-runtime-automation-decision';
 *     ok: boolean;
 *     status: 'ready' | 'blocked';
 *     action: 'keep_current' | 'apply_live_model' | 'apply_live_route' | 'wait_for_reset' | 'manual_intervention';
 *     selectedRouteKey: string | null;
 *     selectedRouteReasons: string[];
 *     selectedRouteConfidence: string | null;
 *     routeProfile: string | null;
 *     fallbackFromSelectedRouteKey: string | null;
 *     fallbackReason: string | null;
 *     canApplyLiveModel: boolean;
 *     canApplyLiveRoute: boolean;
 *     requiresProviderRebind: boolean;
 *     requiresNewSession: boolean;
 *     blockers: string[];
 *     currentBoundary: ReturnType<typeof liveBoundary>;
 *     targetBoundary: ReturnType<typeof targetBoundary>;
 *     targetRoute: ReturnType<typeof liveRouteTarget>;
 *     cooldown: ReturnType<typeof routeCooldown>;
 *     blockerClass: ReturnType<typeof blockerClass>;
 *     nonActionReason: string | null;
 *     nextCommands: string[];
 *     operatorSummary: string;
 * }}
 */
export function buildModelGatewayRuntimeAutomationDecision(input) {
    const automationRoute = selectModelGatewayRuntimeAutomationRoute(input.runtimeSelectorPlan, input.profileId);
    const route = automationRoute.route
        ? routeWithPostTurnFallback(automationRoute.route, input.turnFailure)
        : automationRoute.route;
    const target = targetBoundary(route);
    const targetRoute = liveRouteTarget(route);
    const current = liveBoundary(input.liveByokBinding);
    const cooldown = routeCooldown(route);
    const blockers = [
        ...automationRoute.blockers,
        ...policyBlockers(route, input.policy ?? {}),
        ...turnFailureBlockers(route, input.turnFailure),
    ];
    const currentBlockerClass = blockerClass(blockers);
    const selectedKey = routeKey(route) ?? automationRoute.selectedRouteKey;
    const routeProfile = automationRoute.routeProfile;
    const selectedReasons = selectedRouteReasons(route);
    const selectedConfidence = selectedRouteConfidence(route);
    const fallbackDecisionFields = {
        fallbackFromSelectedRouteKey: text(route?.['fallbackFromSelectedRouteKey']),
        fallbackReason: text(route?.['fallbackReason']),
    };
    if (blockers.length > 0) {
        const sameRouteFailure = blockers.find((blocker) => blocker.startsWith('same_route_failed_this_turn:')) ?? null;
        const wait =
            automationRoute.waitForReset ||
            (sameRouteFailure !== null && /rate|timeout|temporary|transient|retry/iu.test(sameRouteFailure));
        return {
            schema: 'model-gateway-runtime-automation-decision',
            ok: false,
            status: 'blocked',
            action: wait ? 'wait_for_reset' : 'manual_intervention',
            selectedRouteKey: selectedKey,
            selectedRouteReasons: selectedReasons,
            selectedRouteConfidence: selectedConfidence,
            routeProfile,
            ...fallbackDecisionFields,
            canApplyLiveModel: false,
            canApplyLiveRoute: false,
            requiresProviderRebind: false,
            requiresNewSession: false,
            blockers,
            currentBoundary: current,
            targetBoundary: target,
            targetRoute,
            cooldown,
            blockerClass: currentBlockerClass,
            nonActionReason:
                sameRouteFailure !== null
                    ? 'same_route_failed_this_turn'
                    : wait
                      ? 'route_wait_for_reset'
                      : 'route_blocked',
            nextCommands: blockedRouteNextCommands(route, routeProfile, blockers, wait),
            operatorSummary: wait
                ? 'Rota bloqueada por health/cooldown ou falha recente; aguarde reset ou escolha outra rota.'
                : sameRouteFailure !== null
                  ? 'Rota recem-falhou neste turno; automacao bloqueou repeticao imediata do mesmo provider/modelo.'
                  : `Automacao bloqueada: ${blockers.join(', ')}`,
        };
    }
    const sameBoundary = sameProviderBoundary(target, current);
    const modelAlreadyCurrent = sameBoundary && current.model === target.model;
    if (!text(input.currentSessionId)) {
        return {
            schema: 'model-gateway-runtime-automation-decision',
            ok: true,
            status: 'ready',
            action: 'manual_intervention',
            selectedRouteKey: selectedKey,
            selectedRouteReasons: selectedReasons,
            selectedRouteConfidence: selectedConfidence,
            routeProfile,
            ...fallbackDecisionFields,
            canApplyLiveModel: false,
            canApplyLiveRoute: false,
            requiresProviderRebind: false,
            requiresNewSession: false,
            blockers: ['live_session_unavailable'],
            currentBoundary: current,
            targetBoundary: target,
            targetRoute,
            cooldown,
            blockerClass: 'route_blocked',
            nonActionReason: 'live_session_unavailable',
            nextCommands: ['/session sdk status'],
            operatorSummary: 'Sem sessao viva; a automacao preserva o estado e nao cria outra sessao implicitamente.',
        };
    }
    if (modelAlreadyCurrent) {
        return {
            schema: 'model-gateway-runtime-automation-decision',
            ok: true,
            status: 'ready',
            action: 'keep_current',
            selectedRouteKey: selectedKey,
            selectedRouteReasons: selectedReasons,
            selectedRouteConfidence: selectedConfidence,
            routeProfile,
            ...fallbackDecisionFields,
            canApplyLiveModel: false,
            canApplyLiveRoute: false,
            requiresProviderRebind: false,
            requiresNewSession: false,
            blockers: [],
            currentBoundary: current,
            targetBoundary: target,
            targetRoute,
            cooldown,
            blockerClass: 'none',
            nonActionReason: 'already_aligned',
            nextCommands: ['continue_terminal_turn'],
            operatorSummary: 'Sessao viva ja esta alinhada com a rota selecionada.',
        };
    }
    if (sameBoundary && input.policy?.allowLiveSetModel === true) {
        return {
            schema: 'model-gateway-runtime-automation-decision',
            ok: true,
            status: 'ready',
            action: 'apply_live_model',
            selectedRouteKey: selectedKey,
            selectedRouteReasons: selectedReasons,
            selectedRouteConfidence: selectedConfidence,
            routeProfile,
            ...fallbackDecisionFields,
            canApplyLiveModel: true,
            canApplyLiveRoute: false,
            requiresProviderRebind: false,
            requiresNewSession: false,
            blockers: [],
            currentBoundary: current,
            targetBoundary: target,
            targetRoute,
            cooldown,
            blockerClass: 'none',
            nonActionReason: null,
            nextCommands: target.model ? [`/byok model ${target.model}`] : ['/byok auto apply'],
            operatorSummary: 'O modelo pode ser aplicado na sessao viva.',
        };
    }
    if (!sameBoundary && input.policy?.allowLiveSetModel === true) {
        return {
            schema: 'model-gateway-runtime-automation-decision',
            ok: true,
            status: 'ready',
            action: 'apply_live_route',
            selectedRouteKey: selectedKey,
            selectedRouteReasons: selectedReasons,
            selectedRouteConfidence: selectedConfidence,
            routeProfile,
            ...fallbackDecisionFields,
            canApplyLiveModel: false,
            canApplyLiveRoute: true,
            requiresProviderRebind: true,
            requiresNewSession: false,
            blockers: [],
            currentBoundary: current,
            targetBoundary: target,
            targetRoute,
            cooldown,
            blockerClass: 'none',
            nonActionReason: null,
            nextCommands: ['/byok auto status'],
            operatorSummary:
                'A rota cruza provider e requer rebind transacional na sessao viva; nova sessao nao e alternativa implicita.',
        };
    }
    return {
        schema: 'model-gateway-runtime-automation-decision',
        ok: false,
        status: 'blocked',
        action: 'manual_intervention',
        selectedRouteKey: selectedKey,
        selectedRouteReasons: selectedReasons,
        selectedRouteConfidence: selectedConfidence,
        routeProfile,
        ...fallbackDecisionFields,
        canApplyLiveModel: false,
        canApplyLiveRoute: false,
        requiresProviderRebind: !sameBoundary,
        requiresNewSession: false,
        blockers: ['live_set_model_policy_disabled'],
        currentBoundary: current,
        targetBoundary: target,
        targetRoute,
        cooldown,
        blockerClass: 'route_blocked',
        nonActionReason: 'live_set_model_policy_disabled',
        nextCommands: ['/byok auto status'],
        operatorSummary:
            'Troca na sessao viva esta desabilitada pela policy; nova sessao nao e inferida como alternativa.',
    };
}
