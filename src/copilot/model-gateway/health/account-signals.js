// @ts-check
/** @typedef {{name:string,at:number,kind:'auth'|'credits'|'rate-limit'|'success',reset:number|null,retry:number|null}} AccountSignal */
/** @param {unknown} value @returns {value is Record<string,unknown>} */
function record(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}
/** @param {unknown} n */
function duration(n) {
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER / 1000 ? n : null;
}

/** Keep compact account observations independent of the task's latest chat/probe slots.
 * No messages, keys, headers, balances or probe grants are retained here.
 * @param {...unknown} rows
 * @returns {AccountSignal[]}
 */
export function accountSignals(...rows) {
    /** @type {Map<string, AccountSignal>} */
    const latest = new Map();
    /** @param {unknown} name @param {unknown} at @param {unknown} kind @param {unknown} reset @param {unknown} retry */
    function add(name, at, kind, reset, retry) {
        if (typeof name !== 'string' || !name.trim() || typeof at !== 'number' || !Number.isSafeInteger(at) || at <= 0)
            return;
        if (kind !== 'auth' && kind !== 'credits' && kind !== 'rate-limit' && kind !== 'success') return;
        const key = kind + ':' + name;
        if ((latest.get(key)?.at ?? 0) > at) return;
        latest.set(key, {
            name,
            at,
            kind,
            reset:
                typeof reset === 'number' && Number.isFinite(reset) && reset >= 0 && reset <= 8640000000000000
                    ? reset
                    : null,
            retry: duration(retry),
        });
    }
    /** @param {Record<string,unknown>} item @param {unknown} at @param {boolean} ok */
    function observe(item, at, ok) {
        const status = item['lastFailureStatusCode'];
        const failure = item['lastFailureKind'];
        const denied =
            status === 401 ||
            ((status === 400 || status === 403) &&
                failure === 'auth' &&
                /invalid api key|api[_ ]key[_ ](?:not valid|invalid|expired|disabled|service_blocked)/iu.test(
                    String(item['lastMessage'] ?? ''),
                ));
        const kind = ok
            ? 'success'
            : denied
              ? 'auth'
              : status === 402 || failure === 'credits'
                ? 'credits'
                : status === 429 || failure === 'rate-limit'
                  ? 'rate-limit'
                  : null;
        add(
            item['accountProfile'],
            at,
            kind,
            Date.parse(String(item['lastResetAt'] ?? '')),
            item['lastRetryAfterSeconds'],
        );
    }
    for (const row of rows) {
        if (!record(row)) continue;
        if (Array.isArray(row['accountSignals']))
            for (const item of row['accountSignals']) {
                if (record(item)) add(item['name'], item['at'], item['kind'], item['reset'], item['retry']);
            }
        if (row['lastStatus'] === 'ok') observe(row, row['lastSuccessAt'], true);
        else if (row['lastStatus'] === 'failed') observe(row, row['lastFailureAt'], false);
        if (record(row['probes']))
            for (const p of Object.values(row['probes'])) {
                if (record(p) && p['providerAttempted'] === true) observe(p, p['lastAt'], p['ok'] === true);
            }
    }
    return [...latest.values()].sort((a, b) => b.at - a.at).slice(0, 64);
}
