// @ts-check
/**
 * ChatGPT host-block diagnostic helpers.
 *
 * @module copilot/mcp/tools/host-blocks
 */

import { defineMcpRawTool, readMcpDescriptorObservationState } from '#copilot/mcp/public/protocol/catalog';
import {
    MCP_TOOL_EXECUTION_LIMITS,
    MCP_TOOL_EXECUTION_LIMITS_VERSION,
    okResult,
} from '#copilot/mcp/public/protocol/tools';
import { z } from 'zod';

const HOST_BLOCK_TEMPLATE = {
    timestamp: '<ISO timestamp>',
    chatgptConversationUrl: '<optional>',
    blockedToolName: '<tool name>',
    blockedToolArgsClass: '<read | plan-read | bounded-write | destructive | validation | url-input | unknown>',
    hostMessage: '<message shown by chatgpt.com>',
    mcpReachedServer: '<true | false | unknown>',
    httpStatus: '<optional HTTP status>',
    wwwAuthenticatePresent: '<true | false | unknown>',
    cloudflareRayIdPresent: '<true | false | unknown>',
    mcpAuditEventPresent: '<true | false | unknown>',
    replacementToolTried: '<optional lower-friction tool>',
    completedAfterReplacement: '<true | false | unknown>',
    notes: '<short observation>',
};

/**
 * @param {unknown} value
 * @returns {boolean | null}
 */
