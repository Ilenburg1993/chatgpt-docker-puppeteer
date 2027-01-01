// @ts-check

import { afterEach, describe, expect, it, vi } from 'vitest';

const inspectOverview = vi.fn();
const planRoute = vi.fn();
const evaluateModels = vi.fn();
const planProbes = vi.fn();
const planRefresh = vi.fn();
const readSdkSessionHandoffRecord = vi.fn();
const readCapabilities = vi.fn();
const readStats = vi.fn();
const switchModel = vi.fn();
const switchRoute = vi.fn();

/**
 * @param {Record<string, unknown>} input
 * @returns {Record<string, unknown>}
 */
function result(input) {
    return {
        schemaVersion: 'model-gateway.tool-result.v1',
        operation: String(input['operation'] ?? 'test.operation'),
        ok: input['ok'] !== false,
        status: String(input['status'] ?? 'ok'),
        dryRun: input['dryRun'] === true,
        data: input['data'] && typeof input['data'] === 'object' && !Array.isArray(input['data']) ? input['data'] : {},
        warnings: Array.isArray(input['warnings']) ? input['warnings'].map(String) : [],
        errors: Array.isArray(input['errors']) ? input['errors'] : [],
        nextActions: Array.isArray(input['nextActions']) ? input['nextActions'].map(String) : [],
        observedAt: '2026-06-16T00:00:00.000Z',
    };
}

/**
 * @param {{
 *     promotionAuthorization?: {
 *         authorized?: boolean;
 *         policy?: string;
 *         source?: string | null;
 *         expiresAt?: string | null;
 *     };
 *     state?: string;
 *     operationId?: string | null;
 *     sessionId?: string | null;
 *     idempotencyKey?: string | null;
 *     targetRoute?: Record<string, unknown> | null;
 * }} operation
 */
function classifyDeferredOperation(operation) {
    const auth = operation.promotionAuthorization;
    const promotable =
        auth?.authorized === true &&
        auth?.policy === 'authorized_after_turn_boundary' &&
        operation?.state === 'deferred_until_turn_boundary';
    return {
        classification: promotable ? 'promotable' : 'review_required',
        promotable,
        expired: false,
        requiresReview: !promotable,
        reason: promotable ? 'authorized_for_safe_turn_boundary_promotion' : 'automatic_promotion_not_authorized',
        nextActions: promotable
            ? ['promote_same_session_route_switch', 'inspect_operation_status']
            : ['review_target_route'],
        operationId: operation?.operationId ?? null,
        sessionId: operation?.sessionId ?? null,
        idempotencyKey: operation?.idempotencyKey ?? null,
        route: operation?.targetRoute ?? null,
        promotionPolicy: auth?.policy ?? 'manual_review',
        authorizationSource: auth?.source ?? null,
        expiresAt: auth?.expiresAt ?? null,
    };
}

vi.mock('#copilot/model-gateway', () => ({
    classifyModelGatewayDeferredRouteOperation: classifyDeferredOperation,
    collectModelGatewaySecretAuditEnvValues: () => [],
    createModelGatewayCatalogControlPlane: () => ({ planRefresh }),
    createModelGatewayControlPlaneResult: result,
    DEFAULT_MODEL_GATEWAY_RUNTIME_PROOF_WEIGHTS: {
        chatHealthOk: 140,
        agentProbeVerified: 140,
        genericProbeVerified: 35,
        preferredProbeVerified: 240,
        preferredLiveProtocolProbeVerified: 420,
        preferredProbeFailedPenalty: 120,
        preferredLiveProtocolProbeFailedPenalty: 260,
        exactRouteProfileProof: 60,
        runtimeProvedPreference: 20,
    },
    createModelGatewayEnvProfileStore: () => ({
        listTerminalSummaries: () => [],
        remove: vi.fn(),
        upsert: vi.fn(),
    }),
    createModelGatewayModelSwitchOperationId: (/** @type {string} */ key) => `model-switch:${key}`,
    createModelGatewayProbeOperationId: (/** @type {string} */ key) => `probe:${key}`,
    createModelGatewayReadControlPlane: () => ({
        evaluateModels,
        inspectOperation: vi.fn(),
        inspectOverview,
        planProbes,
        planRoute,
        proposePolicy: vi.fn(),
        searchCatalog: vi.fn(),
    }),
    createModelGatewaySameSessionRouteSwitchOperationId: (/** @type {string} */ key) => `route-switch:${key}`,
    executeModelGatewayProbe: vi.fn(),
    materializeModelGatewayActiveByokProfileEnv: (/** @type {NodeJS.ProcessEnv} */ env) => ({ env }),
    canonicalGatewayProviderId: (/** @type {string} */ id) => (id === 'kilo-code' ? 'kilo' : id),
    readModelGatewayProbeOperation: vi.fn(() => null),
    redactModelGatewayAuditedValue: (/** @type {unknown} */ value) => value,
    removeModelGatewayByokProfileEnv: vi.fn(),
    resolveModelGatewaySessionBinding: () => ({
        enabled: true,
        ready: true,
        gatewayBinding: { providerId: 'kilo-code' },
    }),
    SqliteModelGatewayCatalogStore: class {
        readSdkSessionHandoffRecord = readSdkSessionHandoffRecord;
    },
    upsertModelGatewayByokProfileEnv: vi.fn(),
}));

