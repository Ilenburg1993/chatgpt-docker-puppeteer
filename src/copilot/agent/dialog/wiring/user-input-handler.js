// @ts-check
/**
 * src/copilot/agent/dialog/wiring/user-input-handler.js
 *
 * Handlers de input do usuário extraídos do AlwaysAliveAgent.
 *
 * Recebem callbacks via `ctx` para evitar dependência de campos privados.
 *
 * @module copilot/agent/dialog/user-input-handler
 * @see EventBus
 */

import { EMITTER_QUESTION_ANSWER_REJECTED } from '#copilot/events';
import { DialogProtocol } from '#copilot/dialog';
import { EMITTER_QUESTION_PENDING } from '#copilot/events';
import { toError } from '#copilot/infra/public/platform/error';
import { persistAgentRuntimePendingQuestionState } from '../../facades/agent-runtime-state.js';
import { log } from '../../ports/logging/index.js';
import { resolveAgentUserInputAllowFreeform } from '../../ports/user-input-policy-port.js';

const REPLY_PROTOCOL_CONTINUE =
    'CONTINUE_DIALOG_LOOP: resposta entregue ao usuario; chame ask_user("READY: aguardando próxima mensagem") agora.';

/**
 * @typedef {import('../../types.js').PendingQuestion} PendingQuestion
 *
 * @typedef {import('../../types.js').PendingQuestionKind} PendingQuestionKind
 */

/**
 * Callbacks injetados pelo AlwaysAliveAgent para operações que dependem de estado privado.
 *
 * @typedef {Object} UserInputContext
 * @property {() => boolean} isDialogLoopActive - true se dialog loop está ativo
 * @property {(question: string) => boolean} [shouldHandleProtocolInput] - permite tratar READY/REPLY/STOPPED como
 *   protocolo mesmo durante recovery, quando o loop ainda esta anexado mas o flag `active` ficou defasado
 * @property {(input: { question: string }) => void} handleProtocolInput - DLM.handleProtocolInput
 * @property {(status: import('../../types.js').AgentStatus) => void} setStatus - #setStatus
 * @property {(pq: PendingQuestion | null) => void} setPendingQuestion - #pendingQuestion setter
 * @property {(task: Promise<unknown>, meta?: { label?: string; description?: string }) => Promise<void>} [trackBackgroundTask]
 *   - Tracker opcional para writes fire-and-forget
 *
 * @property {(event: string, payload?: unknown) => boolean} emit — EventEmitter.emit
 */

/**
 * @param {UserInputContext} ctx
 * @param {Promise<unknown>} task
 * @param {{ label?: string; description?: string }} meta
 * @returns {void}
 */
function trackBackgroundTask(ctx, task, meta) {
    if (typeof ctx.trackBackgroundTask === 'function') {
        void ctx.trackBackgroundTask(task, meta);
        return;
    }
    void task.catch((error) =>
        log('WARN', `[AlwaysAlive] Background task ${meta.label ?? 'unknown'} falhou: ${toError(error).message}`),
    );
}

/**
 * Persiste snapshot parcial do user-input usando a policy canônica do `agent`.
 *
 * @param {UserInputContext} ctx
 * @param {{
 *     question: string;
 *     meta: import('../../types.js').PendingQuestionMeta;
 *     askedAt: number;
 * }} data
 * @param {{ label?: string; description?: string }} meta
 * @returns {void}
 */
function trackPersistedUserInputState(ctx, data, meta) {
    const task = persistAgentRuntimePendingQuestionState(
        data,
        meta.label !== undefined ? { label: meta.label } : {},
    ).then((result) => {
        if (!result.ok) {
            throw result.error;
        }
        return undefined;
    });
    trackBackgroundTask(ctx, task, meta);
}

/**
 * @param {PendingQuestionKind} kind
 * @returns {boolean}
 */
function shouldPersistPendingQuestion(kind) {
    return kind === 'question' || kind === 'ready';
}

/**
 * @param {{
 *     kind: PendingQuestionKind;
 *     askedAt: number;
 *     allowFreeform: boolean;
 *     choices?: string[];
 * }} input
 * @returns {import('../../types.js').PendingQuestionMeta}
 */
function buildPendingQuestionMeta({ kind, askedAt, allowFreeform, choices }) {
    return {
        kind,
        askedAt,
        allowFreeform,
        protocolControlled: kind !== 'question',
        ...(choices !== undefined ? { choices } : {}),
    };
}

/**
 * Normaliza a resposta humana para o contrato `UserInputResponse` do SDK.
 *
 * O SDK distingue uma resposta digitada livremente (`wasFreeform=true`) de uma escolha selecionada
 * (`wasFreeform=false`). Para UX de terminal, também aceitamos índices 1-based como atalho para `choices`.
 *
 * @param {string} rawAnswer
 * @param {string[] | undefined} choices
 * @param {boolean} allowFreeform
 * @returns {{ ok: true; answer: string; wasFreeform: boolean } | { ok: false; answer: string; wasFreeform: true }}
 */
function normalizeUserInputAnswer(rawAnswer, choices, allowFreeform) {
    const answer = rawAnswer.trim();
    const effectiveAllowFreeform = resolveAgentUserInputAllowFreeform(allowFreeform);
    if (Array.isArray(choices) && choices.length > 0) {
        const numericIndex = Number(answer);
        if (Number.isInteger(numericIndex) && numericIndex >= 1 && numericIndex <= choices.length) {
            return { ok: true, answer: choices[numericIndex - 1] ?? answer, wasFreeform: false };
        }
        if (choices.includes(answer)) {
            return { ok: true, answer, wasFreeform: false };
        }
        const normalizedAnswer = answer.toLocaleLowerCase();
        const normalizedMatches = choices.filter((choice) => choice.toLocaleLowerCase() === normalizedAnswer);
        if (normalizedMatches.length === 1) {
            return { ok: true, answer: normalizedMatches[0] ?? answer, wasFreeform: false };
        }
    }
    return effectiveAllowFreeform ? { ok: true, answer, wasFreeform: true } : { ok: false, answer, wasFreeform: true };
}

