import { projectSession } from './project-session.js';
// @ts-check
/**
 * src/copilot/lib/session.js
 *
 * Lib pura para operacoes de sessao Copilot SDK. Abstrai createSession/resumeSession/listSessions/deleteSession com:
 *
 * - suporte a cliUrl (PM2 - conecta em processo CLI ja existente)
 * - configuracao de infiniteSessions
 * - injecao de systemMessage configuravel
 * - persistencia de estado (delegada ao session-manager.js)
 *
 * @module copilot/lib/session
 * @see EventBus
 * @see module:copilot/session-initializer
 * @see module:copilot/lib/sdk-client
 * @see module:copilot/config/session-config
 */

import { sleep } from '#copilot/infra/public/concurrency/resilience';
import { toError } from '#copilot/infra/public/platform/error';
import { tcpConnection } from './client-options.js';
import { CopilotClient } from '@microsoft/copilot-sdk';
import { DEFAULT_MODEL, INFINITE_SESSION_DEFAULTS, REASONING_EFFORTS } from '../constants.js';
import { getSdkErrorFingerprint, getSdkRecoveryPolicy, toSdkOperationError } from '../errors.js';
import { log } from '../logger.js';
import { emitSdkOperationMetric } from '../telemetry/operation-metrics.js';
import { createConfiguredPermissionHandler } from './permission-controller.js';
/**
 * @typedef {import('@microsoft/copilot-sdk').CopilotSession} CopilotSession
 *
 * @typedef {import('../types.js').SessionConfig} SessionConfig
 *
 * @typedef {import('@microsoft/copilot-sdk').PermissionHandler} PermissionHandler
 *
 * @typedef {import('@microsoft/copilot-sdk').Tool[]} ToolList
 *
 * @typedef {'low' | 'medium' | 'high' | 'xhigh'} ReasoningEffortLevel
 */

/** @typedef {{ sessionId: string }} SessionIdentityPort */

/**
 * @template {SessionIdentityPort} TSession
 * @typedef {{
 *     start?: (() => Promise<void>) | undefined;
 *     createSession: (config: import('@microsoft/copilot-sdk').CreateSessionOptions) => Promise<TSession>;
 *     resumeSession: (
 *         sessionId: string,
 *         config: import('@microsoft/copilot-sdk').ResumeSessionOptions,
 *     ) => Promise<TSession>;
 *     listSessions: (
 *         filter?: import('@microsoft/copilot-sdk').SessionListFilter,
 *     ) => Promise<import('@microsoft/copilot-sdk').SessionMetadata[]>;
 *     deleteSession: (sessionId: string) => Promise<void>;
 * }} SessionLifecycleClientPort
 */

/** @typedef {{ sessionId: string; disconnect: () => Promise<void> }} DisconnectSessionPort */

/**
 * Resolve `model: "auto"` sem depender estaticamente do pacote de models.
 *
 * Mantido como utilitário explícito para fluxos que precisam de um modelo concreto. A criação/retomada canônica de
 * sessão preserva `model: "auto"` para que o próprio SDK possa aplicar a política nativa de roteamento/quota.
 *
 * @param {string} model
 * @param {string} [fallback='auto'] Default is `'auto'`
 * @returns {Promise<string>}
 */
export async function resolveSessionCreateModel(model, fallback = DEFAULT_MODEL) {
    void fallback;
    if (model !== 'auto') return model;
    return 'auto';
}

/**
 * @typedef {Object} InfiniteSessionOptions
 * @property {boolean} [enabled] - Habilitar InfiniteSession
 * @property {number} [backgroundCompactionThreshold] - Fator 0..1 para compactacao em background
 * @property {number} [bufferExhaustionThreshold] - Fator 0..1 para exaustao de buffer
 */

/**
 * @typedef {Object} SystemMessageSection
 * @property {'append' | 'prepend' | 'override'} action - Acao sobre a secao
 * @property {string} content - Conteudo da secao
 */