function optionalBoolean(value) {
    return typeof value === 'boolean' ? value : null;
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function optionalHttpStatus(value) {
    return Number.isInteger(value) && Number(value) >= 100 && Number(value) <= 599 ? Number(value) : null;
}

/**
 * @param {{
 *     hostMessage?:string | undefined;
 *     argsShape?:string | undefined;
 *     mcpReachedServer?: boolean | undefined;
 *     httpStatus?: number | undefined;
 *     wwwAuthenticatePresent?: boolean | undefined;
 *     cloudflareRayIdPresent?: boolean | undefined;
 *     mcpAuditEventPresent?: boolean | undefined;
 *     schemaErrorPresent?: boolean | undefined;
 *     toolResultIsError?: boolean | undefined;
 * }} input
 * @returns {{
 *     code: string;
 *     layer: string;
 *     confidence: 'low' | 'medium' | 'high';
 *     severity: 'low' | 'medium' | 'high';
 *     reason: string;
 *     recommendedAlternatives: string[];
 * } | null}
 */
function classifyByEvidence(input) {
    const mcpReachedServer = optionalBoolean(input.mcpReachedServer);
    const httpStatus = optionalHttpStatus(input.httpStatus);
    const wwwAuthenticatePresent = optionalBoolean(input.wwwAuthenticatePresent);
    const cloudflareRayIdPresent = optionalBoolean(input.cloudflareRayIdPresent);
    const mcpAuditEventPresent = optionalBoolean(input.mcpAuditEventPresent);
    const schemaErrorPresent = optionalBoolean(input.schemaErrorPresent);
    const toolResultIsError = optionalBoolean(input.toolResultIsError);
    const descriptorObservation = readMcpDescriptorObservationState();

    const message = input.hostMessage ?? '';
    if (
        mcpReachedServer !== true &&
        mcpAuditEventPresent !== true &&
        !httpStatus &&
        !cloudflareRayIdPresent &&
        /PERMISSION_DENIED/iu.test(message) &&
        /this website is inaccessible/iu.test(message)
    ) {
        const loopback = /localhost|127\.0\.0\.1|loopback|\[::1\]/iu.test(message + ' ' + (input.argsShape ?? ''));
        return {
            code: loopback ? 'GEMINI_HOST_LOOPBACK_URL_BLOCK' : 'GEMINI_HOST_URL_BLOCK',
            layer: 'gemini-host-precall-filter',
            confidence: loopback && mcpReachedServer === false ? 'high' : 'medium',
            severity: 'medium',
            reason: 'The host appears to have rejected a URL before dispatch. Check host access policy and the MCP audit before retrying.',
            recommendedAlternatives: ['Confirm host permissions. Use a local editor for blocked content.'],
        };
    }
    if (
        mcpReachedServer === false &&
        schemaErrorPresent === true &&
        descriptorObservation.status !== 'listed-this-generation'
    ) {
        return {
            code: 'LIKELY_STALE_CHATGPT_ACTION_SNAPSHOT',
            layer: 'chatgpt-host-schema',
            confidence: 'high',
            severity: 'medium',
            reason: 'The host rejected the input before MCP while this origin generation has not observed a fresh tools/list. A stale ChatGPT approved-action snapshot is plausible, but the origin cannot observe that administrative state directly; use Refresh/review before attributing the failure to MCP runtime drift.',
            recommendedAlternatives: ['mcp_capabilities_summary view=status', 'mcp_capabilities_summary'],
        };
    }

    if (mcpReachedServer === false) {
        if (cloudflareRayIdPresent === true || httpStatus === 502 || httpStatus === 503 || httpStatus === 504) {
            return {
                code: 'CLOUDFLARE_OR_TUNNEL_BLOCK',
                layer: 'cloudflare-or-network',
                confidence: 'high',
                severity: 'medium',
                reason: 'The MCP handler was not reached and network/Cloudflare evidence is present.',
                recommendedAlternatives: ['mcp_tunnel_status', 'mcp_connection_readiness view=current-url'],
            };
        }
        return {
            code: 'CHATGPT_HOST_PRECALL_BLOCK',
            layer: 'chatgpt-host',
            confidence: 'high',
            severity: 'medium',
            reason: 'The MCP server did not receive the call, so the block happened before the MCP handler.',
            recommendedAlternatives: [
                'mcp_capabilities_summary view=status',
                'mcp_capabilities_summary',
                'mcp_host_block_diagnostics',
            ],
        };
    }
    if (httpStatus === 401 || wwwAuthenticatePresent === true) {
        return {
            code: 'MCP_AUTH_CHALLENGE_OR_REAUTH',
            layer: 'mcp-oauth-auth',
            confidence: 'high',
            severity: 'medium',
            reason: 'The request reached the MCP/auth layer and received an OAuth challenge or 401.',
            recommendedAlternatives: ['mcp_connection_readiness view=auth-profile', 'mcp_oauth_issuer_diagnostics'],
        };
    }
    if (schemaErrorPresent === true || httpStatus === 400 || httpStatus === 422) {
        return {
            code: 'MCP_SCHEMA_OR_ARGUMENT_REJECTION',
            layer: 'mcp-schema',
            confidence: 'high',
            severity: 'low',
            reason: 'The request reached the MCP server but was rejected by schema/argument validation.',
            recommendedAlternatives: ['mcp_capabilities_summary view=status', 'mcp_capabilities_summary'],
        };
    }
    if (mcpAuditEventPresent === true || toolResultIsError === true) {
        return {
            code: 'MCP_TOOL_HANDLER_ERROR',
            layer: 'mcp-tool-handler',
            confidence: mcpAuditEventPresent === true ? 'high' : 'medium',
            severity: 'medium',
            reason: 'The tool reached MCP execution and failed inside the server/tool handler path.',
            recommendedAlternatives: ['mcp_runtime_health', 'mcp_validation_dashboard'],
        };
    }
    if (mcpReachedServer === true) {
        return {
            code: 'MCP_REACHED_UNCLEAR_FAILURE',
            layer: 'mcp-or-downstream',
            confidence: 'medium',
            severity: 'medium',
            reason: 'The call reached MCP, but available evidence is insufficient to isolate auth, schema, handler or downstream failure.',
            recommendedAlternatives: [
                'mcp_runtime_health',
                'mcp_tunnel_status',
                'mcp_connection_readiness view=auth-profile',
            ],
        };
    }
    return null;
}

/**
 * @param {{ toolName?: string | undefined; hostMessage?: string | undefined; operationKind?: string | undefined; argsShape?: string | undefined }} input
 * @returns {{
 *     code: string;
 *     layer: string;
 *     confidence: 'low' | 'medium' | 'high';
 *     severity: 'low' | 'medium' | 'high';
 *     reason: string;
 *     recommendedAlternatives: string[];
 * }}
 */
function classifyHostBlock(input) {
    const toolName = String(input.toolName ?? '').toLowerCase();
    const message = String(input.hostMessage ?? '').toLowerCase();
    const operationKind = String(input.operationKind ?? '').toLowerCase();
    const argsShape = String(input.argsShape ?? '').toLowerCase();

    if (message.includes('network') || message.includes('connection') || message.includes('mcp_network_error')) {
        return {
            code: 'HOST_NETWORK_OR_TUNNEL',
            severity: 'medium',
            layer: 'chatgpt-host',
            confidence: 'medium',
            reason: 'The host reported a network-level connector failure, usually outside tool metadata.',
            recommendedAlternatives: ['mcp_connection_readiness view=current-url', 'mcp_tunnel_status'],
        };
    }
    if (toolName.includes('url_check') || argsShape.includes('url')) {
        return {
            code: 'HOST_URL_INPUT_BLOCK',
            layer: 'chatgpt-host',
            confidence: 'medium',
            severity: 'medium',
            reason: 'The host may dislike public URL arguments in tool inputs.',
            recommendedAlternatives: ['mcp_connection_readiness view=current-url', 'mcp_tunnel_status'],
        };
    }
    if (toolName === 'repo_tree' && (argsShape.includes('showhidden') || argsShape.includes('hidden'))) {
        return {
            code: 'HOST_HIDDEN_LISTING_BLOCK',
            layer: 'chatgpt-host',
            confidence: 'medium',
            severity: 'medium',
            reason: 'The host may treat hidden file listing as sensitive even when the MCP redacts protected names.',
            recommendedAlternatives: ['repo_root_redaction_status', 'repo_tree path="." without showHidden'],
        };
    }
    if (toolName.includes('remove') || toolName.includes('delete') || operationKind.includes('destructive')) {
        return {
            code: 'HOST_DESTRUCTIVE_BLOCK',
            layer: 'chatgpt-host',
            confidence: 'medium',
            severity: 'high',
            reason: 'The host classified the requested action as destructive.',
            recommendedAlternatives: ['repo_quarantine_file', 'repo_apply_file_batch'],
        };
    }
    if (toolName.includes('run_') || toolName.includes('validator') || operationKind.includes('validation')) {
        return {
            code: 'HOST_VALIDATION_JOB_BLOCK',
            layer: 'chatgpt-host',
            confidence: 'medium',
            severity: 'medium',
            reason: 'The host blocked starting a validation job.',
            recommendedAlternatives: ['run_copilot_validator', 'mcp_validation_dashboard'],
        };
    }
    if (toolName.endsWith('_plan') || operationKind.includes('plan')) {
        return {
            code: 'HOST_PLAN_READ_BLOCK',
            layer: 'chatgpt-host',
            confidence: 'medium',
            severity: 'low',
            reason: 'A read-only planning call was blocked; this is likely host-side heuristic friction.',
            recommendedAlternatives: ['mcp_capabilities_summary', 'mcp_capabilities_summary view=session'],
        };
    }
    return {
        code: 'HOST_BLOCK_UNCLASSIFIED',
        layer: 'unknown',
        confidence: 'low',
        severity: 'medium',
        reason: 'The available evidence is insufficient to isolate the blocking layer.',
        recommendedAlternatives: [
            'mcp_capabilities_summary view=status',
            'mcp_capabilities_summary',
            'mcp_connection_readiness',
        ],
    };
}

/**
 * @type {import('#copilot/mcp/public/protocol/catalog').McpRawToolDefinition}
 */
export const mcpHostBlockDiagnosticsTool = defineMcpRawTool({
    name: 'mcp_host_block_diagnostics',
    title: 'MCP host block diagnostics',
    description:
        'Classify a ChatGPT host-side MCP block and return lower-friction replacement tools plus a stable audit template. Does not persist anything.',
    inputSchema: {
        toolName: z.string().optional()['describe']('Tool name ChatGPT tried to call when the host blocked it.'),
        hostMessage: z.string().optional()['describe']('Host/UI error text shown by ChatGPT.'),
        operationKind: z
            .string()
            .optional()
            ['describe']('Optional coarse kind: read, plan-read, bounded-write, destructive, validation, url-input.'),
        argsShape: z
            .string()
            .optional()
            ['describe']('Short non-sensitive description of attempted args, not raw secrets or full file content.'),
        mcpReachedServer: z
            .boolean()
            .optional()
            ['describe']('Whether MCP server logs/metrics/audit show that the call reached MCP.'),
        httpStatus: z.number().int().min(100).max(599).optional()['describe']('Observed HTTP status, if any.'),
        wwwAuthenticatePresent: z
            .boolean()
            .optional()
            ['describe']('Whether a WWW-Authenticate challenge was observed.'),
        cloudflareRayIdPresent: z
            .boolean()
            .optional()
            ['describe']('Whether Cloudflare response metadata, such as a Ray ID, was observed.'),
        mcpAuditEventPresent: z
            .boolean()
            .optional()
            ['describe']('Whether MCP audit/log/metrics recorded the attempted tool call.'),
        schemaErrorPresent: z
            .boolean()
            .optional()
            ['describe']('Whether the error was an input schema or argument validation failure.'),
        toolResultIsError: z.boolean().optional()['describe']('Whether MCP returned a tool result with isError=true.'),
    },

    handler: async ({
        toolName,
        hostMessage,
        operationKind,
        argsShape,
        mcpReachedServer,
        httpStatus,
        wwwAuthenticatePresent,
        cloudflareRayIdPresent,
        mcpAuditEventPresent,
        schemaErrorPresent,
        toolResultIsError,
    }) => {
        const evidenceClassification = classifyByEvidence({
            hostMessage,
            argsShape,
            mcpReachedServer,
            httpStatus,
            wwwAuthenticatePresent,
            cloudflareRayIdPresent,
            mcpAuditEventPresent,
            schemaErrorPresent,
            toolResultIsError,
        });
        const classification =
            evidenceClassification ?? classifyHostBlock({ toolName, hostMessage, operationKind, argsShape });
        const descriptorObservation = readMcpDescriptorObservationState();
        const projectionDiagnosis = {
            status:
                classification.code === 'LIKELY_STALE_CHATGPT_ACTION_SNAPSHOT'
                    ? 'refresh-review-recommended'
                    : descriptorObservation.status === 'listed-this-generation'
                      ? 'origin-observed-descriptor-list'
                      : 'origin-descriptor-list-unverified',
            executionLimitsVersion: MCP_TOOL_EXECUTION_LIMITS_VERSION,
            executionLimits: MCP_TOOL_EXECUTION_LIMITS,
            descriptorObservation,
            hostRefreshRecommended: classification.code === 'LIKELY_STALE_CHATGPT_ACTION_SNAPSHOT',
        };
        return okResult({
            success: true,
            classification,
            projectionDiagnosis,
            observed: {
                toolName: toolName ?? null,
                operationKind: operationKind ?? null,
                argsShape: argsShape ?? null,
                hostMessagePresent: typeof hostMessage === 'string' && hostMessage.length > 0,
                mcpReachedServer: mcpReachedServer ?? null,
                httpStatus: httpStatus ?? null,
                wwwAuthenticatePresent: wwwAuthenticatePresent ?? null,
                cloudflareRayIdPresent: cloudflareRayIdPresent ?? null,
                mcpAuditEventPresent: mcpAuditEventPresent ?? null,
                schemaErrorPresent: schemaErrorPresent ?? null,
                toolResultIsError: toolResultIsError ?? null,
            },
            auditTemplate: HOST_BLOCK_TEMPLATE,
            nextSteps: [
                'Prefer the recommendedAlternatives list before retrying the blocked tool.',
                classification.code === 'LIKELY_STALE_CHATGPT_ACTION_SNAPSHOT'
                    ? 'Do not add a plan call just to work around schema rejection. Compare mcp_capabilities_summary view=status origin capability truth, then use the ChatGPT app/action Refresh or administrative review flow when the approved action snapshot may be stale; reconnect alone is not evidence of snapshot refresh.'
                    : 'Prefer dryRun/preview on the canonical owner when available; use a separate *_plan tool only when it provides distinct functionality. Planning is not a generic recovery step.',
                'If the block is network/tunnel related, verify the permanent connector/tunnel state before changing transport or DNS.',
                'Record the auditTemplate fields in the external ChatGPT audit report.',
            ],
        });
    },
});
