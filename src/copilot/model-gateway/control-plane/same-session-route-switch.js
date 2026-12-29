// @ts-check
/**
 * Transactional route/provider rebind that preserves the current SDK session identity.
 *
 * The SDK adapter may disconnect and resume the session internally, but returning a different sessionId is always a
 * failed operation. New-session creation is deliberately outside this service.
 *
 * @module copilot/model-gateway/control-plane/same-session-route-switch
 */

import { createHash, randomUUID } from 'node:crypto';

export const MODEL_GATEWAY_SAME_SESSION_ROUTE_SWITCH_DEFAULT_TIMEOUT_MS = 45_000;

/**
 * @typedef {Record<string, unknown> & {
 *     schemaVersion: string;
 *     operationId: string;
 *     idempotencyKey: string;
 *     sessionId: string;
 *     previousRoute: Record<string, unknown>;
 *     targetRoute: Record<string, unknown>;
 *     state: string;
 *     verified: boolean;
 *     rollback: unknown;
 *     error: string | null;
 *     requiresNewSession: boolean;
 *     reconciliationRequired: boolean;
 *     timeoutMs: number;
 *     transitions: Record<string, unknown>[];
 *     createdAt: string;
 *     updatedAt: string;
 *     deferred?: boolean;
 *     deferReason?: string;
 *     deferDetails?: Record<string, unknown>;
 *     promotionAuthorization?: unknown;
 *     retryable?: boolean;
 *     replayed?: boolean;
 * }} ModelGatewaySameSessionRouteSwitchResult
 */

/**
 * @param {string} idempotencyKey
 */
export function createModelGatewaySameSessionRouteSwitchOperationId(idempotencyKey) {
    return `same-session-route-switch:${createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 24)}`;
}

/**
 * @param {unknown} error
 */
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}

class PhaseTimeout extends Error {
    /** @param {string} phase @param {number} timeoutMs @param {Promise<unknown>} pending */
    constructor(phase, timeoutMs, pending) {
        super(`SAME_SESSION_ROUTE_SWITCH_TIMEOUT: phase=${phase} timeoutMs=${timeoutMs}`);
        this.phase = phase;
        this.pending = pending;
    }
}

/**
 * @template T
 * @param {(signal: AbortSignal) => Promise<T>} run
 * @param {number} timeoutMs
 * @param {string} phase
 * @returns {Promise<T>}
 */
function withTimeout(run, timeoutMs, phase) {
    const controller = new AbortController();
    const task = Promise.resolve().then(() => run(controller.signal));
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            const timeout = new PhaseTimeout(phase, timeoutMs, task);
            reject(timeout);
            controller.abort(timeout);
        }, timeoutMs);
        task.then(resolve, reject).finally(() => clearTimeout(timer));
    });
}

/**
 * @template TSession
 * @param {object} input
 * @param {string} input.sessionId
 * @param {Record<string, unknown>} input.previousRoute
 * @param {Record<string, unknown>} input.targetRoute
 * @param {string} [input.idempotencyKey]
 * @param {number} [input.timeoutMs]
 * @param {(route: Record<string, unknown>, sessionId: string, signal: AbortSignal) => Promise<{ sessionId: string; session: TSession }>} input.reattach
 * @param {(session: TSession, route: Record<string, unknown>, signal: AbortSignal) => Promise<boolean>} input.verify
 * @param {(session: TSession, route: Record<string, unknown>) => Promise<void>} input.commit
 * @param {(operation: Record<string, unknown>) => Promise<void>} [input.record]
 * @param {() => number} [input.now]
 * @param {string} [input.deferReason]
 * @param {Record<string, unknown>} [input.deferDetails]
 * @returns {Promise<ModelGatewaySameSessionRouteSwitchResult>}
 */