/**
 * @typedef {Object} SessionCreateOptions
 * @property {string} [name]
 * @property {string} [sessionId] - ID customizado da sessão
 * @property {string} [model] - Modelo LLM (ex: 'gpt-4.1', 'claude-sonnet-4-5')
 * @property {string} [clientName] - Identificador do client no User-Agent do SDK
 * @property {ReasoningEffortLevel} [reasoningEffort] - Esforco de reasoning (modelos compatíveis)
 * @property {PermissionHandler} [onPermissionRequest] - Handler de permissões (default configurável; efetivo:
 *   approve_all)
 * @property {SessionConfig['onUserInputRequest']} [onUserInputRequest] - Handler de input interativo do usuario
 * @property {SessionConfig['onElicitationRequest']} [onElicitationRequest] - Handler de elicitation/form UI do SDK
 * @property {SessionConfig['hooks']} [hooks] - SessionHooks: onPreToolUse, onPostToolUse, onSessionStart, etc.
 * @property {ToolList} [tools] - Custom Tools a registrar na sessao
 * @property {SessionConfig['commands']} [commands] - Slash commands registrados na sessão
 * @property {InfiniteSessionOptions} [infiniteSessions] - Configuracao de InfiniteSession
 * @property {boolean | object} [systemMessage] - false para desabilitar, objeto para customizar
 * @property {string} [systemMessageContent] - Conteudo a injetar em guidelines.append
 * @property {string} [workingDirectory] - Diretorio de trabalho da sessao
 * @property {SessionConfig['modelCapabilities']} [modelCapabilities] - Overrides granulares de capabilities do modelo
 * @property {boolean} [enableConfigDiscovery] - Descobrir MCP/skills/configs a partir do workingDirectory
 * @property {boolean} [includeSubAgentStreamingEvents] - Incluir deltas de streaming de subagentes
 * @property {Record<string, import('@microsoft/copilot-sdk').MCPServerConfig>} [mcpServers] - MCP servers para a sessao
 * @property {import('@microsoft/copilot-sdk').CustomAgentConfig[]} [customAgents] - Agentes customizados
 * @property {SessionConfig['defaultAgent']} [defaultAgent] - Configuração do agente default da sessão
 * @property {boolean} [streaming] - Habilitar streaming (default: true)
 * @property {string[]} [availableTools] - Lista de tools permitidas (overrides excludedTools)
 * @property {string[]} [excludedTools] - Lista de tools desabilitadas
 * @property {SessionConfig['provider']} [provider] - Provider/BYOK por sessão
 * @property {string} [configDir] - Alias local legado para `configDirectory`
 * @property {string} [configDirectory] - Diretório de configuração do SDK
 * @property {SessionConfig['onEvent']} [onEvent] - Handler de eventos genéricos do SDK
 * @property {string} [agent] - Agente customizado a selecionar na sessao
 * @property {string[]} [skillDirectories] - Diretórios de skills customizadas
 * @property {string[]} [disabledSkills] - Skills a desabilitar
 * @property {string} [gitHubToken] - Token GitHub por sessão (multitenancy/session-level auth)
 * @property {SessionConfig['createSessionFsProvider']} [createSessionFsHandler] - Alias local legado de SessionFs
 * @property {SessionConfig['createSessionFsProvider']} [createSessionFsProvider] - Factory de SessionFs por sessão
 */

/**
 * @typedef {Object} SessionResumeOptions
 * @property {string} [clientName] - Identificador do client no User-Agent do SDK
 * @property {string} [model] - Modelo alvo da sessão retomada, quando suportado
 * @property {ReasoningEffortLevel} [reasoningEffort] - Esforço de reasoning para a sessão retomada
 * @property {import('@microsoft/copilot-sdk').ReasoningSummary} [reasoningSummary] - Nível de sumarização do reasoning
 * @property {import('@microsoft/copilot-sdk').ContextTier} [contextTier] - Tier de contexto solicitado ao SDK
 * @property {PermissionHandler} [onPermissionRequest]
 * @property {SessionConfig['onUserInputRequest']} [onUserInputRequest]
 * @property {SessionConfig['onElicitationRequest']} [onElicitationRequest]
 * @property {SessionConfig['hooks']} [hooks]
 * @property {ToolList} [tools]
 * @property {SessionConfig['commands']} [commands]
 * @property {InfiniteSessionOptions} [infiniteSessions] - Configuração de InfiniteSession
 * @property {boolean | object} [systemMessage]
 * @property {string} [systemMessageContent]
 * @property {string} [workingDirectory] - Diretório de trabalho da sessão
 * @property {SessionConfig['modelCapabilities']} [modelCapabilities] - Overrides granulares de capabilities do modelo
 * @property {boolean} [enableConfigDiscovery] - Descobrir MCP/skills/configs a partir do workingDirectory
 * @property {boolean} [includeSubAgentStreamingEvents] - Incluir deltas de streaming de subagentes
 * @property {Record<string, import('@microsoft/copilot-sdk').MCPServerConfig>} [mcpServers] - MCP servers da sessão
 * @property {import('@microsoft/copilot-sdk').CustomAgentConfig[]} [customAgents] - Agentes customizados
 * @property {SessionConfig['defaultAgent']} [defaultAgent] - Configuração do agente default da sessão
 * @property {boolean} [streaming]
 * @property {string[]} [availableTools] - Lista de tools permitidas
 * @property {string[]} [excludedTools] - Lista de tools desabilitadas
 * @property {SessionConfig['provider']} [provider] - Provider/BYOK da sessão retomada
 * @property {string} [configDir] - Alias local legado para `configDirectory`
 * @property {string} [configDirectory] - Diretório de configuração
 * @property {SessionConfig['onEvent']} [onEvent] - Handler de eventos genéricos
 * @property {string} [agent] - Agente customizado a selecionar
 * @property {string[]} [skillDirectories] - Diretórios de skills
 * @property {string[]} [disabledSkills] - Skills a desabilitar
 * @property {string} [gitHubToken] - Token GitHub por sessão
 * @property {SessionConfig['createSessionFsProvider']} [createSessionFsHandler] - Alias local legado de SessionFs
 * @property {SessionConfig['createSessionFsProvider']} [createSessionFsProvider] - Factory de SessionFs por sessão
 * @property {boolean} [disableResume] - Alias local legado para `suppressResumeEvent`
 * @property {boolean} [suppressResumeEvent] - Se true, reconecta sem emitir session.resume
 * @property {boolean} [continuePendingWork] - Continua prompts/tools pendentes ao retomar
 */

