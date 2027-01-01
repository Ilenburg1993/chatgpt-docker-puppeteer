// @ts-check
/** @typedef {{accountProfile:string,kind:string|null,lastAt:number,ok:boolean,lastFailureKind:string|null,lastFailureStatusCode:number|null,lastRetryAfterSeconds:number|null,lastResetAt:string|null}} Fact */
/** @typedef {{changedAt?:(name:string)=>number,sameQuota:(a:string,b:string)=>boolean,sameCredential:(a:string,b:string)=>boolean}} Scopes */
/** @param {unknown} v @returns {v is Record<string,unknown>} */
function record(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
}
/** @param {unknown} v */
function number(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}
/** @param {unknown} v */
function text(v) {
    return typeof v === 'string' && v.trim() && v.length <= 256 ? v.trim() : null;
}

/**
 * The call slot uses null, distinct from a dedicated chat probe. Persist no response text,
 * request headers or credentials. On timestamp ties a failure wins regardless of writer order.
 * @param {...unknown} rows
 * @returns {Fact[]}
 */
export function accountEvidence(...rows) {
    /** @type {Map<string,Fact>} */
    const latest = new Map();
    /** @param {Record<string,unknown>} slot @param {unknown} kind @param {unknown} at @param {unknown} ok */
    function add(slot, kind, at, ok) {
        const accountProfile = text(slot['accountProfile']);
        const lastAt = number(at);
        if (
            !accountProfile ||
            !lastAt ||
            !Number.isSafeInteger(lastAt) ||
            typeof ok !== 'boolean' ||
            (kind !== null && (typeof kind !== 'string' || !text(kind))) ||
            slot['providerAttempted'] === false
        )
            return;
        const key = JSON.stringify([accountProfile, kind]);
        const prior = latest.get(key);
        if (prior && (prior.lastAt > lastAt || (prior.lastAt === lastAt && ok))) return;
        const reset = text(slot['lastResetAt']);
        latest.set(key, {
            accountProfile,
            kind,
            lastAt,
            ok,
            lastFailureKind: ok ? null : text(slot['lastFailureKind']),
            lastFailureStatusCode: ok ? null : number(slot['lastFailureStatusCode']),
            lastRetryAfterSeconds: ok ? null : number(slot['lastRetryAfterSeconds']),
            lastResetAt: !ok && reset && Number.isFinite(Date.parse(reset)) ? new Date(reset).toISOString() : null,
        });
    }
    for (const row of rows) {
        if (!record(row)) continue;
        if (Array.isArray(row['accountEvidence']))
            for (const fact of row['accountEvidence']) {
                if (record(fact)) add(fact, fact['kind'], fact['lastAt'], fact['ok']);
            }
        if (row['lastStatus'] === 'ok') add(row, null, row['lastSuccessAt'], true);
        if (row['lastStatus'] === 'failed') add(row, null, row['lastFailureAt'], false);
        if (record(row['probes']))
            for (const [kind, slot] of Object.entries(row['probes'])) {
                if (record(slot)) add(slot, kind, slot['lastAt'], slot['ok']);
            }
    }
    return [...latest.values()].sort((a, b) => b.lastAt - a.lastAt || Number(a.ok) - Number(b.ok)).slice(0, 64);
}

/**
 * Resolve effective slots before scoring or calculating cooldowns. Success belongs to
 * one account, authentication to one credential, and exhaustion to its quota group.
 * @param {Record<string,unknown>} row
 * @param {string} name
 * @param {Scopes} scopes
 * @param {boolean} legacy
 * @returns {Record<string,unknown>}
 */
export function accountHealthView(row, name, scopes, legacy) {
    const changed = scopes.changedAt?.(name) ?? 0;
    /** @param {Record<string,unknown>} slot @param {unknown} at @param {boolean} ok */
    function keep(slot, at, ok) {
        const owner = text(slot['accountProfile']);
        const code = slot['lastFailureStatusCode'];
        const kind = slot['lastFailureKind'];
        if (!ok && (code === 429 || code === 402 || kind === 'credits' || kind === 'rate-limit'))
            return !owner || owner === name || scopes.sameQuota(name, owner);
        if (!ok && code !== 401 && kind !== 'auth') return true;
        if (!owner) return legacy && !changed;
        if (owner !== name && (ok || !scopes.sameCredential(name, owner))) return false;
        const cutoff = owner === name ? changed : Math.max(changed, scopes.changedAt?.(owner) ?? 0);
        return !cutoff || (typeof at === 'number' && at >= cutoff);
    }
    const slots = record(row['probes']) ? row['probes'] : {};
    /** @type {Map<string,Record<string,unknown>>} */
    const probes = new Map();
    for (const [kind, p] of Object.entries(slots))
        if (record(p) && p['providerAttempted'] !== false && keep(p, p['lastAt'], p['ok'] === true))
            probes.set(kind, p);
    const ok = row['lastStatus'] === 'ok';
    const at = row[ok ? 'lastSuccessAt' : 'lastFailureAt'];
    /** @type {(Record<string,unknown> & {ok:boolean,lastAt:number|null})|null} */
    let chat = row['lastStatus'] && keep(row, at, ok) ? { ...row, ok, lastAt: number(at) } : null;
    if (Array.isArray(row['accountEvidence'])) {
        for (const fact of accountEvidence(row)) {
            if (!keep(fact, fact.lastAt, fact.ok)) continue;
            const current = fact.kind === null ? chat : probes.get(fact.kind);
            const currentAt = number(current?.['lastAt']) ?? 0;
            if (currentAt > fact.lastAt || (currentAt === fact.lastAt && (fact.ok || current?.['ok'] === false)))
                continue;
            if (fact.kind === null) chat = { ...fact };
            else probes.set(fact.kind, { ...fact, status: fact.ok ? 'ok' : 'failed', providerAttempted: true });
        }
    }
    const agent = probes.get('agent');
    const legacyAgent = legacy && !changed && !slots['agent'];
    return {
        ...row,
        probes: Object.fromEntries(probes),
        accountProfile: chat?.['accountProfile'] ?? null,
        lastStatus: chat ? (chat.ok ? 'ok' : 'failed') : null,
        lastSuccessAt: chat?.ok ? chat.lastAt : null,
        lastFailureAt: chat && !chat.ok ? chat.lastAt : null,
        lastMessage: chat?.['lastMessage'] ?? null,
        lastErrorContext: chat?.['lastErrorContext'] ?? null,
        lastFailureKind: chat?.['lastFailureKind'] ?? null,
        lastFailureStatusCode: chat?.['lastFailureStatusCode'] ?? null,
        lastRetryAfterSeconds: chat?.['lastRetryAfterSeconds'] ?? null,
        lastResetAt: chat?.['lastResetAt'] ?? null,
        agentProbeStatus: agent ? (agent['ok'] ? 'ok' : 'failed') : legacyAgent ? row['agentProbeStatus'] : null,
        lastAgentProbeSuccessAt: agent
            ? agent['ok']
                ? agent['lastAt']
                : null
            : legacyAgent
              ? row['lastAgentProbeSuccessAt']
              : null,
        lastAgentProbeFailureAt: agent
            ? !agent['ok']
                ? agent['lastAt']
                : null
            : legacyAgent
              ? row['lastAgentProbeFailureAt']
              : null,
    };
}
