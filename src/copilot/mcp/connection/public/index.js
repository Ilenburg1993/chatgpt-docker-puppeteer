// @ts-check
/** Physical public membrane for MCP connector-profile contracts. */

export {
    MCP_CONNECTION_PROFILE_DEFAULTS,
    createMcpConnectionRuntimeConfig,
    readMcpConnectionConfig,
    requireMcpToolConnectionConfig,
    resolveMcpConnectionProfileOptions,
} from '../config.js';
/** @typedef {import('../config.js').McpConnectionConfig} McpConnectionConfig */
/** @typedef {import('../config.js').McpConnectionRuntimeConfig} McpConnectionRuntimeConfig */

export {
    buildChatGptConnectorProfile,
    buildClaudeConnectorProfile,
    buildCloudflareTunnelRunbook,
    buildHttp2PlusProfile,
    buildSecureTunnelRunbook,
    CHATGPT_CONNECTOR_DESCRIPTION,
    CHATGPT_CONNECTOR_NAME,
    CLAUDE_CONNECTOR_DESCRIPTION,
    CLAUDE_CONNECTOR_NAME,
    formatChatGptConnectorAuthentication,
} from '../profile.js';

export {
    MCP_CONNECTION_DIAGNOSTIC_LIMITS,
    diagnoseMcpOAuthIssuer,
    readMcpConnectionAuthProfile,
} from '../oauth-diagnostics.js';
export {
    checkChatGptConnectorUrl,
    readChatGptConnectorCurrentUrlStatus,
    readChatGptConnectorProfileReport,
    readClaudeConnectorProfileReport,
    readGeminiConnectorProfileReport,
    readMcpConnectionReadiness,
    readMcpPostRestartReadiness,
    summarizeMcpPostRestartReadiness,
} from '../readiness.js';
export { normalizeMcpUrl, validatePublicConnectorUrl } from '#copilot/mcp/public/connection/url';

export { refreshMcpConnectorSmoke } from '../connector-smoke.js';