/**
 * @template {SessionIdentityPort} TSession
 * @typedef {Object} SessionResult
 * @property {TSession} session - Sessao criada ou retomada
 * @property {boolean} isResumed - true se foi retomada, false se criada
 * @property {string} sessionId - ID da sessao
 * @property {string | undefined} [model] - Modelo efetivamente aplicado à sessão
 * @property {ReasoningEffortLevel | undefined} [reasoningEffort] - Reasoning effort efetivamente aplicado
 */

/**
 * @param {unknown} client
 * @param {string} caller
 * @param {'createSession' | 'resumeSession' | 'listSessions' | 'deleteSession'} capability
 * @returns {void}
 */
function assertClient(client, caller, capability) {
    const candidate = client && typeof client === 'object' ? /** @type {Record<string, unknown>} */ (client) : null;
    if (!candidate || typeof candidate[capability] !== 'function') {
        throw new TypeError(`[lib/session/${caller}] client inválido ou sem capacidade '${capability}'.`);
    }
}

/**
 * @param {unknown} session
 * @param {string} caller
 * @returns {asserts session is DisconnectSessionPort}
 */
function assertSession(session, caller) {
    if (
        !session ||
        typeof session !== 'object' ||
        !('sessionId' in session) ||
        typeof session.sessionId !== 'string' ||
        session.sessionId.length === 0 ||
        !('disconnect' in session) ||
        typeof session.disconnect !== 'function'
    ) {
        throw new TypeError(`[lib/session/${caller}] sessão inválida ou sem capacidade de disconnect.`);
    }
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
async function wait(ms) {
    await sleep(ms);
}

/**
 * @param {{ start?: (() => Promise<void>) | undefined }} client
 * @param {string} operation
 * @returns {Promise<void>}
 */
async function reconnectClientBestEffort(client, operation) {
    if (typeof client.start !== 'function') return;
    try {
        await client.start();
        log('INFO', `[lib/session] ${operation}: reconnect best-effort concluído via client.start().`);
    } catch (error) {
        log('WARN', `[lib/session] ${operation}: reconnect best-effort falhou: ${toError(error).message}`);
    }
}

/**
 * Padrões de mensagem SDK que indicam que a sessão simplesmente não existe mais no backend (expirou ou o CLI foi
 * reiniciado), tornando a falha de resume um comportamento esperado. Cobrir variações de inglês e português usadas pelo
 * SDK e CLI Copilot.
 */
const EXPECTED_RESUME_MISS_PATTERNS = [
    'session not found',
    'sessao nao encontrada',
    'sessão não encontrada',
    'session expired',
    'session invalid',
    'invalid session',
    'unknown session',
    'session does not exist',
    'no session with id',
    'no such session',
    'session is not active',
];

const SESSION_BASE_PASSTHROUGH_KEYS = Object.freeze([
    'openCanvases',
    'sessionLimits',
    'reasoningSummary',
    'contextTier',
    'largeOutput',
    'enableSessionTelemetry',
    'skipCustomInstructions',
    'customAgentsLocalOnly',
    'coauthorEnabled',
    'manageScheduleEnabled',
    'enableMcpApps',
    'canvases',
    'requestCanvasRenderer',
    'requestExtensions',
    'extensionSdkPath',
    'extensionInfo',
    'onExitPlanModeRequest',
    'onAutoModeSwitchRequest',
    'mcpOAuthTokenStorage',
    'pluginDirectories',
    'instructionDirectories',
    'skipEmbeddingRetrieval',
    'embeddingCacheStorage',
    'organizationCustomInstructions',
    'enableOnDemandInstructionDiscovery',
    'enableFileHooks',
    'enableHostGitOperations',
    'enableSessionStore',
    'enableSkills',
    'remoteSession',
]);

/**
 * Sessões persistidas podem expirar no backend do SDK entre boots. Nesse caso `resumeOrCreate()` vai criar uma nova
 * sessão logo em seguida; a falha continua sendo métrica de lifecycle, mas não deve aparecer como erro fatal na UX.
 *
 * Cobre: mensagens explícitas de "não encontrado", HTTP 404/410 e variações de expiração/invalidação de sessão.
 *
 * @param {'session.create' | 'session.resume'} operation
 * @param {unknown} error
 * @returns {boolean}
 */
function isExpectedResumeMiss(operation, error) {
    if (operation !== 'session.resume') return false;
    const fp = getSdkErrorFingerprint(error);
    // HTTP 404 (not found) e 410 (gone) são sempre misses esperados em resume
    if (fp.status === 404 || fp.status === 410) return true;
    const haystack = `${fp.code} ${fp.errorType} ${fp.message}`.toLowerCase();
    return EXPECTED_RESUME_MISS_PATTERNS.some((pattern) => haystack.includes(pattern));
}

/**
 * Only an absent session permits replacing its persisted identity. A provider 404,
 * invalid session configuration or transport failure is insufficient evidence.
 * @param {unknown} error
 */
export function isSdkSessionMissing(error) {
    const cause = error instanceof Error && error.cause !== undefined ? error.cause : error;
    const fp = getSdkErrorFingerprint(cause);
    if (fp.status === 401 || fp.status === 403 || fp.status === 429 || (fp.status && fp.status >= 500)) return false;
    const evidence = [fp.code, fp.errorType, fp.message].join(' ').replace(/[_-]/gu, ' ');
    return /\b(?:session (?:not found|expired|does not exist|is not active)|no such session|no session with id|unknown session|invalid session id|sess[aã]o n[aã]o encontrada)\b/iu.test(
        evidence,
    );
}

/**
 * Copia campos oficiais do domínio ainda não modelados na API fluent local.
 *
 * @param {Record<string, unknown>} source
 * @param {Record<string, unknown>} target
 */
function copySessionBasePassthroughOptions(source, target) {
    for (const key of SESSION_BASE_PASSTHROUGH_KEYS) {
        if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
            target[key] = source[key];
        }
    }
}