const {
    modelGatewayControlPlaneGuideTool,
    modelGatewayOverviewTool,
    modelGatewayProbeExecuteTool,
    modelGatewayReadTools,
    modelGatewayRouteSwitchTool,
    modelGatewayRuntimeReconcileTool,
    modelGatewayTools,
    modelGatewayWorkflowPlanTool,
    setModelGatewayRuntimeControl,
} = await import('../../../../src/copilot/tools/model-gateway/index.js');

describe('model_gateway_workflow_plan', () => {
    it('offers a plan-only streaming recovery exclusively for an unknown capability', async () => {
        inspectOverview.mockResolvedValue(result({ operation: 'overview' }));
        for (const streamingUnknown of [true, false]) {
            planRoute.mockResolvedValue(
                result({
                    operation: 'route.plan',
                    data: {
                        candidates: [],
                        rejected: [
                            {
                                providerId: 'kilo',
                                providerModel: 'kilo-auto/free',
                                providerProfile: 'team-b',
                                streamingUnknown,
                                rejectedReasons: ['missing_capability:streaming'],
                            },
                        ],
                    },
                }),
            );
            const raw = await modelGatewayWorkflowPlanTool.handler({
                objective: 'same_session_route_switch',
                taskProfile: 'repo_agent',
                runtimeId: null,
                providerId: 'kilo',
                candidateModelIds: ['kilo-auto/free'],
                preferredProbeKinds: ['agent'],
                maxSnapshotAgeHours: 24,
                maxCandidates: 5,
                maxProbeCount: 1,
                maxEstimatedCostUsd: 0,
                idempotencyKeyPrefix: 'recovery',
                includeCatalogRefreshPlan: false,
                includeRouteSwitchPlan: true,
                requireRuntimeProof: true,
            });
            const data = JSON.parse(String(raw)).data;
            expect(data.selectionDecision.status).toBe('blocked');
            const steps = /** @type {Record<string,unknown>[]} */ (data.steps);
            expect(steps.some((s) => s['mode'] === 'apply')).toBe(false);
            const recovery = steps.find((s) => s['id'] === 'verify_unknown_streaming');
            if (streamingUnknown)
                expect(recovery).toMatchObject({
                    tool: 'model_gateway_probe_execute',
                    args: {
                        probeKind: 'streaming',
                        profileId: 'team-b',
                        routeProfile: 'repo_agent',
                        confirm: false,
                        maxEstimatedCostUsd: 0,
                    },
                });
            else expect(recovery).toBeUndefined();
        }
    });
    afterEach(() => {
        setModelGatewayRuntimeControl(null);
        inspectOverview.mockReset();
        planRoute.mockReset();
        evaluateModels.mockReset();
        planProbes.mockReset();
        planRefresh.mockReset();
        readSdkSessionHandoffRecord.mockReset();
        readCapabilities.mockReset();
        readStats.mockReset();
        switchModel.mockReset();
        switchRoute.mockReset();
    });

    it('expõe guia operacional same-session para a LLM-B', async () => {
        const raw = await modelGatewayControlPlaneGuideTool.handler({
            objective: 'same_session_switch',
            includeTerminalCommands: true,
            includeApplyExamples: true,
        });
        const parsed = JSON.parse(String(raw));

        expect(modelGatewayReadTools.map((tool) => tool.name)).toEqual(
            expect.arrayContaining(['model_gateway_control_plane_guide', 'model_gateway_workflow_plan']),
        );
        expect(modelGatewayTools).toHaveLength(16);
        expect(parsed).toMatchObject({
            ok: true,
            operation: 'control-plane.guide',
            status: 'ready',
            dryRun: true,
            data: {
                recommendedEntryPoint: 'model_gateway_workflow_plan',
                invariants: {
                    unifiedSurface: true,
                    sameSessionByDefault: true,
                    newSessionOnlyWhenExplicitlyRequested: true,
                    providerRouteSwitchUsesSameSessionReattach: true,
                    applyRequiresConfirmTrue: true,
                    inlineSecretsForbidden: true,
                },
                applyExamples: {
                    routeSwitchApply: {
                        args: {
                            mode: 'apply',
                            confirm: true,
                        },
                    },
                },
            },
            errors: [],
        });
        expect(parsed.data.terminalCommands).toEqual(
            expect.arrayContaining(['/session sdk', '/byok plan', '/byok copilot', '/byok connect [perfil] [modelo]']),
        );
        expect(parsed.data.recovery).toMatchObject({
            probeFailed: 'model_gateway_workflow_plan',
            ambiguousSwitch: 'model_gateway_operation_status',
            neverReplayUserTurn: true,
        });
        expect(JSON.stringify(parsed)).not.toContain('"apiKey":');
        expect(JSON.stringify(parsed)).not.toContain('"requiresNewSession":true');
    });

    it.each(['__UNSET__', '__none__'])('normaliza runtimeId %s como runtime default no overview', async (runtimeId) => {
        inspectOverview.mockResolvedValue(
            result({
                operation: 'overview',
                data: { readiness: { ok: true } },
            }),
        );
        readCapabilities.mockReturnValue({
            capabilities: [
                {
                    id: 'sdk.same-session-route-reattach',
                    available: true,
                    state: 'ready',
                },
            ],
        });
        readStats.mockReturnValue({ currentModel: 'kilo-auto/free', stats: {} });
        setModelGatewayRuntimeControl({ readCapabilities, readStats, switchModel, switchRoute });

        const raw = await modelGatewayOverviewTool.handler({
            runtimeId,
            maxSnapshotAgeHours: 720,
            operationLimit: 10,
        });
        const parsed = JSON.parse(String(raw));

        expect(inspectOverview).toHaveBeenCalledWith(
            expect.objectContaining({
                runtimeId: null,
                maxSnapshotAgeHours: 720,
                operationLimit: 10,
            }),
        );
        expect(readCapabilities).toHaveBeenCalledWith(null);
        expect(readStats).toHaveBeenCalledWith(null);
        expect(parsed).toMatchObject({
            ok: true,
            operation: 'overview',
            data: {
                runtime: {
                    model: {
                        currentModel: 'kilo-auto/free',
                    },
                },
            },
            errors: [],
        });
        expect(JSON.stringify(parsed)).not.toContain(runtimeId);
    });

    it('normaliza runtimeId __none__ antes de aplicar route_switch same-session', async () => {
        const route = {
            providerId: 'ollama-cloud',
            providerModel: 'qwen3-coder-next',
            selectorSyntax: 'qwen3-coder-next',
            baseUrl: 'https://ollama.com/v1',
            openAICompatibleBaseUrl: 'https://ollama.com/v1',
            wireApi: 'completions',
            providerProfile: 'ollama-cloud',
            routeProfile: 'live_minimal_provider_switch',
            selectedRouteKey: 'live-route-minimal:ollama-cloud:qwen3-coder-next',
        };
        switchRoute.mockResolvedValue({
            runtimeId: null,
            previousRoute: { providerId: 'kilo-code', providerModel: 'kilo-auto/free' },
            currentRoute: route,
            operation: {
                operationId: 'same-session-route-switch:live-route-minimal',
                state: 'deferred_until_turn_boundary',
                deferReason: 'ACTIVE_DIALOG_LOOP_ROUTE_REATTACH_DEFERRED',
                requiresNewSession: false,
                targetRoute: route,
            },
        });
        setModelGatewayRuntimeControl({ readCapabilities, readStats, switchModel, switchRoute });

        const raw = await modelGatewayRouteSwitchTool.handler({
            mode: 'apply',
            route,
            runtimeId: '__none__',
            timeoutMs: 60000,
            idempotencyKey: 'live-route-minimal:route-switch-ollama-cloud',
            confirm: true,
        });
        const parsed = JSON.parse(String(raw));

        expect(switchRoute).toHaveBeenCalledWith(
            route,
            undefined,
            expect.objectContaining({
                idempotencyKey: 'live-route-minimal:route-switch-ollama-cloud',
                timeoutMs: 60000,
            }),
        );
        expect(parsed).toMatchObject({
            ok: true,
            operation: 'route.switch',
            status: 'accepted_for_turn_boundary',
            data: {
                runtimeId: null,
                sameSessionRequired: true,
                requiresNewSession: false,
                automaticContinuation: {
                    armed: true,
                    owner: 'agent_runtime',
                    trigger: 'dialog.turn_end',
                },
            },
            errors: [],
        });
        expect(JSON.stringify(parsed)).not.toContain('__none__');
    });

    it('gera DAG same-session sem probes redundantes quando a rota já tem prova fresca', async () => {
        inspectOverview.mockResolvedValue(
            result({
                operation: 'overview',
                data: { readiness: { ok: true } },
            }),
        );
        planRoute.mockResolvedValue(
            result({
                operation: 'route.plan',
                data: {
                    selectedId: 'kilo-code:kilo-auto/free',
                    selectedRoute: {
                        providerId: 'kilo-code',
                        providerModel: 'kilo-auto/free',
                        providerType: 'openai',
                        selectorSyntax: 'kilo-auto/free',
                        baseUrl: null,
                        openAICompatibleBaseUrl: null,
                        openAICompatible: true,
                        wireApi: 'openai_responses',
                        providerProfile: null,
                        routeProfile: 'repo_agent',
                        selectedRouteKey: 'kilo-code:kilo-auto/free:repo_agent',
                        bindingStrategy: 'direct',
                        directRebindReliability: 'documented',
                        bindingDecision: {
                            schemaVersion: 'model-gateway.binding-strategy-decision.v1',
                            strategy: 'direct',
                            requestedStrategy: 'auto',
                            directRebindReliability: 'documented',
                            ingressEligible: false,
                            sameSessionRequired: true,
                            requiresNewSession: false,
                            source: 'sdk_provider_config',
                            reasons: ['sdk_provider_config_documented:openai'],
                            warnings: ['direct_rebind_documented_but_not_runtime_proven'],
                            nextActions: ['observe_or_probe_same_session_rebind', 'apply_same_session_route_switch'],
                        },
                    },
                },
            }),
        );
        evaluateModels.mockResolvedValue(
            result({
                operation: 'model.evaluate',
                data: { evaluated: [{ id: 'kilo-auto/free', included: true }] },
            }),
        );
        planProbes.mockResolvedValue(
            result({
                operation: 'probe.plan',
                data: { budget: { selected: [{ kind: 'chat' }, { kind: 'agent' }] } },
            }),
        );
        planRefresh.mockResolvedValue(
            result({
                operation: 'catalog.refresh',
                data: { planned: true },
            }),
        );

        const raw = await modelGatewayWorkflowPlanTool.handler({
            objective: 'same_session_route_switch',
            taskProfile: 'repo_agent',
            runtimeId: null,
            providerId: null,
            candidateModelIds: [],
            preferredProbeKinds: ['chat', 'agent'],
            maxSnapshotAgeHours: 720,
            maxCandidates: 5,
            maxProbeCount: 2,
            maxEstimatedCostUsd: 0,
            idempotencyKeyPrefix: 'workflow-test-20260616',
            includeCatalogRefreshPlan: true,
            includeRouteSwitchPlan: true,
            requireRuntimeProof: true,
        });
        const parsed = JSON.parse(String(raw));
        const steps = /** @type {Record<string, any>[]} */ (parsed.data.steps);
        const routeSwitchPlan = steps.find((step) => step['id'] === 'route_switch_plan');
        const routeSwitchApply = steps.find((step) => step['id'] === 'route_switch_apply');

        expect(modelGatewayReadTools.map((tool) => tool.name)).toContain('model_gateway_workflow_plan');
        expect(modelGatewayTools).toHaveLength(16);
        expect(parsed).toMatchObject({
            ok: true,
            operation: 'workflow.plan',
            status: 'planned_switch_recommended',
            dryRun: true,
            data: {
                selectedProviderId: 'kilo-code',
                selectedModelId: 'kilo-auto/free',
                guardrails: {
                    sameSessionRequired: true,
                    requiresNewSession: false,
                    explicitNewSessionOnly: true,
                    applyStepsRequireConfirmTrue: true,
                },
            },
            errors: [],
        });
        expect(routeSwitchPlan).toMatchObject({
            tool: 'model_gateway_route_switch',
            mode: 'plan',
            confirmationRequired: false,
            requires: ['route_proved_plan'],
            args: {
                mode: 'plan',
                confirm: false,
                route: expect.objectContaining({
                    providerId: 'kilo-code',
                    providerModel: 'kilo-auto/free',
                    providerType: 'openai',
                    openAICompatible: true,
                    bindingStrategy: 'direct',
                    directRebindReliability: 'documented',
                    bindingDecision: expect.objectContaining({
                        strategy: 'direct',
                        requestedStrategy: 'auto',
                        ingressEligible: false,
                        requiresNewSession: false,
                    }),
                }),
            },
        });
        expect(routeSwitchApply).toMatchObject({
            tool: 'model_gateway_route_switch',
            mode: 'apply',
            confirmationRequired: true,
            requires: ['route_switch_plan'],
            args: {
                mode: 'apply',
                confirm: true,
                idempotencyKey: 'workflow-test-20260616:route-switch-kilo-code-kilo-auto-free',
            },
        });
        expect(steps.some((step) => String(step['id']).startsWith('probe_execute_'))).toBe(false);
        expect(parsed.data.selectionDecision.status).toBe('switch_recommended');
        expect(JSON.stringify(parsed)).not.toContain('"requiresNewSession":true');
        expect(JSON.stringify(parsed)).not.toContain('"apiKey":');
    });

    it('mantém probe_required sem route switch até existir prova funcional fresca', async () => {
        const discoveryRoute = {
            providerProfile: 'project-b',
            providerId: 'gemini',
            providerModel: 'gemini-3.6-flash',
            providerType: 'openai',
            selectorSyntax: 'gemini-3.6-flash',
            openAICompatible: true,
            routeProfile: 'repo_agent',
            selectedRouteKey: 'gemini:gemini-3.6-flash:repo_agent',
        };
        inspectOverview.mockResolvedValue(result({ operation: 'overview', data: { readiness: { ok: true } } }));
        planRoute
            .mockResolvedValueOnce(
                result({
                    operation: 'route.plan',
                    data: {
                        selectedRoute: discoveryRoute,
                        candidates: [
                            {
                                id: 'gemini:gemini-3.6-flash',
                                providerId: 'gemini',
                                providerModel: 'gemini-3.6-flash',
                                score: 900,
                                probes: { freshProof: false, historicalProof: false, stale: false },
                                positiveReasons: ['quality_rank_1'],
                                rejectedReasons: [],
                            },
                        ],
                    },
                }),
            )
            .mockResolvedValueOnce(
                result({
                    operation: 'route.plan',
                    data: { selectedRoute: null, candidates: [] },
                }),
            );
        evaluateModels.mockResolvedValue(result({ operation: 'model.evaluate', data: { evaluated: [] } }));
        planProbes.mockResolvedValue(
            result({ operation: 'probe.plan', data: { budget: { selected: [{ kind: 'agent' }] } } }),
        );

        const raw = await modelGatewayWorkflowPlanTool.handler({
            objective: 'same_session_route_switch',
            taskProfile: 'repo_agent',
            runtimeId: null,
            providerId: null,
            candidateModelIds: [],
            preferredProbeKinds: ['agent'],
            maxSnapshotAgeHours: 24,
            maxCandidates: 5,
            maxProbeCount: 1,
            maxEstimatedCostUsd: 10,
            idempotencyKeyPrefix: 'workflow-probe-required',
            includeCatalogRefreshPlan: false,
            includeRouteSwitchPlan: true,
            requireRuntimeProof: true,
            selectionGoal: 'quality_first',
            probeStrategy: 'aggressive',
            maxRuntimeProofAgeHours: 24,
        });
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        const steps = /** @type {Record<string, any>[]} */ (parsed.data?.steps ?? []);

        expect(parsed).toMatchObject({
            ok: true,
            operation: 'workflow.plan',
            status: 'planned_probe_required',
            data: {
                selectedProviderId: null,
                selectedModelId: null,
                selectionDecision: {
                    status: 'probe_required',
                    nextCandidate: {
                        providerId: 'gemini',
                        providerModel: 'gemini-3.6-flash',
                    },
                },
            },
        });
        const probePlanStep = steps.find((step) => step['id'] === 'probe_execute_plan_r1_agent');
        const probeApplyStep = steps.find((step) => step['id'] === 'probe_execute_apply_r1_agent');
        expect(probePlanStep).toMatchObject({
            args: {
                routeProfile: 'repo_agent',
                profileId: 'project-b',
                idempotencyKey:
                    'workflow-probe-required:probe-repo_agent-r1-agent-gemini-gemini-3.6-flash:account:project-b',
            },
        });
        expect(probeApplyStep).toMatchObject({
            args: {
                routeProfile: 'repo_agent',
                profileId: 'project-b',
                idempotencyKey:
                    'workflow-probe-required:probe-repo_agent-r1-agent-gemini-gemini-3.6-flash:account:project-b',
            },
        });
        expect(planRoute).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({
                taskProfile: 'repo_agent',
                preferredProbeKinds: ['agent'],
                blockFailedProbeKinds: ['agent'],
            }),
        );
        expect(planProbes).toHaveBeenCalledWith(
            expect.objectContaining({
                providerId: 'gemini',
                routeProfile: 'repo_agent',
                allowedProbeKinds: ['agent'],
            }),
        );
        expect(steps.some((step) => step['id'] === 'route_switch_plan')).toBe(false);
        expect(steps.some((step) => step['id'] === 'route_switch_apply')).toBe(false);
        expect(parsed.warnings).toContain('fresh_runtime_proof_required_before_promotion');
    });

    it('reconhece route switch diferido e evita promoção insegura durante tool-turn ativo', async () => {
        readSdkSessionHandoffRecord.mockResolvedValue({
            handoffId: 'same-session-route-switch:deferred',
            operation: {
                operationId: 'same-session-route-switch:deferred',
                idempotencyKey: 'route-reconcile-deferred-key',
                state: 'deferred_until_turn_boundary',
                sessionId: 'session-stable',
                requiresNewSession: false,
                retryable: true,
                deferReason: 'ACTIVE_DIALOG_LOOP_ROUTE_REATTACH_DEFERRED',
                createdAt: '2099-06-16T12:00:00.000Z',
                promotionAuthorization: {
                    authorized: true,
                    policy: 'authorized_after_turn_boundary',
                    source: 'confirmed_model_gateway_route_switch_apply',
                    expiresAt: '2099-06-16T12:10:00.000Z',
                },
                targetRoute: {
                    providerId: 'ollama-cloud',
                    providerModel: 'qwen3-coder-next',
                    selectorSyntax: 'qwen3-coder-next',
                    baseUrl: 'https://ollama.com/v1',
                    openAICompatibleBaseUrl: 'https://ollama.com/v1',
                    wireApi: 'completions',
                    providerProfile: 'ollama-cloud',
                    routeProfile: 'repo_agent',
                    selectedRouteKey: 'ollama-cloud:qwen3-coder-next:repo_agent',
                },
            },
        });
        readCapabilities.mockReturnValue({
            capabilities: [
                {
                    id: 'sdk.same-session-route-reattach',
                    available: true,
                    state: 'degraded',
                    details: {
                        dialogLoopActive: true,
                        deferredUntilTurnBoundary: true,
                        implicitNewSessionAllowed: false,
                    },
                },
            ],
        });
        readStats.mockReturnValue({ currentModel: 'nex-agi/nex-n2-pro:free', stats: {} });
        setModelGatewayRuntimeControl({ readCapabilities, readStats, switchModel, switchRoute });

        const raw = await modelGatewayRuntimeReconcileTool.handler({
            mode: 'plan',
            expectedModelId: 'qwen3-coder-next',
            runtimeId: null,
            routeOperationId: 'same-session-route-switch:deferred',
            idempotencyKey: 'route-reconcile-deferred-key',
            confirm: false,
        });
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;

        expect(parsed).toMatchObject({
            ok: true,
            operation: 'runtime.reconcile',
            status: 'route_promotion_planned',
            dryRun: true,
            data: {
                routeOperationId: 'same-session-route-switch:deferred',
                routeOperationState: 'deferred_until_turn_boundary',
                promotion: {
                    safeNow: false,
                    reason: 'same_session_route_reattach_deferred_until_turn_boundary',
                    requiresNewSession: false,
                    forceApplyDeferred: false,
                },
            },
            errors: [],
        });
        expect(parsed.nextActions).toContain('apply_with_confirm_true_to_arm_or_promote_route');
        expect(switchRoute).not.toHaveBeenCalled();
    });
});