export async function executeModelGatewaySameSessionRouteSwitch(input) {
    const now = input.now ?? Date.now;
    const timeoutMs =
        typeof input.timeoutMs === 'number' && Number.isFinite(input.timeoutMs) && input.timeoutMs > 0
            ? Math.floor(input.timeoutMs)
            : MODEL_GATEWAY_SAME_SESSION_ROUTE_SWITCH_DEFAULT_TIMEOUT_MS;
    // A deferred intent must be addressable through its persisted key even if the caller omitted it.
    const idempotencyKey = input.idempotencyKey || randomUUID();
    const operationId = createModelGatewaySameSessionRouteSwitchOperationId(idempotencyKey);
    const record = input.record ?? (async () => undefined);
    /** @type {Record<string, unknown>[]} */
    const transitions = [];
    /** @type {ModelGatewaySameSessionRouteSwitchResult} */
    const operation = {
        schemaVersion: 'model-gateway.same-session-route-switch.v1',
        operationId,
        claimId: randomUUID(),
        idempotencyKey,
        sessionId: input.sessionId,
        previousRoute: input.previousRoute,
        targetRoute: input.targetRoute,
        state: 'planned',
        verified: false,
        rollback: null,
        error: null,
        requiresNewSession: false,
        reconciliationRequired: false,
        timeoutMs,
        transitions,
        createdAt: new Date(now()).toISOString(),
        updatedAt: new Date(now()).toISOString(),
    };
    let targetReattachStarted = false;
    /**
     * @param {string} state
     * @param {Record<string, unknown>} [details]
     */
    const transition = async (state, details = {}) => {
        const timestamp = new Date(now()).toISOString();
        const step = { state, timestamp, ...details };
        const next = { ...operation, ...details, state, updatedAt: timestamp, transitions: [...transitions, step] };
        try {
            await record(next);
        } catch (error) {
            // Keep the uncertainty visible even when its checkpoint was lost, but never
            // republish a rejected transition as part of the subsequent rollback.
            if (state === 'outcome_unknown') Object.assign(operation, details, { state, updatedAt: timestamp });
            throw error;
        }
        Object.assign(operation, details, { state, updatedAt: timestamp });
        transitions.push(step);
    };
    // A rejected claim must never overwrite the operation that owns the session.
    await transition('planned');
    const snapshot = () => ({ ...operation, transitions: [...transitions] });
    const recover = async () => {
        try {
            const previous = await withTimeout(
                (signal) => input.reattach(input.previousRoute, input.sessionId, signal),
                timeoutMs,
                'reattach_previous',
            );
            const verified =
                previous.sessionId === input.sessionId &&
                (await withTimeout(
                    (signal) => input.verify(previous.session, input.previousRoute, signal),
                    timeoutMs,
                    'verify_previous',
                ));
            operation.rollback = { sessionId: previous.sessionId, verified };
            if (verified) {
                await input.commit(previous.session, input.previousRoute);
                await transition('rolled_back', {
                    verified: false,
                    outcomeUnknown: false,
                    reconciliationRequired: false,
                });
                return snapshot();
            }
        } catch (error) {
            operation.rollback = { verified: false, error: errorMessage(error) };
            if (error instanceof PhaseTimeout) {
                await transition('outcome_unknown', {
                    verified: false,
                    outcomeUnknown: true,
                    timeoutPhase: error.phase,
                    rollback: operation.rollback,
                    reconciliationRequired: true,
                    retryable: false,
                });
                return snapshot();
            }
        }
        await transition('failed', {
            verified: false,
            rollback: operation.rollback,
            reconciliationRequired: true,
            retryable: false,
        });
        return snapshot();
    };
    try {
        if (input.deferReason) {
            await transition('deferred_until_turn_boundary', {
                deferred: true,
                deferReason: input.deferReason,
                deferDetails: input.deferDetails ?? {},
                promotionAuthorization: input.deferDetails?.['promotionAuthorization'] ?? null,
                retryable: true,
                rollback: {
                    attempted: false,
                    reason: 'target_route_not_applied',
                },
                reconciliationRequired: false,
            });
            return { ...operation, transitions: [...transitions] };
        }
        await transition('reattach_requested');
        targetReattachStarted = true;
        const target = await withTimeout(
            (signal) => input.reattach(input.targetRoute, input.sessionId, signal),
            timeoutMs,
            'reattach_target',
        );
        if (target.sessionId !== input.sessionId) {
            throw new Error(
                `SAME_SESSION_IDENTITY_CHANGED: expected='${input.sessionId}' actual='${target.sessionId}'`,
            );
        }
        await transition('reattached');
        const verified = await withTimeout(
            (signal) => input.verify(target.session, input.targetRoute, signal),
            timeoutMs,
            'verify_target',
        );
        if (!verified) throw new Error('SAME_SESSION_ROUTE_SWITCH_NOT_VERIFIED');
        await transition('verified', { verified: true });
        await input.commit(target.session, input.targetRoute);
        await transition('committed');
        return { ...operation, transitions: [...transitions] };
    } catch (error) {
        const failure = errorMessage(error);
        operation['error'] = failure;
        if (!targetReattachStarted) {
            operation['rollback'] = {
                attempted: false,
                reason: 'target_route_not_applied',
            };
            await transition('failed', {
                verified: false,
                error: failure,
                rollback: operation['rollback'],
                reconciliationRequired: false,
            });
            return { ...operation, transitions: [...transitions] };
        }
        if (error instanceof PhaseTimeout) {
            // The durable pre-effect claim still excludes competitors if this checkpoint fails.
            await transition('outcome_unknown', {
                verified: false,
                error: failure,
                outcomeUnknown: true,
                timeoutPhase: error.phase,
                rollback: { attempted: false, reason: 'awaiting_adapter_settlement' },
                reconciliationRequired: true,
                retryable: false,
            }).catch(() => {
                operation['checkpointFailed'] = true;
                process.emitWarning(`Route timeout checkpoint failed for ${operationId}. Recovery remains scheduled.`);
            });
            const pending = snapshot();
            // A late resolution is never permission to commit the target. Wait for the adapter
            // before restoring the original route, even when the signal was acknowledged.
            const settled = error.pending.then(
                () => 'resolved',
                () => 'rejected',
            );
            void settled
                .then(async (lateOutcome) => {
                    await transition('recovering', { lateOutcome, reconciliationRequired: true }).catch(() => {
                        operation['checkpointFailed'] = true;
                        process.emitWarning(`Route recovery checkpoint failed for ${operationId}.`);
                    });
                    await recover();
                })
                .catch((cause) => {
                    process.emitWarning(
                        `Route recovery ${operationId} requires reconciliation: ${cause instanceof Error ? cause.name : 'unknown'}`,
                    );
                });
            return pending;
        }
        return recover();
    }
}
