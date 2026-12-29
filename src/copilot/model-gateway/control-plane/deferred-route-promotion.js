// @ts-check
/**
 * Runtime-owned promotion of a same-session route switch deferred to the semantic dialog-turn boundary.
 *
 * The LLM cannot make a second tool call "outside" its own active turn. A confirmed route-switch apply therefore arms
 * the persisted operation, and the Agent promotes it after `dialog.turn_end`. This module is presentation-agnostic and
 * deliberately fail-closed: exact session identity, persisted authorization and expiry are revalidated immediately
 * before reattach.
 *
 * @module copilot/model-gateway/control-plane/deferred-route-promotion
 */

import { SqliteModelGatewayCatalogStore } from '../catalog/sqlite-catalog-store.js';
import {
    MODEL_GATEWAY_DEFERRED_ROUTE_PROMOTION_DEFAULT_MAX_AGE_MS,
    classifyModelGatewayDeferredRouteOperation,
} from './deferred-route-operation.js';

const DEFAULT_LIMIT = 50;
const inFlightOperationIds = new Set();

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function optionalString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * @typedef {{
 *     store?: Pick<
 *         SqliteModelGatewayCatalogStore,
 *         'readDeferredSdkSessionHandoffRecords' | 'supersedeDeferredSdkSessionHandoffRecords'
 *     >;
 *     sessionId: string;
 *     runtimeId?: string | null;
 *     limit?: number;
 *     maxAgeMs?: number;
 *     now?: number;
 *     source?: string;
 *     switchRoute: (
 *         route: Record<string, unknown>,
 *         runtimeId: string | null,
 *         options: {
 *             idempotencyKey: string;
 *             source: string;
 *             allowActiveDialogLoopReattach: true;
 *             forceApplyDeferred: true;
 *         },
 *     ) => Promise<Record<string, unknown>>;
 * }} DeferredRoutePromotionInput
 */

/**
 * Promotes at most the newest deferred route intent for one exact SDK session.
 *
 * Only intents older than the newest eligible operation are superseded after classification. This prevents a committed newer route from being
 * followed by an old deferred operation on the next turn, which would otherwise revert the provider unexpectedly.
 *
 * @param {DeferredRoutePromotionInput} input
 * @returns {Promise<{
 *     sessionId: string;
 *     scanned: number;
 *     promoted: number;
 *     superseded: number;
 *     skipped: number;
 *     errors: number;
 *     records: Record<string, unknown>[];
 * }>}
 */
