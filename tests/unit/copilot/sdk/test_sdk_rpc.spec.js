/**
 * Testes — Faixa 7: sdk/rpc.js (Core RPC Subsystems)
 *
 * Cobre: model (getCurrent, switchTo), mode (get, set), plan (read, update, delete), workspace (listFiles, readFile,
 * createFile), sessionLog, createSessionRpcFacade
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSdkMetricEmitter } from '../../../../src/copilot/sdk/telemetry/operation-metrics.js';

const { mockLog } = vi.hoisted(() => ({
    mockLog: vi.fn(),
}));

// ─── Mock: logger ──────────────────────────────────────────────────────────
vi.mock('#copilot/observability/logger', () => ({
    log: mockLog,
    LOG_DIR: '/tmp/test-logs',
    getRecentLogs: vi.fn(() => []),
}));

// ─── Mock: SDK (necessário pelo barrel) ────────────────────────────────────
vi.mock('@microsoft/copilot-sdk', () => ({
    CopilotClient: vi.fn(),
    approveAll: vi.fn(),
    defineTool: vi.fn(),
    SYSTEM_MESSAGE_SECTIONS: {
        guidelines: { name: 'guidelines' },
        identity: { name: 'identity' },
        context: { name: 'context' },
        safety: { name: 'safety' },
        responseFormat: { name: 'responseFormat' },
        tools: { name: 'tools' },
        abilities: { name: 'abilities' },
        instructions: { name: 'instructions' },
        conversationRules: { name: 'conversationRules' },
        errorHandling: { name: 'errorHandling' },
    },
    SYSTEM_PROMPT_SECTIONS: {
        guidelines: { name: 'guidelines' },
        identity: { name: 'identity' },
        context: { name: 'context' },
        safety: { name: 'safety' },
        responseFormat: { name: 'responseFormat' },
        tools: { name: 'tools' },
        abilities: { name: 'abilities' },
        instructions: { name: 'instructions' },
        conversationRules: { name: 'conversationRules' },
        errorHandling: { name: 'errorHandling' },
    },
}));

import {
    createSessionRpcFacade,
    instructionSourcesGet,
    modeGet,
    modelGetCurrent,
    modelSwitchTo,
    modeSet,
    permissionsListPending,
    planDelete,
    planRead,
    planUpdate,
    sessionLog,
    workspaceCreateFile,
    workspaceListFiles,
    workspaceReadFile,
} from '#copilot/sdk/rpc';

// ─── Helper: fake session with rpc ─────────────────────────────────────────

function fakeSession(rpcOverrides = {}) {
    return {
        sessionId: 'sess-rpc-001',
        rpc: {
            model: {
                getCurrent: vi.fn().mockResolvedValue({ modelId: 'gpt-4.1' }),
                switchTo: vi.fn().mockResolvedValue({ modelId: 'gpt-4.1-mini' }),
            },
            mode: {
                get: vi.fn().mockResolvedValue({ mode: 'interactive' }),
                set: vi.fn().mockResolvedValue({ mode: 'plan' }),
            },
            plan: {
                read: vi.fn().mockResolvedValue({ exists: true, content: '# Plan', path: '/tmp/plan.md' }),
                update: vi.fn().mockResolvedValue({}),
                delete: vi.fn().mockResolvedValue({}),
            },
            workspace: {
                listFiles: vi.fn().mockResolvedValue({ files: ['a.txt', 'b.txt'] }),
                readFile: vi.fn().mockResolvedValue({ content: 'hello' }),
                createFile: vi.fn().mockResolvedValue({}),
            },
            instructions: {
                getSources: vi.fn().mockResolvedValue({ sources: [{ type: 'system', origin: 'sdk' }] }),
            },
            log: vi.fn().mockResolvedValue({ eventId: 'evt-123' }),
            ...rpcOverrides,
        },
    };
}

// ═══════════════════════════════════════════════════════════════════════════════

describe('sdk/rpc — Core Subsystems', () => {
    /** @type {import('../../../../src/copilot/sdk/types.js').SdkOperationMetric[]} */
    let metrics;

    beforeEach(() => {
        vi.clearAllMocks();
        metrics = [];
        setSdkMetricEmitter((metric) => metrics.push(metric));
    });

    afterEach(() => {
        setSdkMetricEmitter(null);
    });

    // ─── MODEL ─────────────────────────────────────────────────────────────

    describe('model.getCurrent', () => {
        it('retorna modelId ativo', async () => {
            const s = fakeSession();
            const result = await modelGetCurrent(s);
            expect(result.modelId).toBe('gpt-4.1');
            expect(s.rpc.model.getCurrent).toHaveBeenCalledOnce();
        });

        it('rejeita para sessão inválida', async () => {
            await expect(modelGetCurrent(null)).rejects.toThrow(TypeError);
        });

        it('rejeita para sessão sem rpc', async () => {
            await expect(modelGetCurrent({ sessionId: 'x' })).rejects.toThrow('sem RPC');
        });

        it('rejeita resposta do SDK sem modelId', async () => {
            const s = fakeSession({ model: { getCurrent: vi.fn().mockResolvedValue({}), switchTo: vi.fn() } });
            await expect(modelGetCurrent(s)).rejects.toThrow('resposta sem modelId');
        });
    });

    describe('model.switchTo', () => {
        it('troca modelo com reasoningEffort', async () => {
            const s = fakeSession();
            await modelSwitchTo(s, 'claude-sonnet-4-5', { reasoningEffort: 'high' });
            expect(s.rpc.model.switchTo).toHaveBeenCalledWith({
                modelId: 'claude-sonnet-4-5',
                reasoningEffort: 'high',
            });
            expect(metrics.map((metric) => `${metric.operation}:${metric.status}`)).toEqual(
                expect.arrayContaining(['rpc.model.switchTo:started', 'rpc.model.switchTo:succeeded']),
            );
        });

        it('troca modelo sem options', async () => {
            const s = fakeSession();
            await modelSwitchTo(s, 'gpt-4.1-mini');
            expect(s.rpc.model.switchTo).toHaveBeenCalledWith({ modelId: 'gpt-4.1-mini' });
        });

        it('rejeita modelId vazio', async () => {
            const s = fakeSession();
            await expect(modelSwitchTo(s, '')).rejects.toThrow('string não-vazia');
        });

        it('rejeita modelId não-string', async () => {
            const s = fakeSession();
            await expect(Reflect.apply(modelSwitchTo, undefined, [s, 42])).rejects.toThrow(TypeError);
        });

        it('propaga erro do SDK', async () => {
            const s = fakeSession({
                model: {
                    getCurrent: vi.fn(),
                    switchTo: vi.fn().mockRejectedValue(new Error('model not found')),
                },
            });
            await expect(modelSwitchTo(s, 'invalid')).rejects.toThrow('model not found');
            expect(metrics.map((metric) => `${metric.operation}:${metric.status}`)).toEqual(
                expect.arrayContaining(['rpc.model.switchTo:started', 'rpc.model.switchTo:failed']),
            );
        });
    });

    // ─── MODE ──────────────────────────────────────────────────────────────

    describe('mode.get', () => {
        it('retorna modo atual', async () => {
            const s = fakeSession();
            const result = await modeGet(s);
            expect(result.mode).toBe('interactive');
        });

        it('rejeita para sessão inválida', async () => {
            await expect(modeGet(null)).rejects.toThrow(TypeError);
        });
    });

    describe('mode.set', () => {
        it('altera para plan', async () => {
            const s = fakeSession();
            const result = await modeSet(s, 'plan');
            expect(s.rpc.mode.set).toHaveBeenCalledWith({ mode: 'plan' });
            expect(result.mode).toBe('plan');
            expect(metrics.map((metric) => `${metric.operation}:${metric.status}`)).toEqual(
                expect.arrayContaining(['rpc.mode.set:started', 'rpc.mode.set:succeeded']),
            );
        });

        it('altera para autopilot', async () => {
            const s = fakeSession();
            await modeSet(s, 'autopilot');
            expect(s.rpc.mode.set).toHaveBeenCalledWith({ mode: 'autopilot' });
        });

        it('rejeita modo inválido', async () => {
            const s = fakeSession();
            await expect(Reflect.apply(modeSet, undefined, [s, 'invalid'])).rejects.toThrow('deve ser um de');
        });

        it('rejeita para sessão inválida', async () => {
            await expect(modeSet(null, 'plan')).rejects.toThrow(TypeError);
        });

        it('emite métrica failed quando mode.set falha', async () => {
            const s = fakeSession({
                mode: {
                    get: vi.fn().mockResolvedValue({ mode: 'interactive' }),
                    set: vi.fn().mockRejectedValue(new Error('mode unavailable')),
                },
            });
            await expect(modeSet(s, 'plan')).rejects.toThrow('mode unavailable');
            expect(metrics.map((metric) => `${metric.operation}:${metric.status}`)).toEqual(
                expect.arrayContaining(['rpc.mode.set:started', 'rpc.mode.set:failed']),
            );
        });
    });

    // ─── PLAN ──────────────────────────────────────────────────────────────

    describe('plan.read', () => {
        it('retorna plano existente', async () => {
            const s = fakeSession();
            const result = await planRead(s);
            expect(result.exists).toBe(true);
            expect(result.content).toBe('# Plan');
        });

        it('rejeita para sessão inválida', async () => {
            await expect(planRead(null)).rejects.toThrow(TypeError);
        });
    });

    describe('plan.update', () => {
        it('atualiza conteúdo do plano', async () => {
            const s = fakeSession();
            await planUpdate(s, '# Updated Plan');
            expect(s.rpc.plan.update).toHaveBeenCalledWith({ content: '# Updated Plan' });
            expect(metrics.map((metric) => `${metric.operation}:${metric.status}`)).toEqual(
                expect.arrayContaining(['rpc.plan.update:started', 'rpc.plan.update:succeeded']),
            );
        });

        it('rejeita content não-string', async () => {
            const s = fakeSession();
            await expect(Reflect.apply(planUpdate, undefined, [s, 42])).rejects.toThrow('deve ser string');
        });

        it('rejeita para sessão inválida', async () => {
            await expect(planUpdate(null, 'x')).rejects.toThrow(TypeError);
        });

        it('emite métrica failed quando plan.update falha', async () => {
            const s = fakeSession({
                plan: {
                    read: vi.fn().mockResolvedValue({ exists: true, content: '# Plan', path: '/tmp/plan.md' }),
                    update: vi.fn().mockRejectedValue(new Error('plan locked')),
                    delete: vi.fn().mockResolvedValue({}),
                },
            });
            await expect(planUpdate(s, '# Updated Plan')).rejects.toThrow('plan locked');
            expect(metrics.map((metric) => `${metric.operation}:${metric.status}`)).toEqual(
                expect.arrayContaining(['rpc.plan.update:started', 'rpc.plan.update:failed']),
            );
        });
    });

    describe('plan.delete', () => {
        it('remove o plano', async () => {
            const s = fakeSession();
            await planDelete(s);
            expect(s.rpc.plan.delete).toHaveBeenCalledOnce();
            expect(metrics.map((metric) => `${metric.operation}:${metric.status}`)).toEqual(
                expect.arrayContaining(['rpc.plan.delete:started', 'rpc.plan.delete:succeeded']),
            );
        });

        it('rejeita para sessão inválida', async () => {
            await expect(planDelete(null)).rejects.toThrow(TypeError);
        });

        it('emite métrica failed quando plan.delete falha', async () => {
            const s = fakeSession({
                plan: {
                    read: vi.fn().mockResolvedValue({ exists: true, content: '# Plan', path: '/tmp/plan.md' }),
                    update: vi.fn().mockResolvedValue({}),
                    delete: vi.fn().mockRejectedValue(new Error('delete forbidden')),
                },
            });
            await expect(planDelete(s)).rejects.toThrow('delete forbidden');
            expect(metrics.map((metric) => `${metric.operation}:${metric.status}`)).toEqual(
                expect.arrayContaining(['rpc.plan.delete:started', 'rpc.plan.delete:failed']),
            );
        });
    });

    // ─── WORKSPACE ─────────────────────────────────────────────────────────

    describe('workspace.listFiles', () => {
        it('retorna lista de arquivos', async () => {
            const s = fakeSession();
            const result = await workspaceListFiles(s);
            expect(result.files).toEqual(['a.txt', 'b.txt']);
        });

        it('rejeita para sessão inválida', async () => {
            await expect(workspaceListFiles(null)).rejects.toThrow(TypeError);
        });
    });

    describe('workspace.readFile', () => {
        it('lê arquivo do workspace', async () => {
            const s = fakeSession();
            const result = await workspaceReadFile(s, 'data.txt');
            expect(s.rpc.workspace.readFile).toHaveBeenCalledWith({ path: 'data.txt' });
            expect(result.content).toBe('hello');
        });

        it('rejeita path vazio', async () => {
            const s = fakeSession();
            await expect(workspaceReadFile(s, '')).rejects.toThrow('string não-vazia');
        });

        it('rejeita path não-string', async () => {
            const s = fakeSession();
            await expect(Reflect.apply(workspaceReadFile, undefined, [s, 42])).rejects.toThrow(TypeError);
        });
    });

    describe('workspace.createFile', () => {
        it('cria arquivo no workspace', async () => {
            const s = fakeSession();
            await workspaceCreateFile(s, 'out.txt', 'content');
            expect(s.rpc.workspace.createFile).toHaveBeenCalledWith({ path: 'out.txt', content: 'content' });
            expect(metrics.map((metric) => `${metric.operation}:${metric.status}`)).toEqual(
                expect.arrayContaining(['rpc.workspace.createFile:started', 'rpc.workspace.createFile:succeeded']),
            );
        });

        it('rejeita path vazio', async () => {
            const s = fakeSession();
            await expect(workspaceCreateFile(s, '', 'x')).rejects.toThrow('string não-vazia');
        });

        it('rejeita content não-string', async () => {
            const s = fakeSession();
            await expect(Reflect.apply(workspaceCreateFile, undefined, [s, 'f.txt', 42])).rejects.toThrow(
                'deve ser string',
            );
        });

        it('emite métrica failed quando workspace.createFile falha', async () => {
            const s = fakeSession({
                workspace: {
                    listFiles: vi.fn().mockResolvedValue({ files: ['a.txt', 'b.txt'] }),
                    readFile: vi.fn().mockResolvedValue({ content: 'hello' }),
                    createFile: vi.fn().mockRejectedValue(new Error('disk full')),
                },
            });
            await expect(workspaceCreateFile(s, 'out.txt', 'content')).rejects.toThrow('disk full');
            expect(metrics.map((metric) => `${metric.operation}:${metric.status}`)).toEqual(
                expect.arrayContaining(['rpc.workspace.createFile:started', 'rpc.workspace.createFile:failed']),
            );
        });
    });

    // ─── LOG ───────────────────────────────────────────────────────────────

    describe('sessionLog', () => {
        it('emite log básico', async () => {
            const s = fakeSession();
            const result = await sessionLog(s, 'Hello');
            expect(s.rpc.log).toHaveBeenCalledWith({ message: 'Hello' });
            expect(result.eventId).toBe('evt-123');
        });

        it('emite log com options', async () => {
            const s = fakeSession();
            await sessionLog(s, 'Warning!', { level: 'warning', ephemeral: true, url: 'https://example.com' });
            expect(s.rpc.log).toHaveBeenCalledWith({
                message: 'Warning!',
                level: 'warning',
                ephemeral: true,
                url: 'https://example.com',
            });
        });

        it('rejeita message vazia', async () => {
            const s = fakeSession();
            await expect(sessionLog(s, '')).rejects.toThrow('string não-vazia');
        });

        it('rejeita sessão inválida', async () => {
            await expect(sessionLog(null, 'x')).rejects.toThrow(TypeError);
        });
    });

    describe('instructions.getSources', () => {
        it('lê instruction sources pela façade SDK', async () => {
            const s = fakeSession();
            const result = await instructionSourcesGet(s);
            expect(s.rpc.instructions.getSources).toHaveBeenCalledOnce();
            expect(result).toEqual({ sources: [{ type: 'system', origin: 'sdk' }] });
        });

        it('rejeita quando namespace instructions está indisponível', async () => {
            const s = fakeSession({ instructions: {} });
            await expect(instructionSourcesGet(s)).rejects.toThrow('instructions.getSources');
        });
    });

    // ─── createSessionRpcFacade ────────────────────────────────────────────

    describe('createSessionRpcFacade', () => {
        it('retorna objeto com todos os subsistemas', () => {
            const s = fakeSession();
            const facade = createSessionRpcFacade(s);
            expect(facade.model).toBeDefined();
            expect(facade.model.getCurrent).toBeTypeOf('function');
            expect(facade.model.switchTo).toBeTypeOf('function');
            expect(facade.mode.get).toBeTypeOf('function');
            expect(facade.mode.set).toBeTypeOf('function');
            expect(facade.plan.read).toBeTypeOf('function');
            expect(facade.plan.update).toBeTypeOf('function');
            expect(facade.plan.delete).toBeTypeOf('function');
            expect(facade.workspace.listFiles).toBeTypeOf('function');
            expect(facade.workspace.readFile).toBeTypeOf('function');
            expect(facade.workspace.createFile).toBeTypeOf('function');
            expect(facade.instructions.getSources).toBeTypeOf('function');
            expect(facade.log).toBeTypeOf('function');
        });

        it('facade.model.getCurrent delega para modelGetCurrent', async () => {
            const s = fakeSession();
            const facade = createSessionRpcFacade(s);
            const result = await facade.model.getCurrent();
            expect(result.modelId).toBe('gpt-4.1');
        });

        it('facade.mode.set delega para modeSet', async () => {
            const s = fakeSession();
            const facade = createSessionRpcFacade(s);
            await facade.mode.set('autopilot');
            expect(s.rpc.mode.set).toHaveBeenCalledWith({ mode: 'autopilot' });
        });

        it('facade.plan.read delega para planRead', async () => {
            const s = fakeSession();
            const facade = createSessionRpcFacade(s);
            const result = await facade.plan.read();
            expect(result.exists).toBe(true);
        });

        it('facade.log delega para sessionLog', async () => {
            const s = fakeSession();
            const facade = createSessionRpcFacade(s);
            const result = await facade.log('test msg');
            expect(result.eventId).toBe('evt-123');
        });

        it('facade.instructions.getSources delega para instructionSourcesGet', async () => {
            const s = fakeSession();
            const facade = createSessionRpcFacade(s);
            const result = await facade.instructions.getSources();
            expect(result).toEqual({ sources: [{ type: 'system', origin: 'sdk' }] });
            expect(s.rpc.instructions.getSources).toHaveBeenCalledOnce();
        });

        it('rejeita sessão inválida', () => {
            expect(() => createSessionRpcFacade(null)).toThrow(TypeError);
        });
    });

    describe('permissions.listPending', () => {
        it('retorna available=false quando namespace não expõe listagem', async () => {
            const s = fakeSession({ permissions: {} });
            const result = await permissionsListPending(s);
            expect(result).toEqual({ available: false, source: null, requests: [] });
        });

        it('retorna requests quando listPendingPermissionRequests está disponível', async () => {
            const listPendingPermissionRequests = vi
                .fn()
                .mockResolvedValue([{ requestId: 'perm-1', permissionType: 'file_write' }]);
            const s = fakeSession({
                permissions: { handlePendingPermissionRequest: vi.fn(), listPendingPermissionRequests },
            });
            const result = await permissionsListPending(s);
            expect(listPendingPermissionRequests).toHaveBeenCalledOnce();
            expect(result.available).toBe(true);
            expect(result.source).toBe('permissions.listPendingPermissionRequests');
            expect(result.requests).toHaveLength(1);
        });
    });

    // ─── Barrel re-export ──────────────────────────────────────────────────

    describe('barrel re-export', () => {
        it('exporta todos os símbolos via barrel', async () => {
            const barrel = await import('#copilot/sdk');
            expect(barrel.createSessionRpcFacade).toBeTypeOf('function');
            expect(barrel.instructionSourcesGet).toBeTypeOf('function');
            expect(barrel.modelGetCurrent).toBeTypeOf('function');
            expect(barrel.modelSwitchTo).toBeTypeOf('function');
            expect(barrel.modeGet).toBeTypeOf('function');
            expect(barrel.modeSet).toBeTypeOf('function');
            expect(barrel.permissionsListPending).toBeTypeOf('function');
            expect(barrel.planRead).toBeTypeOf('function');
            expect(barrel.planUpdate).toBeTypeOf('function');
            expect(barrel.planDelete).toBeTypeOf('function');
            expect(barrel.workspaceListFiles).toBeTypeOf('function');
            expect(barrel.workspaceReadFile).toBeTypeOf('function');
            expect(barrel.workspaceCreateFile).toBeTypeOf('function');
            expect(barrel.sessionLog).toBeTypeOf('function');
        });
    });
});