/**
 * @template T
 * @param {{
 *     client: { start?: (() => Promise<void>) | undefined };
 *     operation: 'session.create' | 'session.resume';
 *     successAttributes?: Record<string, unknown>;
 *     run: () => Promise<T>;
 * }} params
 * @returns {Promise<T>}
 */
async function runSessionLifecycleOperation(params) {
    const startedAt = Date.now();
    emitSdkOperationMetric({
        operation: params.operation,
        status: 'started',
        ...(params.successAttributes ? { attributes: params.successAttributes } : {}),
    });

    const maxAttempts = 2;
    /** @type {unknown} */
    let lastError = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const result = await params.run();
            emitSdkOperationMetric({
                operation: params.operation,
                status: 'succeeded',
                durationMs: Date.now() - startedAt,
                attributes: {
                    ...(params.successAttributes ?? {}),
                    attempt,
                },
            });
            return result;
        } catch (error) {
            lastError = error;
            const policy = getSdkRecoveryPolicy(error, 'session');
            const shouldRetry = policy.retryable && attempt < maxAttempts;
            const expectedResumeMiss = isExpectedResumeMiss(params.operation, error);

            log(
                shouldRetry || expectedResumeMiss ? 'WARN' : 'ERROR',
                `[lib/session] ${params.operation} falhou (attempt=${attempt}/${maxAttempts}, kind=${policy.kind}, retryable=${policy.retryable}, reconnect=${policy.allowReconnect}): ${toError(error).message}`,
            );

            if (shouldRetry) {
                if (policy.allowReconnect) {
                    await reconnectClientBestEffort(params.client, params.operation);
                }
                await wait(policy.backoffMs);
                continue;
            }

            const finalError = toSdkOperationError(params.operation, error);
            emitSdkOperationMetric({
                operation: params.operation,
                status: 'failed',
                durationMs: Date.now() - startedAt,
                attributes: {
                    ...(params.successAttributes ?? {}),
                    attempt,
                    retryable: policy.retryable,
                    allowReconnect: policy.allowReconnect,
                    errorKind: finalError.kind,
                },
            });
            throw finalError;
        }
    }

    const finalError = toSdkOperationError(params.operation, lastError);
    emitSdkOperationMetric({
        operation: params.operation,
        status: 'failed',
        durationMs: Date.now() - startedAt,
        attributes: {
            ...(params.successAttributes ?? {}),
            errorKind: finalError.kind,
        },
    });
    throw finalError;
}

// ─── Helpers internos ─────────────────────────────────────────────────────────

/**
 * Constroi o objeto systemMessage para injecao via SDK.
 *
 * @param {boolean | object | undefined} systemMessageOpt
 * @param {string | undefined} content
 * @returns {object | undefined}
 */
function buildSystemMessageConfig(systemMessageOpt, content) {
    if (systemMessageOpt === false) return undefined;
    if (systemMessageOpt && typeof systemMessageOpt === 'object') return systemMessageOpt;
    if (!content) return undefined;

    // SDK-03 (update): SDK 0.2.0 suporta mode:'customize' com sections e content.
    // Usando mode:'customize' com content equivale ao antigo mode:'append', mas permite
    // future section-level overrides sem quebrar compatibilidade.
    return {
        mode: 'customize',
        content,
    };
}

/**
 * Constroi o objeto InfiniteSession defaults + opcoes do usuario.
 *
 * @param {InfiniteSessionOptions | undefined} opts
 * @returns {object}
 */
function buildInfiniteSessionConfig(opts) {
    return {
        enabled: opts?.enabled ?? true,
        backgroundCompactionThreshold:
            opts?.backgroundCompactionThreshold ?? INFINITE_SESSION_DEFAULTS.BACKGROUND_COMPACTION_THRESHOLD,
        ...(opts?.bufferExhaustionThreshold !== undefined
            ? { bufferExhaustionThreshold: opts.bufferExhaustionThreshold }
            : {}),
    };
}

/**
 * Reasoning effort default aplicado quando `gpt-5-mini` for solicitado explicitamente.
 *
 * @returns {ReasoningEffortLevel}
 */
function getDefaultGpt5MiniReasoningEffort() {
    const configured = process.env['COPILOT_GPT5_MINI_REASONING_EFFORT'];
    const valid = /** @type {ReasoningEffortLevel[]} */ (Object.values(REASONING_EFFORTS));
    if (configured && valid.includes(/** @type {ReasoningEffortLevel} */ (configured))) {
        return /** @type {ReasoningEffortLevel} */ (configured);
    }
    if (configured) {
        log('WARN', `[lib/session] COPILOT_GPT5_MINI_REASONING_EFFORT='${configured}' inválido; usando high.`);
    }
    return REASONING_EFFORTS.HIGH;
}

