// @ts-check
/**
 * @module copilot/agent/session/snapshot-store
 * @file Persistência física e validação de snapshots de sessão.
 */

import { resolveHooksStateDir } from '#copilot/boot';
import { SNAPSHOT_DIR as _SNAPSHOT_DIR_ENV, MAX_SNAPSHOTS } from '#copilot/config/agent';
import { createConfiguredFsGrant, createConfiguredFsIo } from '#copilot/infra/public/composition/filesystem/configured';
import { parseJsonResult } from '#copilot/infra/public/platform/json';
import { join, resolve } from 'node:path';
import { log } from '../../ports/logging/index.js';
import { logSwallowed } from '../../ports/logging/swallowed.js';
import { startSpan } from '../../ports/tracing-port.js';
import { SessionSnapshotDataSchema, SnapshotIdSchema, SnapshotListItemSchema } from '../../state/schemas/index.js';

const SNAPSHOT_DIR = _SNAPSHOT_DIR_ENV ? resolve(_SNAPSHOT_DIR_ENV) : resolve(resolveHooksStateDir(), 'snapshots');
const SNAPSHOT_FS = createConfiguredFsIo(
    createConfiguredFsGrant({
        id: 'agent.session.state.snapshot-store',
        roots: [SNAPSHOT_DIR],
        operations: ['delete', 'list', 'read', 'stat', 'write'],
        symlinkPolicy: 'deny',
        durability: ['file-and-directory'],
    }),
);

/**
 * @param {unknown} snapshotId
 * @returns {string | null}
 */
function normalizeSnapshotId(snapshotId) {
    const parsed = SnapshotIdSchema.safeParse(snapshotId);
    return parsed.success ? parsed.data : null;
}

/**
 * @typedef {import('./snapshot.js').SessionSnapshotData} SessionSnapshotData
 *
 * @typedef {Object} SnapshotListItem
 * @property {string} snapshotId
 * @property {number} createdAt
 * @property {string | null} sessionId
 * @property {string} model
 * @property {string} [reason]
 * @property {string} filepath
 */

/**
 * @param {Record<string, unknown>} snapshot
 * @returns {SessionSnapshotData}
 * @throws {TypeError}
 */
export function normalizeSnapshotRecord(snapshot) {
    const parsed = SessionSnapshotDataSchema.safeParse(snapshot);
    if (!parsed.success) {
        throw new TypeError('Snapshot payload inválido para IStateStore.saveSnapshot');
    }
    return /** @type {SessionSnapshotData} */ (parsed.data);
}

/**
 * @param {SessionSnapshotData} snapshot
 * @returns {Promise<string>}
 */
export async function saveSnapshotFileAsync(snapshot) {
    return startSpan(
        'copilot.snapshot.save',
        { extra: { snapshotId: snapshot.snapshotId, reason: snapshot.reason ?? 'manual' } },
        async () => {
            const snapshotId = normalizeSnapshotId(snapshot.snapshotId);
            if (!snapshotId) throw new TypeError('Snapshot ID inválido para persistência.');
            const filename = `${snapshotId}.json`;
            const filepath = join(SNAPSHOT_DIR, filename);

            await SNAPSHOT_FS.writeFileAtomic(filepath, JSON.stringify(snapshot, null, 4), { mode: 0o600 });
            log('INFO', `[SessionSnapshot] Snapshot salvo (async): ${filepath}`);

            // Saving a recovery point must never delete another session's history.

            return filepath;
        },
    );
}

/**
 * @returns {Promise<SnapshotListItem[]>}
 */
export async function listSnapshotFilesAsync() {
    let entries;
    try {
        entries = (await SNAPSHOT_FS.listDirectoryNamesFresh(SNAPSHOT_DIR)).entries;
    } catch (error) {
        const code = /** @type {{ code?: unknown }} */ (error)?.code;
        if (code === 'ENOENT' || code === 'ENOTDIR') return [];
        throw error;
    }

    /** @type {SnapshotListItem[]} */
    const result = [];
    for (const f of entries) {
        if (!f.endsWith('.json')) continue;
        const fileSnapshotId = normalizeSnapshotId(f.slice(0, -'.json'.length));
        if (!fileSnapshotId) continue;
        const filepath = join(SNAPSHOT_DIR, f);
        try {
            const text = (await SNAPSHOT_FS.readTextFresh(filepath)).content;
            const jsonResult = parseJsonResult(text, `[SessionSnapshot/listAsync/${f}]`);
            if (!jsonResult.ok) continue;
            const parsed = SnapshotListItemSchema.safeParse(jsonResult.data);
            if (!parsed.success) {
                log('WARN', `[SessionSnapshot] Snapshot inválido (${f}): schema validation failed`);
                continue;
            }
            const data = parsed.data;
            if (data.snapshotId !== fileSnapshotId) {
                log('WARN', `[SessionSnapshot] Snapshot inválido (${f}): snapshotId diverge do filename`);
                continue;
            }
            result.push({
                snapshotId: fileSnapshotId,
                createdAt: Number(data.createdAt ?? 0),
                sessionId: data.sessionId ?? null,
                model: String(data.model ?? 'unknown'),
                filepath,
                ...(data.reason ? { reason: data.reason } : {}),
            });
        } catch (e) {
            logSwallowed(e, 'snapshot.listAsync.parseFile');
        }
    }
    result.sort((a, b) => b.createdAt - a.createdAt);
    return result;
}

