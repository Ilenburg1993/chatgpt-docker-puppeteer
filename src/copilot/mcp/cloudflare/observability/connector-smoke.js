// @ts-check
/**
 * Canonical full connector smoke shared by the CLI and MCP tool surface.
 *
 * The unauthenticated edge/OAuth-challenge smoke and the authenticated OAuth/CIMD smoke are independent and therefore
 * execute concurrently. Only their combined result is persisted as connector readiness, so a healthy public challenge
 * can no longer mask a broken authenticated connector path. DCR is deliberately excluded from this canonical remote
 * smoke so internal diagnostics do not manufacture compatibility demand or persistent client registrations.
 *
 * @module copilot/mcp/cloudflare/connector-smoke
 */

import { ownerProof, readDevOAuthProcessConfig } from '#copilot/mcp/public/auth';
import { MCP_PROTOCOL_MODERN_VERSION } from '#copilot/mcp/public/protocol/version';
import { resolveCloudflareEnvironment } from '../environment-authority.js';
import { runCloudflareSmoke } from './cli-smoke.js';

/** @typedef {Parameters<typeof import('#copilot/mcp/public/diagnostics/oauth-smoke').runMcpOAuthSmoke>[0]} CanonicalOAuthSmokeOptions */
import { createCloudflareStateStore } from '../tunnel/public/index.js';

/** @param {unknown} value @returns {Record<string, unknown>} */
function asRecord(value) {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? /** @type {Record<string, unknown>} */ (value)
        : {};
}

/**
 * @typedef {Record<string, unknown> & {
 *     ok: boolean;
 *     status: number | null;
 *     tools: number;
 *     expectedLocalTools: number;
 *     toolsMatchLocalRegistry: boolean;
 *     missingLocalTools: string[];
 *     unexpectedRemoteTools: string[];
 *     schemaParity?: Record<string, unknown>;
 * }} AuthenticatedToolsListProjection
 *
 *
 * @typedef {{
 *     ok: boolean;
 *     durationMs: number | null;
 *     phaseTimings: Record<string, unknown>;
 *     failedChecks: string[];
 *     runtimeHealth: Record<string, unknown> | null;
 *     authenticatedToolsList: AuthenticatedToolsListProjection | null;
 *     modernSubscription: Record<string, unknown> | null;
 *     legacy2025Compatibility: Record<string, unknown> | null;
 * }} AuthenticatedOAuthSmokeProjection
 *
 *
 * @typedef {Record<string, unknown> & {
 *     ok: boolean;
 *     protocolEra: '2026';
 *     protocolVersion: string;
 *     unauthenticatedProtocolVersion: string | null;
 *     orchestrationTimings: {
 *         strategy: 'parallel-unauthenticated-and-oauth';
 *         totalMs: number;
 *         unauthenticatedMs: number | null;
 *         authenticatedOauthMs: number | null;
 *     };
 *     authenticatedOAuthSmoke: AuthenticatedOAuthSmokeProjection;
 * }} CanonicalConnectorSmokeReport
 */

