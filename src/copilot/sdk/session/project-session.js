import { defined } from './defined.js';
// @ts-check
/** Project domain options at the only outbound create/resume boundary.
 * @param {import('../types.js').SessionConfig & import('../types.js').ResumeSessionConfig} c
 * @returns {import('@microsoft/copilot-sdk').CreateSessionOptions & import('@microsoft/copilot-sdk').ResumeSessionOptions}
 */
export function projectSession(c) {
    const {
        provider,
        model,
        sessionId,
        clientName,
        workingDirectory,
        enableConfigDiscovery,
        configDirectory,
        systemMessage,
        suppressResumeEvent,
        continuePendingWork,
    } = c;
    if (provider && (!model || model === 'auto')) throw new Error('BYOK requer um modelo explícito do Model Gateway.');
    const name = 'gateway';
    const options = defined({
        git: defined({ coauthorEnabled: c.coauthorEnabled, enableHostGitOperations: c.enableHostGitOperations }),
        instructions: defined({
            skipCustomInstructions: c.skipCustomInstructions,
            organizationText: c.organizationCustomInstructions,
            onDemandDiscovery: c.enableOnDemandInstructionDiscovery,
            directories: c.instructionDirectories,
        }),
        plugins: defined({ directories: c.pluginDirectories }),
        extensions: defined({ identity: c.extensionInfo, sdkPath: c.extensionSdkPath, enabled: c.requestExtensions }),
        name: c.name,
        sessionId,
        clientName,
        workingDirectory,
        enableConfigDiscovery,
        configDirectory,
        systemMessage,
        suppressResumeEvent,
        continuePendingWork,
        model: provider ? name + '/' + model : model,
        inference: defined({
            reasoningEffort: c.reasoningEffort,
            reasoningSummary: c.reasoningSummary,
            contextTier: c.contextTier,
            capabilities: c.modelCapabilities,
            ...(provider && model
                ? {
                      providers: [{ ...provider, name }],
                      models: [{ id: model, provider: name, wireModel: model }],
                      defaultProvider: name,
                  }
                : { defaultProvider: null }),
        }),
        events: defined({
            streaming: c.streaming,
            onEvent: c.onEvent,
            includeSubAgentStreamingEvents: c.includeSubAgentStreamingEvents,
        }),
        tools: defined({
            manageScheduleEnabled: c.manageScheduleEnabled,
            largeOutput: c.largeOutput,
            definitions: c.tools,
            availableTools: c.availableTools,
            excludedTools: c.excludedTools,
        }),
        interaction: defined({
            onAutoModeSwitchRequest: c.onAutoModeSwitchRequest,
            onExitPlanModeRequest: c.onExitPlanModeRequest,
            onUserInputRequest: c.onUserInputRequest,
            onElicitationRequest: c.onElicitationRequest,
            commands: c.commands,
        }),
        permissions: defined({ onRequest: c.onPermissionRequest }),
        hooks: defined({ enableRepositoryHooks: c.enableFileHooks, handlers: c.hooks }),
        agents: defined({
            localDiscoveryOnly: c.customAgentsLocalOnly,
            definitions: c.customAgents,
            default: c.defaultAgent,
            selected: c.agent,
        }),
        state: defined({
            embeddingCacheStorage: c.embeddingCacheStorage,
            enableCrossSessionStore: c.enableSessionStore,
            skipEmbeddingRetrieval: c.skipEmbeddingRetrieval,
            createSessionFsProvider: c.createSessionFsProvider,
            infiniteSessions: c.infiniteSessions,
        }),
        execution: defined({ limits: c.sessionLimits }),
        canvases: defined({ requestRenderer: c.requestCanvasRenderer, definitions: c.canvases, open: c.openCanvases }),
        mcp: defined({ enableApps: c.enableMcpApps, oauthTokenStorage: c.mcpOAuthTokenStorage, servers: c.mcpServers }),
        skills: defined({ enabled: c.enableSkills, directories: c.skillDirectories, disabledSkills: c.disabledSkills }),
        github: defined({
            telemetryEnabled: c.enableSessionTelemetry,
            token: c.gitHubToken,
            capi: { enabled: !provider },
        }),
    });
    return options;
}
