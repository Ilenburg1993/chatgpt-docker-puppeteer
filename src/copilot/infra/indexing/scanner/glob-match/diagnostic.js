// @ts-check
import picomatch from 'picomatch';
import { normalizeGlobPath } from './service.js';

/**
 * @param {string} pattern
 * @returns {RegExp}
 */
export function simpleGlobToRegExp(pattern) {
    const normalizedPattern = normalizeGlobPath(pattern);
    // Minimatch 11 no longer exposes a RegExp compiler. Keep the diagnostic API a real RegExp.
    if (!normalizedPattern) return /$a/u;
    return picomatch.makeRe(normalizedPattern, { dot: true, nonegate: true });
}
