// @ts-check
/**
 * src/copilot/agent/session/lifecycle/cleanup.js
 *
 * F43.1 (GAP-SD-01): Limpeza proativa de sessões antigas no boot do agente.
 *
 * - Lista todas as sessões via `client.listSessions()`
 * - No boot, apenas informa candidatas. Exclusão exige manutenção fora do boot.
 * - Preserva a sessão ativa atual (se houver)
 *
 * @module copilot/agent/session/cleanup
 * @see EventBus
 */

import { SESSION_MAX_AGE_MS } from '#copilot/config/agent';
import { toError } from '#copilot/infra/public/platform/error';
import { withAgentErrorPolicy } from '../../error/index.js';
import {
    deleteAgentSdkSessionByClient,
    listAgentSdkProtectedSessionIdsByClient,
    listAgentSdkSessionsByClient,
} from '../../facades/sdk-access.js';
import { log } from '../../ports/logging/index.js';
import { startSpan } from '../../ports/tracing-port.js';

/**
 * @typedef {Object} SessionCleanupResult
 * @property {number} total - Sessões encontradas
 * @property {number} [candidateCount] - Candidatas na inspeção sem exclusão
 * @property {number} deleted - Sessões removidas
 * @property {string[]} deletedIds - IDs removidos
 * @property {number} kept - Sessões mantidas
 * @property {string[]} protectedIds - IDs preservados por política defensiva de ownership/foreground
 * @property {string[]} errors - Erros encontrados
 */

/**
 * Limpa sessões expiradas do servidor SDK.
 *
 * @param {import('#copilot/sdk/types').CopilotClient} client - Cliente SDK
 * @param {{
 *     maxAgeMs?: number;
 *     dryRun?:boolean;
 *     currentSessionId?: string | null;
 *     preserveSessionIds?: (string | null | undefined)[];
 * }} [options]
 * @returns {Promise<SessionCleanupResult>}
 */
export async function cleanupStaleSessions(client, options = {}) {
    const maxAgeMs = options.maxAgeMs ?? SESSION_MAX_AGE_MS;
    const currentSessionId = options.currentSessionId ?? null;

    return startSpan(
        'copilot.session.cleanup',
        { extra: { maxAgeMs, currentSessionId: currentSessionId ?? '' } },
        async () => {
            /** @type {string[]} */
            const protectedIds = await listAgentSdkProtectedSessionIdsByClient(client, [
                currentSessionId,
                ...(options.preserveSessionIds ?? []),
            ]);
            const protectedIdSet = new Set(protectedIds);
            /** @type {SessionCleanupResult} */
            const result = {
                total: 0,
                deleted: 0,
                deletedIds: [],
                kept: 0,
                protectedIds,
                errors: [],
            };

            try {
                const sessions = await listAgentSdkSessionsByClient(client);
                if (!Array.isArray(sessions)) {
                    log('WARN', '[SessionCleanup] listSessions não retornou array.');
                    return result;
                }
                result.total = sessions.length;

                const now = Date.now();

                /** @type {{ id: string; ageMs: number }[]} */
                const toDelete = [];

                for (const session of sessions) {
                    const id = session.sessionId;
                    if (!id) continue;

                    // Nunca deletar sessões protegidas por ownership/foreground/last-session.
                    if (protectedIdSet.has(id)) {
                        result.kept++;
                        continue;
                    }

                    // Verificar idade — se `startTime` não estiver disponível, pular
                    const createdAt = session.startTime ? new Date(session.startTime).getTime() : null;
                    if (
                        createdAt === null ||
                        !Number.isFinite(createdAt) ||
                        createdAt <= 0 ||
                        !Number.isSafeInteger(maxAgeMs) ||
                        maxAgeMs <= 0 ||
                        (options.dryRun && session.modifiedTime == null)
                    ) {
                        result.kept++;
                        continue;
                    }

                    const modified =
                        session.modifiedTime == null ? createdAt : new Date(session.modifiedTime).getTime();
                    if (!Number.isFinite(modified) || modified <= 0 || session.isRemote) {
                        result.kept++;
                        continue;
                    }
                    const ageMs = now - Math.max(createdAt, modified);
                    if (ageMs > maxAgeMs) {
                        toDelete.push({ id, ageMs });
                    } else {
                        result.kept++;
                    }
                }

                if (options.dryRun) {
                    result.candidateCount = toDelete.length;
                    result.kept += toDelete.length;
                    return result;
                }
                // F70.2: Deletar em paralelo com Promise.allSettled (batched)
                if (toDelete.length > 0) {
                    const outcomes = await Promise.allSettled(
                        toDelete.map(({ id, ageMs }) =>
                            deleteAgentSdkSessionByClient(client, id).then(() => {
                                log(
                                    'DEBUG',
                                    `[SessionCleanup] Sessão ${id} removida (idade: ${Math.round(ageMs / 3600_000)}h).`,
                                );
                                return id;
                            }),
                        ),
                    );

                    for (const outcome of outcomes) {
                        if (outcome.status === 'fulfilled') {
                            result.deleted++;
                            result.deletedIds.push(outcome.value);
                        } else {
                            const msg = outcome.reason?.message ?? String(outcome.reason);
                            result.errors.push(msg);
                            log('WARN', `[SessionCleanup] Falha ao remover sessão: ${msg}`);
                        }
                    }
                }

                log(
                    'INFO',
                    `[SessionCleanup] Concluído: ${result.deleted}/${result.total} sessões removidas, ${result.kept} mantidas.`,
                );
            } catch (e) {
                log('WARN', `[SessionCleanup] Erro ao listar sessões: ${toError(e).message}`);
                result.errors.push(toError(e).message);
            }

            return result;
        },
    ); // startSpan copilot.session.cleanup
}

