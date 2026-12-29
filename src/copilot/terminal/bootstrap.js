// @ts-check
/**
 * Minimal launcher for the permanent LLM-B terminal.
 *
 * Dotenv is loaded before compile-cache configuration; the heavy terminal/runtime graph is imported only after the Node
 * 24 module compile cache is active.
 *
 * @module copilot/terminal/bootstrap
 */

import {
    enableCopilotNodeCompileCache,
    flushCopilotNodeCompileCache,
    readCopilotNodeCompileCacheConfig,
} from '#copilot/infra/public/platform/node';

// Read the launch override before dotenv. The harness passes an empty value to own the route.
const launchProfile = process.env['LLM_B_PROFILE'] ?? 'resume';
await import('./bootstrap-dotenv.js');
// Isolated terminal runs need an unpredictable socket secret. Never override operator credentials.
if (process.env['JWT_SECRET'] === undefined) {
    const { randomBytes } = await import('node:crypto');
    process.env['JWT_SECRET'] = randomBytes(48).toString('base64url');
}
const profile = /^(sdk|copilot)$/iu.test(launchProfile.trim()) ? 'sdk' : launchProfile.trim();
if (profile) {
    process.env['LLM_B_BOOT_PROFILE'] = profile;
    // Resolve resume only after validating the SDK session. Never activate a profile named "resume".
    const explicitByok = profile !== 'sdk' && profile !== 'resume';
    process.env['COPILOT_BYOK_ENABLED'] = String(explicitByok);
    process.env['COPILOT_BYOK_PROFILE'] = explicitByok ? profile : '';
}
process.env['COPILOT_MODEL'] ??= 'auto';
process.env['COPILOT_REASONING_EFFORT'] ??= 'high';

enableCopilotNodeCompileCache(readCopilotNodeCompileCacheConfig(process.env));
await import('./bootstrap-runtime.js');
flushCopilotNodeCompileCache();
