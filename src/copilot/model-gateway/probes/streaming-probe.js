// @ts-check
/**
 * Disposable BYOK streaming/delta probe.
 *
 * The chat probe validates that a model can answer. This probe validates whether the session path emits incremental
 * assistant deltas before/alongside the final assistant message, which is a separate UX-critical capability.
 *
 * @module copilot/model-gateway/probes/streaming-probe
 */

import { runConfiguredByokChatProbe } from './chat-probe.js';

const DEFAULT_STREAMING_PROBE_PROMPT =
    'Responda somente com o texto exato STREAM_A STREAM_B STREAM_C. Nao use ferramentas e nao explique.';

/**
 * @param {Awaited<ReturnType<typeof runConfiguredByokChatProbe>>} chatResult
 * @returns {'ok' | 'no-delta' | 'unavailable' | 'admission-blocked' | 'empty' | 'failed'}
 */
function classifyStreamingStatus(chatResult) {
    if (chatResult.status === 'canary-missing') return 'failed';
    if (chatResult.status !== 'ok') return chatResult.status;
    return chatResult.deltaCount > 0 && chatResult.deltaChars > 0 ? 'ok' : 'no-delta';
}

/**
 * @param {Parameters<typeof runConfiguredByokChatProbe>[0]} [options]
 */
export async function runConfiguredByokStreamingProbe(options = {}) {
    const chatResult = await runConfiguredByokChatProbe({
        ...options,
        prompt: options.prompt ?? DEFAULT_STREAMING_PROBE_PROMPT,
    });
    const transport = classifyStreamingStatus(chatResult);
    const canaryExpected = options.prompt === undefined;
    const canaryObserved =
        canaryExpected && /^STREAM_A[\s,]+STREAM_B[\s,]+STREAM_C[.!]?$/iu.test(chatResult.finalContent.trim());
    const status = transport === 'ok' && canaryExpected && !canaryObserved ? 'canary-missing' : transport;
    return {
        ...chatResult,
        ok: status === 'ok',
        status,
        canaryExpected,
        canaryObserved,
        streamingProved: status === 'ok',
        errors:
            status === 'no-delta'
                ? [...chatResult.errors, 'Probe respondeu, mas não emitiu assistant.message_delta.']
                : status === 'canary-missing'
                  ? [...chatResult.errors, 'Resposta sem os três segmentos de streaming esperados.']
                  : chatResult.errors,
    };
}