/**
 * Monta o SessionConfig para createSession/resumeSession, usando objeto tipado com chaves condicionais.
 *
 * @param {SessionCreateOptions | SessionResumeOptions} opts
 * @param {'create' | 'resume'} mode
 * @returns {import('../types.js').SessionConfig | import('../types.js').ResumeSessionConfig}
 */
function buildSessionConfig(opts, mode) {
    if (!opts.onPermissionRequest) {
        const configuredMode = process.env['AGENT_PERMISSION_MODE']?.trim() || 'approve_all';
        log(
            'WARN',
            `[lib/session] onPermissionRequest não fornecido — usando fallback approveAll pela política configurável '${configuredMode}' (default efetivo: approve_all).`,
        );
    }

    /**
     * @type {Partial<import('../types.js').SessionConfig> &
     *     Partial<import('../types.js').ResumeSessionConfig> & { disableResume?: boolean }}
     */
    const cfg = {
        streaming: opts.streaming ?? true,
        onPermissionRequest: opts.onPermissionRequest ?? createConfiguredPermissionHandler(),
    };
    copySessionBasePassthroughOptions(
        /** @type {Record<string, unknown>} */ (opts),
        /** @type {Record<string, unknown>} */ (cfg),
    );

    if (mode === 'create') {
        const co = /** @type {SessionCreateOptions} */ (opts);
        if (co.name !== undefined) cfg.name = co.name;
        if (co.sessionId !== undefined) cfg.sessionId = co.sessionId;
        if (co.model !== undefined) cfg.model = co.model;
        if (co.clientName !== undefined) cfg.clientName = co.clientName;
        if (co.reasoningEffort !== undefined) {
            const valid = /** @type {string[]} */ (Object.values(REASONING_EFFORTS));
            if (!valid.includes(co.reasoningEffort)) {
                log(
                    'WARN',
                    `[lib/session] reasoningEffort '${co.reasoningEffort}' inválido. Valores aceitos: ${valid.join(', ')}`,
                );
            }
            cfg.reasoningEffort = /** @type {ReasoningEffortLevel} */ (co.reasoningEffort);
        }
        if (co.modelCapabilities !== undefined) cfg.modelCapabilities = co.modelCapabilities;
        if (co.enableConfigDiscovery !== undefined) cfg.enableConfigDiscovery = co.enableConfigDiscovery;
        if (co.workingDirectory !== undefined) cfg.workingDirectory = co.workingDirectory;
        if (co.includeSubAgentStreamingEvents !== undefined) {
            cfg.includeSubAgentStreamingEvents = co.includeSubAgentStreamingEvents;
        }
        if (co.mcpServers !== undefined) cfg.mcpServers = co.mcpServers;
        if (co.customAgents !== undefined) cfg.customAgents = co.customAgents;
        if (co.defaultAgent !== undefined) cfg.defaultAgent = co.defaultAgent;
        if (co.availableTools !== undefined) cfg.availableTools = co.availableTools;
        if (co.excludedTools !== undefined) cfg.excludedTools = co.excludedTools;
        if (co.provider !== undefined) cfg.provider = co.provider;
        if (co.configDir !== undefined) cfg.configDirectory = co.configDir;
        if (co.configDirectory !== undefined) cfg.configDirectory = co.configDirectory;
        if (co.onEvent !== undefined) cfg.onEvent = co.onEvent;
        if (co.agent !== undefined) cfg.agent = co.agent;
        if (co.skillDirectories !== undefined) cfg.skillDirectories = co.skillDirectories;
        if (co.disabledSkills !== undefined) cfg.disabledSkills = co.disabledSkills;
        if (co.gitHubToken !== undefined) cfg.gitHubToken = co.gitHubToken;
        if (co.createSessionFsHandler !== undefined) cfg.createSessionFsProvider = co.createSessionFsHandler;
        if (co.createSessionFsProvider !== undefined) cfg.createSessionFsProvider = co.createSessionFsProvider;
        // BUG-HIGH-06 (fix): só aplicar infiniteSessions quando explicitamente fornecido
        // Evita habilitar compaction automática em sessões que não solicitaram (ex: routes/sessions.js)
        if (co.infiniteSessions !== undefined) {
            cfg.infiniteSessions = buildInfiniteSessionConfig(co.infiniteSessions);
        }
    }

    if (opts.onUserInputRequest !== undefined) cfg.onUserInputRequest = opts.onUserInputRequest;
    if (opts.onElicitationRequest !== undefined) cfg.onElicitationRequest = opts.onElicitationRequest;

    // RF-PR-01: compor hooks — onErrorOccurred com retry automático está em buildErrorOccurredHandler() (hooks.js)
    // e é o default de createHooks(). Preservamos hooks do usuário sem sobrescrever.
    if (opts.hooks !== undefined) {
        cfg.hooks = /** @type {NonNullable<SessionConfig['hooks']>} */ ({ ...opts.hooks });
    }

    if (opts.tools !== undefined) cfg.tools = opts.tools;
    if (opts.commands !== undefined) cfg.commands = opts.commands;

    // RF-PR-06: disableResume — reconexão silenciosa sem emitir session.resume
    if (mode === 'resume') {
        const ro = /** @type {SessionResumeOptions} */ (opts);
        if (ro.clientName !== undefined) cfg.clientName = ro.clientName;
        if (ro.model !== undefined) cfg.model = ro.model;
        if (ro.reasoningEffort !== undefined) {
            const valid = /** @type {string[]} */ (Object.values(REASONING_EFFORTS));
            if (!valid.includes(ro.reasoningEffort)) {
                log(
                    'WARN',
                    `[lib/session] reasoningEffort '${ro.reasoningEffort}' inválido. Valores aceitos: ${valid.join(', ')}`,
                );
            }
            cfg.reasoningEffort = /** @type {ReasoningEffortLevel} */ (ro.reasoningEffort);
        }
        if (ro.modelCapabilities !== undefined) cfg.modelCapabilities = ro.modelCapabilities;
        if (ro.enableConfigDiscovery !== undefined) cfg.enableConfigDiscovery = ro.enableConfigDiscovery;
        if (ro.workingDirectory !== undefined) cfg.workingDirectory = ro.workingDirectory;
        if (ro.includeSubAgentStreamingEvents !== undefined) {
            cfg.includeSubAgentStreamingEvents = ro.includeSubAgentStreamingEvents;
        }
        if (ro.mcpServers !== undefined) cfg.mcpServers = ro.mcpServers;
        if (ro.customAgents !== undefined) cfg.customAgents = ro.customAgents;
        if (ro.defaultAgent !== undefined) cfg.defaultAgent = ro.defaultAgent;
        if (ro.availableTools !== undefined) cfg.availableTools = ro.availableTools;
        if (ro.excludedTools !== undefined) cfg.excludedTools = ro.excludedTools;
        if (ro.provider !== undefined) cfg.provider = ro.provider;
        if (ro.configDir !== undefined) cfg.configDirectory = ro.configDir;
        if (ro.configDirectory !== undefined) cfg.configDirectory = ro.configDirectory;
        if (ro.onEvent !== undefined) cfg.onEvent = ro.onEvent;
        if (ro.agent !== undefined) cfg.agent = ro.agent;
        if (ro.skillDirectories !== undefined) cfg.skillDirectories = ro.skillDirectories;
        if (ro.disabledSkills !== undefined) cfg.disabledSkills = ro.disabledSkills;
        if (ro.infiniteSessions !== undefined) {
            cfg.infiniteSessions = buildInfiniteSessionConfig(ro.infiniteSessions);
        }
        if (ro.gitHubToken !== undefined) cfg.gitHubToken = ro.gitHubToken;
        if (ro.createSessionFsHandler !== undefined) cfg.createSessionFsProvider = ro.createSessionFsHandler;
        if (ro.createSessionFsProvider !== undefined) cfg.createSessionFsProvider = ro.createSessionFsProvider;
        if (ro.disableResume !== undefined) cfg.suppressResumeEvent = ro.disableResume;
        if (ro.suppressResumeEvent !== undefined) cfg.suppressResumeEvent = ro.suppressResumeEvent;
        if (ro.continuePendingWork !== undefined) cfg.continuePendingWork = ro.continuePendingWork;
    }

    const systemMsg = buildSystemMessageConfig(opts.systemMessage, opts.systemMessageContent);
    if (systemMsg !== undefined)
        cfg.systemMessage = /** @type {import('@microsoft/copilot-sdk').SystemMessageConfig} */ (systemMsg);

    return /** @type {import('../types.js').SessionConfig | import('../types.js').ResumeSessionConfig} */ (cfg);
}

