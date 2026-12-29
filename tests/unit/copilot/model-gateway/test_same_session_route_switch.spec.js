// @ts-check

import { adaptBetterSqliteDatabase } from '#copilot/infra/public/testing/database/sqlite';

import { describe, expect, it, vi } from 'vitest';

import {
    createModelGatewaySameSessionRouteSwitchOperationId,
    executeModelGatewayRuntimeRouteSwitch,
    SqliteModelGatewayCatalogStore,
} from '../../../../src/copilot/model-gateway/index.js';

/**
 * @param {Record<string, unknown> | null | undefined} stored
 * @returns {Record<string, unknown>}
 */
function requireStoredOperation(stored) {
    const operation = stored?.['operation'];
    expect(operation && typeof operation === 'object' && !Array.isArray(operation)).toBe(true);
    return /** @type {Record<string, unknown>} */ (operation);
}

describe('model gateway same-session route switch', () => {
    it.each(['reattach', 'verify'])('isola timeout tardio em %s e recupera apenas a rota anterior', async (phase) => {
        const { default: Database } = await import('better-sqlite3');
        const db = new Database(':memory:');
        try {
            const store = new SqliteModelGatewayCatalogStore({ db: adaptBetterSqliteDatabase(db) });
            const pending = Promise.withResolvers();
            const previousRoute = { providerId: 'a', providerModel: 'old' };
            const targetRoute = { providerId: 'b', providerModel: 'new' };
            const sessionId = 'same-session';
            const commit = vi.fn(async () => {});
            let aborted = false;
            /** @param {AbortSignal} signal */
            const delay = async (signal) => {
                signal.addEventListener('abort', () => {
                    aborted = true;
                });
                await pending.promise;
            };
            const input = {
                sessionId,
                previousRoute,
                targetRoute,
                store,
                idempotencyKey: 'late-' + phase,
                timeoutMs: 15,
                commit,
                /** @param {Record<string,unknown>} route @param {AbortSignal} signal */
                reattach: async (route, signal) => {
                    if (route === targetRoute && phase === 'reattach') await delay(signal);
                    return { sessionId };
                },
                /** @param {{sessionId:string}} session @param {Record<string,unknown>} route @param {AbortSignal} signal */
                verify: async (session, route, signal) => {
                    if (route === targetRoute && phase === 'verify') await delay(signal);
                    return session.sessionId === sessionId;
                },
            };
            const initial = await executeModelGatewayRuntimeRouteSwitch(input);
            expect(initial).toMatchObject({ state: 'outcome_unknown', reconciliationRequired: true, verified: false });
            expect(aborted).toBe(true);
            expect(await executeModelGatewayRuntimeRouteSwitch(input)).toMatchObject({
                state: 'outcome_unknown',
                replayed: true,
            });
            await expect(executeModelGatewayRuntimeRouteSwitch({ ...input, idempotencyKey: 'other' })).rejects.toThrow(
                /BUSY_OR_RECONCILIATION/,
            );
            expect(commit).not.toHaveBeenCalled();
            pending.resolve(undefined);
            await vi.waitFor(async () => {
                expect(
                    requireStoredOperation(await store.readSdkSessionHandoffRecord(initial.operationId)),
                ).toMatchObject({
                    state: 'rolled_back',
                    lateOutcome: 'resolved',
                    reconciliationRequired: false,
                });
            });
            expect(commit).toHaveBeenCalledExactlyOnceWith({ sessionId }, previousRoute);
            expect(initial.state).toBe('outcome_unknown');
        } finally {
            db.close();
        }
    });

    it('adia reattach durante turno ativo sem chamar a camada de reconnect', async () => {
        const { default: Database } = await import('better-sqlite3');
        const db = new Database(':memory:');
        try {
            const store = new SqliteModelGatewayCatalogStore({ db: adaptBetterSqliteDatabase(db) });
            const idempotencyKey = 'route-switch-deferred-20260616';
            let reattachCalled = false;

            const operation = await executeModelGatewayRuntimeRouteSwitch({
                sessionId: 'sdk-session-1',
                previousRoute: {
                    providerId: 'kilo-code',
                    providerModel: 'nex-agi/nex-n2-pro:free',
                },
                targetRoute: {
                    providerId: 'ollama-cloud',
                    providerModel: 'qwen3-coder-next',
                    selectedRouteKey: 'test-route',
                    routeProfile: 'repo_agent',
                },
                idempotencyKey,
                timeoutMs: 5_000,
                store,
                source: 'test.same-session-route-switch',
                deferReason: 'ACTIVE_DIALOG_LOOP_ROUTE_REATTACH_DEFERRED',
                deferDetails: { dialogLoopActive: true },
                reattach: async () => {
                    reattachCalled = true;
                    throw new Error('reattach should not be called while deferred');
                },
                verify: async () => true,
                commit: async () => {},
            });

            expect(operation.state).toBe('deferred_until_turn_boundary');
            expect(operation.deferred).toBe(true);
            expect(operation.deferReason).toBe('ACTIVE_DIALOG_LOOP_ROUTE_REATTACH_DEFERRED');
            expect(operation.reconciliationRequired).toBe(false);
            expect(operation.rollback).toEqual({
                attempted: false,
                reason: 'target_route_not_applied',
            });
            expect(operation.transitions.map((transition) => transition['state'])).toEqual([
                'planned',
                'deferred_until_turn_boundary',
            ]);
            expect(reattachCalled).toBe(false);

            const stored = await store.readSdkSessionHandoffRecord(
                createModelGatewaySameSessionRouteSwitchOperationId(idempotencyKey),
            );
            expect(requireStoredOperation(stored)['state']).toBe('deferred_until_turn_boundary');
            expect(requireStoredOperation(stored)['deferDetails']).toEqual({ dialogLoopActive: true });
        } finally {
            db.close();
        }
    });

    it('não reaproveita committed idempotente de outra sessão SDK', async () => {
        const { default: Database } = await import('better-sqlite3');
        const db = new Database(':memory:');
        try {
            const store = new SqliteModelGatewayCatalogStore({ db: adaptBetterSqliteDatabase(db) });
            const idempotencyKey = 'route-switch-session-scoped-20260616';
            const targetRoute = {
                providerId: 'ollama-cloud',
                providerModel: 'qwen3-coder-next',
                selectorSyntax: 'qwen3-coder-next',
                baseUrl: 'https://ollama.com/v1',
                openAICompatibleBaseUrl: 'https://ollama.com/v1',
                wireApi: 'completions',
                providerProfile: 'ollama-cloud',
                routeProfile: 'repo_agent',
                selectedRouteKey: 'test-route',
            };

            const first = await executeModelGatewayRuntimeRouteSwitch({
                sessionId: 'old-sdk-session',
                previousRoute: { providerId: 'kilo-code', providerModel: 'kilo-auto/free' },
                targetRoute,
                idempotencyKey,
                timeoutMs: 5_000,
                store,
                source: 'test.same-session-route-switch',
                reattach: async () => ({
                    sessionId: 'old-sdk-session',
                }),
                verify: async () => true,
                commit: async () => {},
            });
            expect(first.state).toBe('committed');

            let reattachCalled = false;
            const second = await executeModelGatewayRuntimeRouteSwitch({
                sessionId: 'current-sdk-session',
                previousRoute: { providerId: 'kilo-code', providerModel: 'kilo-auto/free' },
                targetRoute,
                idempotencyKey,
                timeoutMs: 5_000,
                store,
                source: 'test.same-session-route-switch',
                deferReason: 'ACTIVE_DIALOG_LOOP_ROUTE_REATTACH_DEFERRED',
                deferDetails: { dialogLoopActive: true },
                reattach: async () => {
                    reattachCalled = true;
                    throw new Error('reattach should not be called while deferred');
                },
                verify: async () => true,
                commit: async () => {},
            });

            expect(second.state).toBe('deferred_until_turn_boundary');
            expect(second.replayed).toBeUndefined();
            expect(second.sessionId).toBe('current-sdk-session');
            expect(reattachCalled).toBe(false);

            const stored = await store.readSdkSessionHandoffRecord(
                createModelGatewaySameSessionRouteSwitchOperationId(idempotencyKey),
            );
            expect(requireStoredOperation(stored)['state']).toBe('deferred_until_turn_boundary');
            expect(requireStoredOperation(stored)['sessionId']).toBe('current-sdk-session');
        } finally {
            db.close();
        }
    });

    it.each([true, false])('promove operação diferida com chave explícita = %s', async (explicit) => {
        const { default: Database } = await import('better-sqlite3');
        const db = new Database(':memory:');
        try {
            const store = new SqliteModelGatewayCatalogStore({ db: adaptBetterSqliteDatabase(db) });
            const suppliedKey = 'route-switch-force-deferred-20260616';
            const targetRoute = {
                providerId: 'ollama-cloud',
                providerModel: 'qwen3-coder-next',
                selectedRouteKey: 'test-route',
                routeProfile: 'repo_agent',
            };

            const deferred = await executeModelGatewayRuntimeRouteSwitch({
                sessionId: 'sdk-session-1',
                previousRoute: { providerId: 'kilo-code', providerModel: 'kilo-auto/free' },
                targetRoute,
                ...(explicit ? { idempotencyKey: suppliedKey } : {}),
                timeoutMs: 5_000,
                store,
                source: 'test.same-session-route-switch',
                deferReason: 'ACTIVE_DIALOG_LOOP_ROUTE_REATTACH_DEFERRED',
                deferDetails: {
                    dialogLoopActive: true,
                    promotionAuthorization: {
                        authorized: true,
                        policy: 'authorized_after_turn_boundary',
                        expiresAt: new Date(Date.now() + 60000).toISOString(),
                    },
                },
                reattach: async () => {
                    throw new Error('reattach should not be called while deferred');
                },
                verify: async () => true,
                commit: async () => {},
            });
            expect(deferred.state).toBe('deferred_until_turn_boundary');
            const idempotencyKey = deferred.idempotencyKey;
            const force = {
                sessionId: 'sdk-session-1',
                previousRoute: deferred.previousRoute,
                targetRoute,
                idempotencyKey,
                store,
                forceApplyDeferred: true,
                reattach: async () => ({ sessionId: 'sdk-session-1' }),
                verify: async () => true,
                commit: async () => {},
            };
            await expect(
                executeModelGatewayRuntimeRouteSwitch({
                    ...force,
                    targetRoute: { ...targetRoute, providerModel: 'other' },
                }),
            ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
            await expect(executeModelGatewayRuntimeRouteSwitch({ ...force, idempotencyKey: 'absent' })).rejects.toThrow(
                /NOT_FOUND/,
            );

            let reattachCalled = false;
            let committedRoute = null;
            const committed = await executeModelGatewayRuntimeRouteSwitch({
                sessionId: 'sdk-session-1',
                previousRoute: { providerId: 'kilo-code', providerModel: 'kilo-auto/free' },
                targetRoute,
                idempotencyKey,
                timeoutMs: 5_000,
                store,
                source: 'test.same-session-route-switch',
                forceApplyDeferred: true,
                reattach: async (route) => {
                    reattachCalled = true;
                    return { sessionId: 'sdk-session-1', route };
                },
                verify: async (session, route) => {
                    committedRoute = route;
                    return session?.sessionId === 'sdk-session-1';
                },
                commit: async () => {},
            });

            expect(committed.state).toBe('committed');
            expect(committed.replayed).toBeUndefined();
            expect(committed.sessionId).toBe('sdk-session-1');
            expect(reattachCalled).toBe(true);
            expect(committedRoute).toMatchObject(targetRoute);
            expect(committed.transitions.map((transition) => transition['state'])).toEqual([
                'planned',
                'reattach_requested',
                'reattached',
                'verified',
                'committed',
            ]);

            const stored = await store.readSdkSessionHandoffRecord(
                createModelGatewaySameSessionRouteSwitchOperationId(idempotencyKey),
            );
            expect(requireStoredOperation(stored)['state']).toBe('committed');
            expect(requireStoredOperation(stored)['sessionId']).toBe('sdk-session-1');
        } finally {
            db.close();
        }
    });
});
