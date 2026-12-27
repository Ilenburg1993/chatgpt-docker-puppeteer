// @ts-check
/** Storage and structural parity must use the same identifiers even for rows without a model route. */

/** @param {unknown} value */
function optionalString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * @param {Record<string, unknown>} row
 * @param {string} fallback
 * @returns {string}
 */
export function idOr(row, fallback) {
    return (
        optionalString(row['id']) ??
        optionalString(row['evidenceId']) ??
        optionalString(row['runId']) ??
        optionalString(row['rawPayloadRef']) ??
        optionalString(row['accountOverlayId']) ??
        fallback
    );
}

/** @param {Record<string, unknown>} row */
export function catalogConflictKey(row) {
    const projection = optionalString(row['projectionKey']) ?? 'unknown';
    const field = optionalString(row['fieldPath']) ?? 'unknown';
    const evidence = optionalString(row['selectedEvidenceId']) ?? 'selected';
    return idOr(row, [projection, field, evidence].join(':'));
}