it('não trata o mesmo modelo em outro provedor ou perfil como a rota viva', async () => {
    const { buildWorkflowSelectionDecision } =
        await import('../../../../src/copilot/tools/model-gateway/workflow-planning.js');
    const route = { providerId: 'kilo-code', providerProfile: 'kilo', providerModel: 'shared' };
    const request = {
        taskProfile: 'repo_agent',
        selectionGoal: 'quality_first',
        requireRuntimeProof: true,
        maxRuntimeProofAgeHours: 24,
        currentModel: 'shared',
        currentProviderId: 'kilo-code',
        currentProviderProfile: 'kilo',
        discoveryRoute: route,
        provedRoute: route,
        candidates: [route],
    };
    expect(buildWorkflowSelectionDecision(request).status).toBe('use_current');
    expect(
        buildWorkflowSelectionDecision({ ...request, candidates: [{ ...route, providerProfile: 'other' }] }).status,
    ).toBe('probe_required');
    expect(buildWorkflowSelectionDecision({ ...request, currentProviderId: 'another' }).status).toBe(
        'switch_recommended',
    );
    expect(buildWorkflowSelectionDecision({ ...request, currentProviderProfile: 'other' }).status).toBe(
        'switch_recommended',
    );
    expect(
        buildWorkflowSelectionDecision({ ...request, candidates: [{ ...route, providerId: 'unproved' }] }).status,
    ).toBe('probe_required');
});