/**
 * Normaliza model/reasoningEffort para `resumeSession`.
 *
 * Regra arquitetural: `model='auto'` deve chegar ao SDK. Ele é um alvo nativo do Copilot, não só placeholder local; sem
 * isso, sessões retomadas ficam presas em um modelo concreto antigo e não conseguem obedecer a mensagens de quota como
 * “switch to auto model”. Reasoning effort é omitido nesse caso porque o modelo efetivo será decidido pelo SDK.
 *
 * @param {SessionResumeOptions} options
 * @returns {{
 *     model?: string | undefined;
 *     reasoningEffort?: ReasoningEffortLevel | undefined;
 *     reasoningSummary?: import('@microsoft/copilot-sdk').ReasoningSummary | undefined;
 *     contextTier?: import('@microsoft/copilot-sdk').ContextTier | undefined;
 * }}
 */
function normalizeResumeModelSelection(options) {
    const selectedModel = options.model;
    if (selectedModel === 'auto') {
        if (options.reasoningEffort !== undefined) {
            log(
                'INFO',
                '[lib/session] resumeSession: preservando model="auto" nativo e omitindo reasoningEffort até que haja modelo concreto.',
            );
        } else {
            log('INFO', '[lib/session] resumeSession: preservando model="auto" nativo na retomada.');
        }
        return { model: 'auto' };
    }

    if (selectedModel === undefined && options.reasoningEffort !== undefined) {
        log(
            'INFO',
            '[lib/session] resumeSession: reasoningEffort omitido porque nenhuma troca explícita de modelo foi solicitada.',
        );
        return {};
    }

    return {
        ...(selectedModel !== undefined ? { model: selectedModel } : {}),
        ...(options.reasoningEffort !== undefined ? { reasoningEffort: options.reasoningEffort } : {}),
        ...(options.reasoningSummary !== undefined ? { reasoningSummary: options.reasoningSummary } : {}),
        ...(options.contextTier !== undefined ? { contextTier: options.contextTier } : {}),
    };
}