/**
 * Executa a limpeza de sessões sob a error policy canônica do `agent`, enriquecendo logs com contexto operacional.
 *
 * @param {import('#copilot/sdk/types').CopilotClient} client
 * @param {{
 *     maxAgeMs?: number;
 *     dryRun?:boolean;
 *     currentSessionId?: string | null;
 *     preserveSessionIds?: (string | null | undefined)[];
 * }} [options]
 * @param {{
 *     label?: string;
 *     phase?: string;
 *     taskId?: string;
 *     sessionId?: string;
 * }} [policy]
 * @returns {Promise<import('../../error/index.js').AgentPolicyResult<SessionCleanupResult>>}
 */
export async function cleanupStaleSessionsWithPolicy(client, options = {}, policy = {}) {
    const label = policy.label ?? 'session.cleanup.stale';
    /**
     * @type {{
     *     label: string;
     *     phase: string;
     *     taskId?: string;
     *     sessionId?: string;
     *     onError: (
     *         error: Error,
     *         disposition: import('../../error/index.js').AgentErrorDisposition,
     *         context: import('../../error/index.js').AgentErrorContext,
     *     ) => void;
     * }}
     */
    const policyOptions = {
        label,
        phase: policy.phase ?? 'boot',
        ...(policy.taskId !== undefined ? { taskId: policy.taskId } : {}),
        onError: (error, disposition, context) => {
            const level = disposition === 'fatal' ? 'ERROR' : 'WARN';
            log(level, `[SessionCleanup] ${context.label ?? label}: ${error.message}`);
        },
    };
    const resolvedSessionId = policy.sessionId ?? options.currentSessionId ?? null;
    if (typeof resolvedSessionId === 'string' && resolvedSessionId.length > 0) {
        policyOptions.sessionId = resolvedSessionId;
    }
    return withAgentErrorPolicy(
        () => cleanupStaleSessions(client, policy.phase === 'boot' ? { ...options, dryRun: true } : options),
        policyOptions,
    );
}
