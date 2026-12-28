// @ts-check
/**
 * src/copilot/boot/index.js
 *
 * Barrel canonico do boot Copilot.
 *
 * @module copilot/boot
 */

export * from './application-infra-host.js';
export * from './application-infra.js';
export * from './config.js';
export * from './contract.js';
export * from './lifecycle-runner.js';
export * from './plan.js';
export * from './session-fs.js';
export * from './skills.js';
export * from './surface-validation.js';
export * from './workspace.js';

export { inspectSchemas, assessTerminal, recordTerminalReadiness, terminalReadiness } from './terminal-readiness.js';