// ─── API publica ──────────────────────────────────────────────────────────────

/**
 * Cria uma nova sessao com o cliente SDK.
 *
 * @example
 *     const { session } = await createSession(client, { model: 'auto' });
 *
 * @template {SessionIdentityPort} TSession
 * @param {SessionLifecycleClientPort<TSession>} client - Cliente com as capacidades de lifecycle consumidas aqui
 * @param {SessionCreateOptions} [opts] - Opcoes de configuracao
 * @returns {Promise<SessionResult<TSession>>}
 * @throws {Error} Se o SDK falhar ao criar sessão
 */
export async function createSession(client, opts) {
    assertClient(client, 'createSession', 'createSession');
    const options = opts ?? {};
    const model = options.model ?? DEFAULT_MODEL;
    let reasoningEffort = options.reasoningEffort;

    if (model === 'auto') {
        log('INFO', '[session] Preservando model="auto" nativo do SDK.');
        if (reasoningEffort !== undefined) {
            log('INFO', '[session] reasoningEffort omitido porque model="auto" será resolvido pelo SDK.');
            reasoningEffort = undefined;
        }
    }

    // Compatibilidade: quando gpt-5-mini for solicitado explicitamente, aplica reasoning default configurável por env.
    if (!reasoningEffort && model === 'gpt-5-mini') {
        reasoningEffort = getDefaultGpt5MiniReasoningEffort();
    }

    /** @type {SessionCreateOptions} */
    const createOptions = { ...options, model };
    if (reasoningEffort !== undefined) {
        createOptions.reasoningEffort = reasoningEffort;
    } else if ('reasoningEffort' in createOptions) {
        delete createOptions.reasoningEffort;
    }
    const config = buildSessionConfig(createOptions, 'create');

    log('INFO', `[lib/session] Criando nova sessao: model='${model}'`);
    const session = await runSessionLifecycleOperation({
        client,
        operation: 'session.create',
        successAttributes: {
            model,
            reasoningEffort: reasoningEffort ?? null,
        },
        run: async () => client.createSession(projectSession(config)),
    });
    log('INFO', `[lib/session] Sessao criada: ${session.sessionId}`);
    return {
        session,
        isResumed: false,
        sessionId: session.sessionId,
        model,
        ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
    };
}

/**
 * Retoma uma sessao existente pelo ID.
 *
 * @example
 *     const { session } = await resumeSession(client, 'abc-123');
 *
 * @template {SessionIdentityPort} TSession
 * @param {SessionLifecycleClientPort<TSession>} client - Cliente com as capacidades de lifecycle consumidas aqui
 * @param {string} sessionId - ID da sessao a retomar
 * @param {SessionResumeOptions} [opts] - Opcoes de configuracao compatíveis com resume
 * @returns {Promise<SessionResult<TSession>>}
 * @throws {Error} Se a sessao nao existir ou estiver expirada
 */
export async function resumeSession(client, sessionId, opts) {
    assertClient(client, 'resumeSession', 'resumeSession');
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
        throw new TypeError('[lib/session/resumeSession] sessionId deve ser string não-vazia.');
    }
    const options = opts ?? {};
    const normalizedSelection = normalizeResumeModelSelection(options);
    /** @type {SessionResumeOptions} */
    const sanitizedOptions = {
        ...options,
        ...(normalizedSelection.model !== undefined ? { model: normalizedSelection.model } : {}),
        ...(normalizedSelection.reasoningEffort !== undefined
            ? { reasoningEffort: normalizedSelection.reasoningEffort }
            : {}),
        ...(normalizedSelection.reasoningSummary !== undefined
            ? { reasoningSummary: normalizedSelection.reasoningSummary }
            : {}),
        ...(normalizedSelection.contextTier !== undefined ? { contextTier: normalizedSelection.contextTier } : {}),
    };
    if (normalizedSelection.model === undefined && 'model' in sanitizedOptions) {
        delete sanitizedOptions.model;
    }
    if (normalizedSelection.reasoningEffort === undefined && 'reasoningEffort' in sanitizedOptions) {
        delete sanitizedOptions.reasoningEffort;
    }
    if (normalizedSelection.reasoningSummary === undefined && 'reasoningSummary' in sanitizedOptions) {
        delete (/** @type {Record<string, unknown>} */ (sanitizedOptions)['reasoningSummary']);
    }
    if (normalizedSelection.contextTier === undefined && 'contextTier' in sanitizedOptions) {
        delete (/** @type {Record<string, unknown>} */ (sanitizedOptions)['contextTier']);
    }
    const config = buildSessionConfig(sanitizedOptions, 'resume');

    log('INFO', `[lib/session] Retomando sessao: ${sessionId}`);
    const session = await runSessionLifecycleOperation({
        client,
        operation: 'session.resume',
        successAttributes: {
            sessionId,
            model: normalizedSelection.model ?? null,
            reasoningEffort: normalizedSelection.reasoningEffort ?? null,
            reasoningSummary: normalizedSelection.reasoningSummary ?? null,
            contextTier: normalizedSelection.contextTier ?? null,
            suppressResumeEvent: Boolean(/** @type {{ suppressResumeEvent?: boolean }} */ (config).suppressResumeEvent),
        },
        run: async () => client.resumeSession(sessionId, projectSession(config)),
    });
    log('INFO', `[lib/session] Sessao retomada: ${session.sessionId}`);
    return {
        session,
        isResumed: true,
        sessionId: session.sessionId,
        ...(normalizedSelection.model !== undefined ? { model: normalizedSelection.model } : {}),
        ...(normalizedSelection.reasoningEffort !== undefined
            ? { reasoningEffort: normalizedSelection.reasoningEffort }
            : {}),
    };
}

