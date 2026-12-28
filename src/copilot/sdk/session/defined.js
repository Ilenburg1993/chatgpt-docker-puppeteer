// @ts-check
/** Omit absent options while retaining explicit false, null, zero and empty arrays.
 * @template {object} T
 * @param {T} values
 * @returns {{[K in keyof T]?: Exclude<T[K],undefined>}}
 */
export function defined(values) {
    return /** @type {{[K in keyof T]?: Exclude<T[K], undefined>}} */ (
        Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined))
    );
}