it('preserva a melhor posição para nomes repetidos e respeita o id exato e a preferência', async () => {
    const { buildWorkflowProbeCandidateChain: chain } =
        await import('../../../../src/copilot/tools/model-gateway/workflow-planning.js');
    const data = {
        candidates: ['a', 'b'].map((providerId) => ({
            providerId,
            providerModel: 'shared',
            id: providerId + ':shared',
        })),
    };
    const options = { candidateModelIds: ['shared'], maxCandidates: 3 };
    expect(chain(data, options)[0]?.['providerId']).toBe('a');
    expect(chain(data, { ...options, providerId: 'b' })[0]?.['providerId']).toBe('b');
    expect(chain(data, { ...options, providerId: 'b', candidateModelIds: ['a:shared'] })[0]?.['providerId']).toBe('a');
    expect(chain(data, { ...options, providerId: 'b', candidateModelIds: [] })[0]).toMatchObject({
        providerId: 'b',
        rank: 1,
    });
});

it('aceita alias do provedor mas bloqueia substituição de perfil no plano', async () => {
    const args = {
        mode: 'plan',
        confirm: false,
        providerId: 'kilo-code',
        modelId: 'kilo-auto/free',
        profileId: 'kilo',
        routeProfile: 'repo_agent',
        probeKind: 'agent',
        maxEstimatedCostUsd: 0,
        unknownCostPolicy: 'skip',
        timeoutMs: 30000,
        idempotencyKey: 'test-kilo-plan',
    };
    planProbes.mockResolvedValue(
        result({
            data: {
                execution: {
                    routes: [
                        {
                            kind: 'agent',
                            route: { providerId: 'kilo', providerModel: 'kilo-auto/free', providerProfile: 'kilo' },
                        },
                    ],
                },
            },
        }),
    );
    expect(JSON.parse(String(await modelGatewayProbeExecuteTool.handler(args))).status).toBe('planned');
    expect(JSON.parse(String(await modelGatewayProbeExecuteTool.handler({ ...args, profileId: 'other' }))).status).toBe(
        'blocked_by_probe_plan',
    );
});
it('preserva identidades de contas em chaves longas e no ranking', async () => {
    const { workflowIdempotencyKey, buildWorkflowProbeCandidateChain } =
        await import('../../../../src/copilot/tools/model-gateway/workflow-planning.js');
    const prefix = 'x'.repeat(190);
    expect(workflowIdempotencyKey(prefix, 'probe-agent-account-b')).not.toBe(
        workflowIdempotencyKey(prefix, 'probe-agent-account-a'),
    );
    const candidates = ['a', 'b', 'a'].map((providerProfile) => ({
        providerProfile,
        providerId: 'gemini',
        providerModel: 'same',
    }));
    expect(
        buildWorkflowProbeCandidateChain({ candidates }, { maxCandidates: 3 }).map((c) => c['providerProfile']),
    ).toEqual(['a', 'b']);
});