/**
 * Handler principal chamado pelo SDK quando o modelo usa `ask_user`.
 *
 * Delega para o handler especializado conforme o modo ativo:
 *
 * - Dialog loop ativo → intercepta protocolo READY/REPLY/STOPPED via DLM
 * - Caso contrário → suspende até `answerPendingQuestion()` via API HTTP
 *
 * @param {{ question: string; choices?: string[]; allowFreeform: boolean }} input
 * @param {UserInputContext} ctx
 * @returns {Promise<{ answer: string; wasFreeform: boolean }>}
 */
export async function handleUserInputRequest({ question, choices, allowFreeform }, ctx) {
    const kind = DialogProtocol.classify(question);
    log(kind === 'question' ? 'INFO' : 'DEBUG', `[AlwaysAlive] Modelo tem pergunta: "${question.slice(0, 120)}"`);

    const shouldHandleProtocol =
        typeof ctx.shouldHandleProtocolInput === 'function'
            ? ctx.shouldHandleProtocolInput(question)
            : ctx.isDialogLoopActive();

    if (shouldHandleProtocol) {
        return handleDialogLoopInput({ question, ...(choices !== undefined && { choices }), allowFreeform }, ctx);
    }
    return handleInteractiveQuestion({ question, ...(choices !== undefined && { choices }), allowFreeform }, ctx);
}

/**
 * Handler de protocolo no modo dialog loop.
 *
 * Propaga a classificação READY/REPLY/STOPPED ao DialogLoopManager e suspende a execução aguardando
 * `answerPendingQuestion()`.
 *
 * F44.3 (BUG-SD-004) fix: para mensagens de protocolo (READY/REPLY), pula a persistência de `pendingQuestion` para
 * evitar I/O desnecessário em cada turno do dialog loop.
 *
 * @param {{ question: string; choices?: string[]; allowFreeform: boolean }} input
 * @param {UserInputContext} ctx
 * @returns {Promise<{ answer: string; wasFreeform: boolean }>}
 */
function handleDialogLoopInput({ question, choices, allowFreeform }, ctx) {
    const kind = DialogProtocol.classify(question);
    ctx.handleProtocolInput({ question });

    if (kind === 'reply') {
        return Promise.resolve({ answer: REPLY_PROTOCOL_CONTINUE, wasFreeform: false });
    }

    if (kind === 'stopped') {
        return Promise.resolve({ answer: '', wasFreeform: false });
    }

    return handleInteractiveQuestion({ question, ...(choices !== undefined && { choices }), allowFreeform, kind }, ctx);
}

/**
 * Handler para pergunta interativa normal (fora do dialog loop).
 *
 * Suspende a execução até que `answerPendingQuestion()` seja chamado via API HTTP. Define `status='waiting_for_input'`
 * e persiste a pergunta no estado para recovery.
 *
 * @param {{ question: string; choices?: string[]; allowFreeform: boolean; kind?: PendingQuestionKind }} input
 * @param {UserInputContext} ctx
 * @returns {Promise<{ answer: string; wasFreeform: boolean }>}
 */
function handleInteractiveQuestion({ question, choices, allowFreeform, kind = 'question' }, ctx) {
    ctx.setStatus('waiting_for_input');
    const askedAt = Date.now();
    const questionKind = kind;
    const effectiveAllowFreeform = resolveAgentUserInputAllowFreeform(allowFreeform);

    return new Promise((resolve) => {
        /** @type {PendingQuestion} */
        const pq = {
            question,
            allowFreeform: effectiveAllowFreeform,
            askedAt,
            kind: questionKind,
            protocolControlled: questionKind !== 'question',
            ...(choices !== undefined && { choices }),
            resolve: (/** @type {string} */ answer) => {
                const normalized = normalizeUserInputAnswer(answer, choices, effectiveAllowFreeform);
                if (!normalized.ok) {
                    ctx.emit(EMITTER_QUESTION_ANSWER_REJECTED, {
                        question,
                        answer: normalized.answer,
                        choices: choices ?? [],
                        allowFreeform: effectiveAllowFreeform,
                        reason: 'selection_required',
                    });
                    return false;
                }
                ctx.setStatus('processing');
                resolve({ answer: normalized.answer, wasFreeform: normalized.wasFreeform });
                return true;
            },
        };
        ctx.setPendingQuestion(pq);
        // Persistimos perguntas normais e estados READY do dialog loop com metadados semânticos.
        // REPLY/STOPPED seguem em memória apenas para não gerar I/O redundante a cada turno.
        if (shouldPersistPendingQuestion(questionKind)) {
            trackPersistedUserInputState(
                ctx,
                {
                    question,
                    askedAt,
                    meta: buildPendingQuestionMeta({
                        kind: questionKind,
                        askedAt,
                        allowFreeform: effectiveAllowFreeform,
                        ...(choices !== undefined ? { choices } : {}),
                    }),
                },
                {
                    label: 'question.persist.pending',
                    description: 'Persist pendingQuestion + pendingQuestionMeta + lastAskUserAt',
                },
            );
        }
        ctx.emit(EMITTER_QUESTION_PENDING, { question, choices, allowFreeform: effectiveAllowFreeform });
    });
}