/**
 * Tenta retomar uma sessao; se a sessão não existir mais, cria uma nova. Padrao usado pelo session-manager para persistencia entre
 * reinicializacoes.
 *
 * @template {SessionIdentityPort} TSession
 * @param {SessionLifecycleClientPort<TSession>} client - Cliente com as capacidades de lifecycle consumidas aqui
 * @param {string | null | undefined} existingSessionId - ID da sessao persistida (ou null)
 * @param {SessionCreateOptions} [opts] - Opcoes usadas tanto para resume quanto para create
 * @returns {Promise<SessionResult<TSession>>}
 */
export async function resumeOrCreate(client, existingSessionId, opts) {
    if (existingSessionId) {
        try {
            const result = await resumeSession(client, existingSessionId, opts);
            return result;
        } catch (e) {
            if (!isSdkSessionMissing(e)) throw e;
            log(
                'WARN',
                `[lib/session] Falha ao retomar '${existingSessionId}': ${toError(e).message}. Criando nova sessao.`,
            );
        }
    }
    return createSession(client, opts);
}

/**
 * Lista todas as sessoes ativas no cliente.
 *
 * @param {SessionLifecycleClientPort<SessionIdentityPort>} client - Cliente com as capacidades de lifecycle consumidas
 *   aqui
 * @param {import('@microsoft/copilot-sdk').SessionListFilter} [filter] - Filtro opcional
 * @returns {Promise<import('@microsoft/copilot-sdk').SessionMetadata[]>}
 * @throws {Error} Se a comunicação com o SDK falhar
 */
export async function listSessions(client, filter) {
    assertClient(client, 'listSessions', 'listSessions');
    try {
        return await client.listSessions(filter);
    } catch (error) {
        throw toSdkOperationError('session.list', error);
    }
}

/**
 * Remove uma sessao pelo ID.
 *
 * @param {SessionLifecycleClientPort<SessionIdentityPort>} client - Cliente com as capacidades de lifecycle consumidas
 *   aqui
 * @param {string} sessionId - ID da sessao a remover
 * @returns {Promise<void>}
 * @throws {Error} Se a comunicação com o SDK falhar
 */
export async function deleteSession(client, sessionId) {
    assertClient(client, 'deleteSession', 'deleteSession');
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
        throw new TypeError('[lib/session/deleteSession] sessionId deve ser string não-vazia.');
    }
    try {
        await client.deleteSession(sessionId);
    } catch (error) {
        throw toSdkOperationError('session.delete', error);
    }
    log('INFO', `[lib/session] Sessao removida: ${sessionId}`);
}

/**
 * Desconecta uma sessao ativa (sem remover do servidor).
 *
 * @param {unknown} session - Sessao a desconectar
 * @returns {Promise<void>}
 * @throws {Error} Se a sessão já estiver desconectada ou comunicação falhar
 */
export async function disconnectSession(session) {
    assertSession(session, 'disconnectSession');
    log('INFO', `[lib/session] Desconectando sessao: ${session.sessionId}`);
    try {
        await session.disconnect();
    } catch (error) {
        throw toSdkOperationError('session.disconnect', error);
    }
    log('INFO', `[lib/session] Sessao desconectada: ${session.sessionId}`);
}

/**
 * Cria um CopilotClient conectado a um processo CLI externo (modo PM2 / cliUrl). Nao inicia um novo processo — conecta
 * no URL fornecido.
 *
 * @example
 *     // PM2 roda o CLI em background; aqui nos conectamos sem iniciar novo processo.
 *     const client = createClientFromCliUrl('http://localhost:3100');
 *
 * @param {string} cliUrl - URL do processo CLI ja em execucao (ex: 'http://localhost:3100')
 * @returns {CopilotClient}
 */
export function createClientFromCliUrl(cliUrl) {
    if (typeof cliUrl !== 'string' || cliUrl.length === 0) {
        throw new TypeError('[lib/session/createClientFromCliUrl] cliUrl deve ser string não-vazia.');
    }
    log('INFO', `[lib/session] Conectando ao CLI externo: ${cliUrl}`);
    return new CopilotClient({ mode: 'coding-agent', runtime: tcpConnection(cliUrl) });
}

/** @internal Expõe funções internas para testes unitários. */
export const __test__ = { isExpectedResumeMiss, EXPECTED_RESUME_MISS_PATTERNS };