/**
 * @param {string} snapshotId
 * @returns {Promise<SessionSnapshotData | null>}
 */
export async function loadSnapshotFileAsync(snapshotId) {
    return startSpan('copilot.snapshot.load', { extra: { snapshotId } }, async () => {
        const normalizedSnapshotId = normalizeSnapshotId(snapshotId);
        if (!normalizedSnapshotId) return null;
        const filepath = join(SNAPSHOT_DIR, `${normalizedSnapshotId}.json`);

        try {
            const text = (await SNAPSHOT_FS.readTextFresh(filepath)).content;
            const jsonResult = parseJsonResult(text, `[SessionSnapshot/loadAsync/${filepath}]`);
            if (!jsonResult.ok) return null;
            const parsed = SessionSnapshotDataSchema.safeParse(jsonResult.data);
            if (!parsed.success || parsed.data.snapshotId !== normalizedSnapshotId) return null;
            return /** @type {SessionSnapshotData} */ (parsed.data);
        } catch {
            return null;
        }
    });
}

/**
 * @returns {Promise<SessionSnapshotData | null>}
 */
export async function loadLatestSnapshotFileAsync() {
    const snapshots = await listSnapshotFilesAsync();
    if (snapshots.length === 0) return null;
    const latest = snapshots[0];
    return latest ? loadSnapshotFileAsync(latest.snapshotId) : null;
}

/**
 * @param {number} [keep]
 * @returns {Promise<number>}
 */
export async function pruneSnapshotFilesAsync(keep = MAX_SNAPSHOTS) {
    if (!Number.isSafeInteger(keep) || keep < 1) return 0;
    const cutoff = Date.now() - 30 * 86400000;
    const names = (await SNAPSHOT_FS.listDirectoryNamesFresh(SNAPSHOT_DIR).catch(() => null))?.entries ?? [];
    if (names.length <= keep) return 0;
    const rows = [];
    for (const name of names) {
        if (!/^snap-\d+-[a-f0-9]{8}\.json$/u.test(name)) continue;
        const id = name.slice(0, -5);
        const path = join(SNAPSHOT_DIR, name);
        try {
            const { stats } = await SNAPSHOT_FS.lstatPath(path);
            if (!stats.isFile() || stats.nlink !== 1) continue;
            const data = await loadSnapshotFileAsync(id);
            if (!data?.sessionId || !Number.isSafeInteger(data.createdAt) || data.createdAt <= 0) continue;
            const after = (await SNAPSHOT_FS.lstatPath(path)).stats;
            if (
                stats.ino !== after.ino ||
                stats.dev !== after.dev ||
                stats.ctimeMs !== after.ctimeMs ||
                stats.mtimeMs !== after.mtimeMs
            )
                continue;
            if (data.createdAt > Date.now()) continue;
            rows.push({ data, path, stats, after });
        } catch (e) {
            logSwallowed(e, 'snapshot.prune.inspect');
        }
    }
    rows.sort((x, y) => y.data.createdAt - x.data.createdAt);
    /** @type {Map<string|null,number>} */
    const latest = new Map();
    let removed = 0;
    for (const [index, { data, path, stats, after }] of rows.entries()) {
        const previous = latest.get(data.sessionId);
        if (!previous) latest.set(data.sessionId, data.createdAt);
        if (
            index < keep ||
            !previous ||
            previous <= data.createdAt ||
            data.reason !== 'auto-shutdown' ||
            data.dialogLoopActive ||
            data.dialogPaused ||
            data.pendingQuestion !== null ||
            data.pendingQuestionMeta ||
            data.pendingQuestionShadow
        )
            continue;
        if (![stats.atimeMs, stats.mtimeMs, stats.ctimeMs, data.createdAt].every((time) => time > 0 && time < cutoff))
            continue;
        try {
            if (await SNAPSHOT_FS.deleteFile(path, { ignoreMissing: true, expectedFile: after })) removed++;
        } catch (e) {
            logSwallowed(e, 'snapshot.prune.delete');
        }
    }
    return removed;
}
