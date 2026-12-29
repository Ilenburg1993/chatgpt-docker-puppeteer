// @ts-check
/**
 * Disposable BYOK chat probe.
 *
 * The terminal still renders and records the result, but the probe contract now lives in model-gateway so future
 * routing/health code can reuse the same semantics without depending on terminal commands.
 *
 * @module copilot/model-gateway/probes/chat-probe
 */

import {
    createPermissionHandler,
    readConfiguredByokState,
    resolveConfiguredByokSessionOverrides,
} from '#copilot/sdk/session';
import { evaluateModelGatewayProbeAdmission } from './admission.js';
import { DEFAULT_MODEL_GATEWAY_PROBE_SESSION_RUNTIME } from './session-runtime.js';

/** @typedef {import('../health/provider-failure.js').ByokProviderFailure} ByokProviderFailure */

const CHAT_PROBE_CANARY = 'BYOK_PROBE_OK';
const DEFAULT_CHAT_PROBE_PROMPT =
    'Responda somente com o texto BYOK_PROBE_OK. Nao use ferramentas, nao peca mais contexto e nao explique.';

/**
 * @param {string} value
 * @returns {string}
 */
function normalizeProbeContent(value) {
    return value.replace(/\s+/gu, ' ').trim();
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function normalizeTimeoutMs(value) {
    return typeof value === 'number' && Number.isFinite(value)
        ? Math.max(5_000, Math.min(120_000, Math.round(value)))
        : 45_000;
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}

/**
 * @param {unknown} value
 * @returns {ByokProviderFailure | null}
 */
function defaultFailureClassifier(value) {
    void value;
    return null;
}

/**
 * @param {ReturnType<typeof readConfiguredByokState>['summary']} summary
 * @param {'chat' | 'agent'} mode
 * @param {string} prompt
 * @returns {{ shouldBlock: boolean; label: string }}
 */
function defaultAdmission(summary, mode, prompt) {
    return evaluateModelGatewayProbeAdmission(summary, mode, prompt);
}

/**
 * @param {{
 *     env?: Record<string, string | undefined>;
 *     model?: string | null;
 *     timeoutMs?: number;
 *     prompt?: string;
 *     attachments?: NonNullable<import('@microsoft/copilot-sdk').MessageOptions['attachments']>;
 *     deps?: {
 *         readConfiguredByokState?: typeof readConfiguredByokState;
 *         resolveConfiguredByokSessionOverrides?: typeof resolveConfiguredByokSessionOverrides;
 *         sessionRuntime?: import('./session-runtime.js').ModelGatewayProbeSessionRuntime;
 *         createPermissionHandler?: typeof createPermissionHandler;
 *         evaluateAdmission?: typeof defaultAdmission;
 *         classifyProviderFailure?: typeof defaultFailureClassifier;
 *     };
 * }} [options]
 * @returns {Promise<{
 *     ok: boolean;
 *     status: 'ok' | 'unavailable' | 'admission-blocked' | 'empty' | 'canary-missing' | 'failed';
 *     providerAttempted: boolean;
 *     elapsedMs: number;
 *     model: string | null;
 *     profile: string | null;
 *     preset: string | null;
 *     providerType: string | null;
 *     deltaCount: number;
 *     deltaChars: number;
 *     finalChars: number;
 *     finalContent: string;
 *     canaryExpected: boolean;
 *     canaryObserved: boolean;
 *     observedFinalEvent: boolean;
 *     sessionId: string | null;
 *     errors: string[];
 *     warnings: string[];
 *     providerFailure?: ReturnType<typeof defaultFailureClassifier>;
 * }>}
 */
export async function runConfiguredByokChatProbe(options = {}) {
    const deps = options.deps ?? {};
    const readState = deps.readConfiguredByokState ?? readConfiguredByokState;
    const resolveOverrides = deps.resolveConfiguredByokSessionOverrides ?? resolveConfiguredByokSessionOverrides;
    const sessionRuntime = deps.sessionRuntime ?? DEFAULT_MODEL_GATEWAY_PROBE_SESSION_RUNTIME;
    const makePermissionHandler = deps.createPermissionHandler ?? createPermissionHandler;
    const evaluateAdmission = deps.evaluateAdmission ?? defaultAdmission;
    const classifyFailure = deps.classifyProviderFailure ?? defaultFailureClassifier;
    const env = options.env ?? process.env;
    const startedAt = Date.now();
    const byokState = readState(env);
    if (!byokState.enabled || !byokState.ready || !byokState.provider || !byokState.model) {
        return {
            ok: false,
            status: 'unavailable',
            providerAttempted: false,
            elapsedMs: Date.now() - startedAt,
            model: byokState.model ?? byokState.summary.model ?? null,
            profile: byokState.summary.profile ?? null,
            preset: byokState.summary.preset ?? null,
            providerType: byokState.summary.providerType ?? null,
            deltaCount: 0,
            deltaChars: 0,
            finalChars: 0,
            finalContent: '',
            canaryExpected: false,
            canaryObserved: false,
            observedFinalEvent: false,
            sessionId: null,
            errors: byokState.errors.length > 0 ? [...byokState.errors] : ['BYOK não está ativo/pronto para probe.'],
            warnings: [...byokState.warnings],
            providerFailure: null,
        };
    }
    const byok = resolveOverrides(env, options.model ?? undefined);
    const provider = byok.provider ?? byokState.provider;
    const model = byok.model ?? byokState.model;
    if (!provider || !model) {
        throw new Error('[model-gateway/chat-probe] Provider/modelo BYOK desapareceram durante a resolução do probe.');
    }

    const baseResult = {
        model: model ?? byok.summary.model ?? null,
        profile: byok.summary.profile ?? null,
        preset: byok.summary.preset ?? null,
        providerType: byok.summary.providerType ?? null,
        warnings: [...byok.summary.warnings],
    };
    const timeoutMs = normalizeTimeoutMs(options.timeoutMs);
    const prompt = options.prompt ?? DEFAULT_CHAT_PROBE_PROMPT;
    const admission = evaluateAdmission(byok.summary, 'chat', prompt);
    if (admission.shouldBlock) {
        return {
            ok: false,
            status: 'admission-blocked',
            providerAttempted: false,
            elapsedMs: Date.now() - startedAt,
            ...baseResult,
            deltaCount: 0,
            deltaChars: 0,
            finalChars: 0,
            finalContent: '',
            canaryExpected: false,
            canaryObserved: false,
            observedFinalEvent: false,
            sessionId: null,
            errors: [admission.label],
            providerFailure: null,
        };
    }

    let deltaCount = 0;
    let deltaChars = 0;
    let finalContent = '';
    let observedFinalEvent = false;
    let sessionId = null;
    let providerAttempted = false;
    /** @type {string[]} */
    const errors = [];
    /** @type {ReturnType<typeof defaultFailureClassifier>} */
    let providerFailure = null;

    try {
        await sessionRuntime.withSession(
            {
                model,
                provider,
                ...(byok.modelCapabilities ? { modelCapabilities: byok.modelCapabilities } : {}),
                streaming: true,
                enableConfigDiscovery: false,
                includeSubAgentStreamingEvents: false,
                systemMessage: false,
                availableTools: [],
                onPermissionRequest: makePermissionHandler({ defaultDecision: 'deny' }),
            },
            async ({ session, sessionId: temporarySessionId }) => {
                sessionId = temporarySessionId;
                const unsubscribe = sessionRuntime.subscribe(session, {
                    'assistant.message_delta': (event) => {
                        const delta = typeof event?.data?.deltaContent === 'string' ? event.data.deltaContent : '';
                        if (!delta) return;
                        deltaCount += 1;
                        deltaChars += delta.length;
                    },
                    'assistant.message': (event) => {
                        const content = typeof event?.data?.content === 'string' ? event.data.content : '';
                        if (!content) return;
                        observedFinalEvent = true;
                        finalContent = content;
                    },
                    'session.error': (event) => {
                        const message =
                            typeof event?.data?.message === 'string'
                                ? event.data.message
                                : typeof event?.data?.error === 'string'
                                  ? event.data.error
                                  : null;
                        if (message) {
                            errors.push(message);
                            if (providerAttempted) providerFailure ??= classifyFailure(message);
                        }
                    },
                });
                try {
                    const payload = {
                        prompt,
                        ...(options.attachments ? { attachments: options.attachments } : {}),
                    };
                    let reply;
                    try {
                        providerAttempted = true;
                        reply = await sessionRuntime.sendAndWait(session, payload, timeoutMs);
                    } catch (error) {
                        try {
                            await sessionRuntime.abort(session);
                        } catch {
                            // Best-effort abort: the original provider/SDK failure remains the probe result.
                        }
                        throw error;
                    }
                    const content = typeof reply?.data?.content === 'string' ? reply.data.content : '';
                    if (content) finalContent = content;
                } finally {
                    unsubscribe();
                }
            },
        );
    } catch (error) {
        errors.push(errorMessage(error));
        if (providerAttempted) providerFailure ??= classifyFailure(error);
        return {
            ok: false,
            status: 'failed',
            providerAttempted,
            elapsedMs: Date.now() - startedAt,
            ...baseResult,
            deltaCount,
            deltaChars,
            finalChars: finalContent.length,
            finalContent,
            canaryExpected: options.prompt === undefined,
            canaryObserved: false,
            observedFinalEvent,
            sessionId,
            errors,
            providerFailure,
        };
    }

    const finalChars = finalContent.length;
    const canaryExpected = options.prompt === undefined;
    const canaryObserved = canaryExpected && normalizeProbeContent(finalContent).toUpperCase() === CHAT_PROBE_CANARY;
    const hasOutput = finalChars > 0 || deltaChars > 0;
    const ok = canaryExpected ? hasOutput && canaryObserved : hasOutput;
    /** @type {string[]} */
    const resultErrors = [...errors];
    if (!hasOutput) resultErrors.push('Probe concluiu sem delta nem mensagem final.');
    if (canaryExpected && hasOutput && !canaryObserved) {
        resultErrors.push(`Probe concluiu sem o canário obrigatório ${CHAT_PROBE_CANARY}.`);
    }
    return {
        ok,
        status: ok ? 'ok' : canaryExpected && hasOutput ? 'canary-missing' : 'empty',
        providerAttempted,
        elapsedMs: Date.now() - startedAt,
        ...baseResult,
        deltaCount,
        deltaChars,
        finalChars,
        finalContent,
        canaryExpected,
        canaryObserved,
        observedFinalEvent,
        sessionId,
        errors: ok ? errors : resultErrors,
        providerFailure,
    };
}
