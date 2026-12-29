// @ts-check

/**
 * Resolve whether a disposable probe actually crossed the provider-call boundary.
 *
 * Modern probes set `providerAttempted` exactly at the `sendSessionAndWait` boundary. The status fallback exists only
 * for older persisted/test shapes and intentionally treats preflight/unavailable results as not attempted.
 *
 * @param {Record<string, unknown> | null | undefined} probe
 * @returns {boolean}
 */
export function didConfiguredByokProbeAttemptProvider(probe) {
    if (!probe || typeof probe !== 'object') return false;
    if (typeof probe['providerAttempted'] === 'boolean') return probe['providerAttempted'];
    const status = String(probe['status'] ?? '')
        .trim()
        .toLowerCase();
    return [
        'ok',
        'failed',
        'empty',
        'tool-missing',
        'ask-missing',
        'canary-missing',
        'vision-mismatch',
        'json-invalid',
        'no-delta',
    ].includes(status);
}

/**
 * Describe the failure scope without misattributing an SDK/session bootstrap failure to the selected BYOK provider.
 *
 * @param {Record<string, unknown> | null | undefined} probe
 * @returns {'provider' | 'controller_substrate' | 'preflight' | null}
 */
export function classifyConfiguredByokProbeFailureScope(probe) {
    if (!probe || typeof probe !== 'object' || probe['ok'] === true) return null;
    if (didConfiguredByokProbeAttemptProvider(probe)) return 'provider';
    const status = String(probe['status'] ?? '')
        .trim()
        .toLowerCase();
    if (status === 'failed') return 'controller_substrate';
    return 'preflight';
}

/**
 * A rejected optional payload or a missing canary says nothing about plain chat availability.
 * A transport error or a provider limit still affects the route across probe kinds.
 * @param {string} kind
 * @param {{status:string,providerFailure?:{kind:string,statusCode:number|null}|null}} probe
 */
export function isCapabilityOnlyProbeFailure(kind, probe) {
    if (!['vision', 'json', 'streaming'].includes(kind)) return false;
    const failure = probe.providerFailure;
    if (
        failure &&
        ['auth', 'credits', 'rate-limit', 'network', 'upstream', 'timeout', 'model-or-route'].includes(failure.kind)
    )
        return false;
    return (
        failure?.kind === 'capability-unsupported' ||
        failure?.kind === 'invalid-request' ||
        failure?.statusCode === 400 ||
        ['json-invalid', 'invalid-json', 'vision-mismatch', 'no-delta', 'canary-missing'].includes(probe.status)
    );
}
