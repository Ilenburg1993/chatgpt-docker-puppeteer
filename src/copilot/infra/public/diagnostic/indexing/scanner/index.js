// @ts-check
/** @module copilot/infra/public/diagnostic/indexing/scanner */

export {
    IO_GLOB_ENGINE,
    buildFileFingerprint,
    classifyStats,
    getIoScanBasename,
    loadGitignoreMatcher,
    mapInBatches,
    matchesAnyPattern,
    matchesFilter,
    matchesGlobPattern,
    matchesPlainPathPattern,
    normalizeBatchSize,
    scanDirectory,
} from '../../../../indexing/scanner/index.js';
export {simpleGlobToRegExp} from '../../../../indexing/scanner/glob-match/diagnostic/index.js';