/** @param {unknown} value @returns {string[]} */
function stringArray(value) {
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

/** @param {unknown} value @returns {number | null} */
function finiteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * @param {{
 *     config: import('../config.js').CloudflareTunnelConfig;
 *     authority?: import('../environment-authority.js').CloudflareEnvironmentAuthority;
 *     env?: NodeJS.ProcessEnv;
 *     persistState?: boolean;
 *     localToolNames: readonly string[];
 *     localToolFingerprints?: Readonly<Record<string,string>>;
 *     deps?: {
 *         runUnauthenticatedSmoke?: typeof runCloudflareSmoke;
 *         runOauthSmoke?: (options: CanonicalOAuthSmokeOptions) => Promise<Record<string, unknown>>;
 *         writeState?: (state: import('../tunnel/public/index.js').ConnectorSmokeState) => Promise<void>;
 *     };
 * }} input
 * @returns {Promise<CanonicalConnectorSmokeReport>}
 */
export async function runCanonicalConnectorSmoke({
    config,
    authority,
    env,
    persistState = true,
    localToolNames,
    localToolFingerprints = {},
    deps = {},
}) {
    if (!config) throw new TypeError('Canonical connector smoke requires a Cloudflare tunnel config.');
    if (!Array.isArray(localToolNames))
        throw new TypeError('Canonical connector smoke requires explicit local tool names.');
    const smokeEnv = resolveCloudflareEnvironment(authority ? { authority } : env ? { env } : null);
    const startedAt = Date.now();
    const runUnauthenticatedSmoke = deps.runUnauthenticatedSmoke ?? runCloudflareSmoke;
    const runOauthSmoke =
        deps.runOauthSmoke ??
        (async (options) => {
            const { runMcpOAuthSmoke } = await import('#copilot/mcp/public/diagnostics/oauth-smoke');
            const { clientFile } = readDevOAuthProcessConfig(smokeEnv).persistence;
            return runMcpOAuthSmoke({ ...options, approveOwner: (ticket) => ownerProof(ticket, clientFile) });
        });
    const oauthOptions = {
        env: smokeEnv,
        ...(config.publicMcpUrl ? { resource: new URL('/', config.publicMcpUrl).origin } : {}),
        timeoutMs: 5_000,
        retryAttempts: 2,
        retryBaseDelayMs: 250,
        retryMaxDelayMs: 1_000,
        runDcrCompatibility: false,
        runLegacyCompatibility: false,
        runPrivateKeyJwt: false,
        runNegativeResourceChecks: false,
        localToolNames,
        localToolFingerprints,
    };
    const [unauthenticated, oauth] = await Promise.all([
        runUnauthenticatedSmoke({ config, authenticated: false, env: smokeEnv, persistState: false, localToolNames }),
        runOauthSmoke(oauthOptions),
    ]);
    const oauthRecord = asRecord(oauth);
    const runtimeFlow = asRecord(oauthRecord['runtimeFlow']);
    const authenticatedToolsList = asRecord(runtimeFlow['authenticatedToolsList']);
    const modernSubscription = asRecord(runtimeFlow['modernSubscription']);
    const legacy2025Compatibility = asRecord(runtimeFlow['legacy2025Compatibility']);
    const runtimeHealth = asRecord(runtimeFlow['runtimeHealth']);
    const authenticatedSchemaParity = asRecord(authenticatedToolsList['schemaParity']);
    /** @type {AuthenticatedToolsListProjection | null} */
    const authenticatedToolsListProjection =
        Object.keys(authenticatedToolsList).length > 0
            ? {
                  ...authenticatedToolsList,
                  ok: authenticatedToolsList['ok'] === true,
                  status: finiteNumber(authenticatedToolsList['status']),
                  tools: finiteNumber(authenticatedToolsList['tools']) ?? 0,
                  expectedLocalTools: finiteNumber(authenticatedToolsList['expectedLocalTools']) ?? 0,
                  toolsMatchLocalRegistry: authenticatedToolsList['toolsMatchLocalRegistry'] === true,
                  missingLocalTools: stringArray(authenticatedToolsList['missingLocalTools']),
                  unexpectedRemoteTools: stringArray(authenticatedToolsList['unexpectedRemoteTools']),
                  ...(Object.keys(authenticatedSchemaParity).length > 0
                      ? { schemaParity: authenticatedSchemaParity }
                      : {}),
              }
            : null;
    const authenticatedOk = oauthRecord['ok'] === true;
    const combinedOk = unauthenticated['ok'] === true && authenticatedOk;
    const unauthenticatedTimings = asRecord(unauthenticated['timings']);
    /** @type {CanonicalConnectorSmokeReport} */
    const report = {
        ...unauthenticated,
        ok: combinedOk,
        protocolEra: /** @type {const} */ ('2026'),
        protocolVersion:
            typeof runtimeFlow['protocolVersion'] === 'string'
                ? runtimeFlow['protocolVersion']
                : MCP_PROTOCOL_MODERN_VERSION,
        unauthenticatedProtocolVersion:
            typeof unauthenticated['protocolVersion'] === 'string' ? unauthenticated['protocolVersion'] : null,
        orchestrationTimings: {
            strategy: 'parallel-unauthenticated-and-oauth',
            totalMs: Date.now() - startedAt,
            unauthenticatedMs: finiteNumber(unauthenticatedTimings['totalMs']),
            authenticatedOauthMs: finiteNumber(oauthRecord['durationMs']),
        },
        authenticatedOAuthSmoke: {
            ok: authenticatedOk,
            durationMs: finiteNumber(oauthRecord['durationMs']),
            phaseTimings: asRecord(oauthRecord['phaseTimings']),
            failedChecks: stringArray(oauthRecord['failedChecks']),
            runtimeHealth: Object.keys(runtimeHealth).length > 0 ? runtimeHealth : null,
            authenticatedToolsList: authenticatedToolsListProjection,
            modernSubscription: Object.keys(modernSubscription).length > 0 ? modernSubscription : null,
            legacy2025Compatibility: Object.keys(legacy2025Compatibility).length > 0 ? legacy2025Compatibility : null,
        },
    };

    if (persistState && config.smokeStateFile) {
        const authChallenge = asRecord(unauthenticated['authChallenge']);
        const criticalTools = asRecord(unauthenticated['criticalTools']);
        const writeState = deps.writeState ?? createCloudflareStateStore(config).writeConnectorSmokeState;
        try {
            const healthRecord = asRecord(unauthenticated['health']);
            /** @type {import('../tunnel/public/index.js').ConnectorSmokeState} */
            const smokeState = {
                connectorUrl: String(unauthenticated['connectorUrl'] ?? config.publicMcpUrl ?? ''),
                checkedAt: new Date().toISOString(),
                health: {
                    ok: healthRecord['ok'] === true,
                    status: finiteNumber(healthRecord['status']),
                    error: typeof healthRecord['error'] === 'string' ? healthRecord['error'] : null,
                },
                toolsList: {
                    ok: authenticatedToolsListProjection?.ok === true,
                    status: authenticatedToolsListProjection?.status ?? null,
                    tools: authenticatedToolsListProjection?.tools ?? 0,
                    expectedLocalTools: authenticatedToolsListProjection?.expectedLocalTools ?? 0,
                    toolsMatchLocalRegistry: authenticatedToolsListProjection?.toolsMatchLocalRegistry === true,
                    criticalToolsPresent: criticalTools['ok'] === true,
                    missingCriticalTools: stringArray(criticalTools['missing']),
                    missingLocalTools: authenticatedToolsListProjection?.missingLocalTools ?? [],
                    unexpectedRemoteTools: authenticatedToolsListProjection?.unexpectedRemoteTools ?? [],
                    ...(authenticatedToolsListProjection?.schemaParity
                        ? { schemaParity: authenticatedToolsListProjection.schemaParity }
                        : {}),
                    authChallenge: authChallenge['ok'] === true,
                },
                ok: combinedOk,
                oauth: asRecord(unauthenticated['oauth']),
                authenticatedOAuthSmoke: report.authenticatedOAuthSmoke,
                timings: report.orchestrationTimings,
            };
            await writeState(smokeState);
        } catch {
            // Canonical smoke state persistence is best-effort; the returned report remains authoritative for this call.
        }
    }

    return report;
}