export async function promoteModelGatewayDeferredRouteSwitchAtTurnBoundary(input) {
    const sessionId = optionalString(input.sessionId);
    if (!sessionId) throw new Error('MODEL_GATEWAY_DEFERRED_ROUTE_PROMOTION_SESSION_REQUIRED');
    const store = input.store ?? new SqliteModelGatewayCatalogStore();
    const source = input.source ?? 'agent.dialog_turn_end.model_gateway_route_promotion';
    const now = typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now();
    const maxAgeMs = Math.max(
        1_000,
        Math.floor(input.maxAgeMs ?? MODEL_GATEWAY_DEFERRED_ROUTE_PROMOTION_DEFAULT_MAX_AGE_MS),
    );
    const limit = Math.max(1, Math.min(Math.floor(input.limit ?? DEFAULT_LIMIT), 500));
    let handoffs = await store.readDeferredSdkSessionHandoffRecords({
        sessionId,
        limit,
        now,
        includeExpired: true,
    });
    if (handoffs.length === 0) {
        return { sessionId, scanned: 0, promoted: 0, superseded: 0, skipped: 0, errors: 0, records: [] };
    }

    /**
     * Escolhe a intenção mais nova que ainda é promotável; intenções mais novas inválidas/expiradas não
     * podem descartar uma intenção antiga legítima.
     *
     * @type {{
     *     operationId: string;
     *     route: Record<string, unknown>;
     *     idempotencyKey: string;
     * } | null}
     */
    let selected = null;
    /** @type {{ operationId: string | null; classification: Pick<ReturnType<typeof classifyModelGatewayDeferredRouteOperation>, 'classification' | 'reason' | 'promotionPolicy' | 'expiresAt' | 'nextActions'> } | null} */
    let rejectedNewest = null;
    let scanned = 0;
    const cursors = new Set();
    while (handoffs.length) {
        scanned += handoffs.length;
        for (const handoff of handoffs) {
            const operation = isRecord(handoff?.['operation']) ? handoff['operation'] : null;
            const handoffId = optionalString(operation?.['operationId']) ?? optionalString(handoff?.['handoffId']);
            const recordId = optionalString(handoff?.['handoffId']);
            if (!operation || (recordId && recordId !== handoffId)) {
                rejectedNewest ??= {
                    operationId: handoffId,
                    classification: {
                        classification: 'invalid',
                        reason: operation ? 'operation_identity_mismatch' : 'operation_payload_missing',
                        promotionPolicy: 'manual_review',
                        expiresAt: null,
                        nextActions: ['inspect_operation_status'],
                    },
                };
                continue;
            }
            const classification = classifyModelGatewayDeferredRouteOperation(operation, {
                now,
                maxAgeMs,
                expectedSessionId: sessionId,
            });
            const operationId = classification.operationId ?? handoffId;
            if (classification.promotable && operationId && classification.route && classification.idempotencyKey) {
                selected = {
                    operationId,
                    route: classification.route,
                    idempotencyKey: classification.idempotencyKey,
                };
                break;
            }
            rejectedNewest ??= { operationId, classification };
        }

        if (selected || handoffs.length < limit) break;
        const beforeHandoffId = optionalString(handoffs.at(-1)?.['handoffId']);
        if (!beforeHandoffId || cursors.has(beforeHandoffId)) break;
        cursors.add(beforeHandoffId);
        handoffs = await store.readDeferredSdkSessionHandoffRecords({
            sessionId,
            limit,
            now,
            includeExpired: true,
            beforeHandoffId,
        });
    }

    if (!selected) {
        const rejected = rejectedNewest;
        if (!rejected) {
            return {
                sessionId,
                scanned,
                promoted: 0,
                superseded: 0,
                skipped: 1,
                errors: 0,
                records: [{ operationId: null, promoted: false, skippedReason: 'operation_payload_missing' }],
            };
        }
        return {
            sessionId,
            scanned,
            promoted: 0,
            superseded: 0,
            skipped: 1,
            errors: 0,
            records: [
                {
                    operationId: rejected.operationId,
                    promoted: false,
                    classification: rejected.classification.classification,
                    skippedReason: rejected.classification.reason,
                    promotionPolicy: rejected.classification.promotionPolicy,
                    expiresAt: rejected.classification.expiresAt,
                    nextActions: rejected.classification.nextActions,
                },
            ],
        };
    }

    const { operationId, route, idempotencyKey } = selected;
    let superseded = 0;
    if (scanned > 1 || limit === 1) {
        const result = await store.supersedeDeferredSdkSessionHandoffRecords({
            sessionId,
            exceptHandoffId: operationId,
            supersededBy: operationId,
            observedAt: now,
        });
        superseded = result.superseded;
    }
    if (inFlightOperationIds.has(operationId)) {
        return {
            sessionId,
            scanned,
            promoted: 0,
            superseded,
            skipped: 1,
            errors: 0,
            records: [{ operationId, promoted: false, skippedReason: 'promotion_already_in_flight' }],
        };
    }

    inFlightOperationIds.add(operationId);
    try {
        const projection = await input.switchRoute(route, optionalString(input.runtimeId), {
            idempotencyKey,
            source,
            allowActiveDialogLoopReattach: true,
            forceApplyDeferred: true,
        });
        const operation = isRecord(projection['operation']) ? projection['operation'] : projection;
        const identityMatches = operation['sessionId'] === sessionId && operation['operationId'] === operationId;
        const uncertain = operation['reconciliationRequired'] === true || projection['reconciliationRequired'] === true;
        const committed = identityMatches && !uncertain && operation['state'] === 'committed';
        if (!committed) {
            return {
                sessionId,
                scanned,
                promoted: 0,
                superseded,
                skipped: 0,
                errors: 1,
                records: [
                    {
                        operationId,
                        promoted: false,
                        state: optionalString(operation['state']) ?? 'unknown',
                        error: !identityMatches
                            ? 'route_switch_identity_mismatch'
                            : uncertain
                              ? 'route_switch_reconciliation_required'
                              : (optionalString(operation['error']) ?? 'route_switch_not_committed'),
                    },
                ],
            };
        }
        return {
            sessionId,
            scanned,
            promoted: 1,
            superseded,
            skipped: 0,
            errors: 0,
            records: [
                {
                    operationId,
                    promoted: true,
                    state: 'committed',
                    sessionId: optionalString(operation['sessionId']) ?? sessionId,
                },
            ],
        };
    } catch (error) {
        return {
            sessionId,
            scanned,
            promoted: 0,
            superseded,
            skipped: 0,
            errors: 1,
            records: [
                {
                    operationId,
                    promoted: false,
                    error: error instanceof Error ? error.message : String(error),
                },
            ],
        };
    } finally {
        inFlightOperationIds.delete(operationId);
    }
}
