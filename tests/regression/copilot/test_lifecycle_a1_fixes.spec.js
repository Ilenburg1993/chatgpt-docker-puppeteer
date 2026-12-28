/**
 * Testes de regressão — Fase A1 (BUG-03, BUG-06, BUG-10)
 *
 * Valida que lifecycle.js:
 *
 * - BUG-03: buildSessionConfig produz objeto tipado (sem Record<string,unknown>)
 * - BUG-06: reasoningEffort inválido emite WARN log
 * - BUG-10: infiniteSessions usa INFINITE_SESSION_DEFAULTS.BACKGROUND_COMPACTION_THRESHOLD (0.8)
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockLog, mockCreateSession, mockResumeSession, mockApproveAll } = vi.hoisted(() => ({
    mockLog: vi.fn(),
    mockCreateSession: vi.fn(),
    mockResumeSession: vi.fn(),
    mockApproveAll: vi.fn(
        async () => /** @type {import('@microsoft/copilot-sdk').PermissionRequestResult} */ ({ kind: 'approve-once' }),
    ),
}));

// lifecycle.js importa o logger por caminho relativo; o alias folha do SDK não existe mais.
vi.mock('../../../src/copilot/sdk/logger.js', async () => {
    return {
        log: mockLog,
        setSdkLogger: vi.fn(),
    };
});

// ─── Mock: error-handlers ──────────────────────────────────────────────────
vi.mock('../../../src/core/error-handlers.js', () => ({
    toError: vi.fn((e) => (e instanceof Error ? e : new Error(String(e)))),
}));

// ─── Mock: SDK ─────────────────────────────────────────────────────────────
vi.mock('@microsoft/copilot-sdk', () => ({
    CopilotClient: vi.fn(),
    approveAll: mockApproveAll,
    defineTool: vi.fn(),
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

import { createSession, resumeSession } from '../../../src/copilot/sdk/session/lifecycle.js';

/** @typedef {import('@microsoft/copilot-sdk').CreateSessionOptions} SessionConfig */
/** @typedef {import('@microsoft/copilot-sdk').ResumeSessionOptions} ResumeSessionConfig */

// ─── Helper: fake client ───────────────────────────────────────────────────

function fakeClient() {
    return {
        createSession: mockCreateSession.mockResolvedValue({
            sessionId: 'sess-test-a1',
            rpc: {},
        }),
        resumeSession: mockResumeSession.mockResolvedValue({
            sessionId: 'sess-test-a1',
            rpc: {},
        }),
        listSessions: vi.fn().mockResolvedValue([]),
        deleteSession: vi.fn().mockResolvedValue(undefined),
    };
}

/** @returns {SessionConfig} */
function lastCreateConfig() {
    const call = mockCreateSession.mock.lastCall;
    if (!call) throw new Error('createSession não foi chamado');
    return /** @type {SessionConfig} */ (call[0]);
}

/** @returns {ResumeSessionConfig} */
function lastResumeConfig() {
    const call = mockResumeSession.mock.lastCall;
    if (!call) throw new Error('resumeSession não foi chamado');
    return /** @type {ResumeSessionConfig} */ (call[1]);
}

// ═══════════════════════════════════════════════════════════════════════════════

describe('Fase A1 — Regressão lifecycle.js', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // ─── BUG-03: Tipagem SessionConfig ─────────────────────────────────

    describe('BUG-03: buildSessionConfig tipado', () => {
        it('createSession passa config com propriedades tipadas (não string-indexed)', async () => {
            const client = fakeClient();
            await createSession(client, {
                model: 'gpt-4.1',
                streaming: false,
                workingDirectory: '/tmp/test',
            });

            expect(mockCreateSession).toHaveBeenCalledOnce();
            const config = lastCreateConfig();

            // Propriedades diretas (não via cfg['key'])
            expect(config.model).toBe('gpt-4.1');
            expect(config.events?.streaming).toBe(false);
            expect(config.workingDirectory).toBe('/tmp/test');
            expect(config.permissions?.onRequest).toBeDefined();
        });

        it('resumeSession passa config sem campos de create (model, workingDirectory)', async () => {
            const client = fakeClient();
            await resumeSession(client, 'sess-123', {
                streaming: true,
            });

            expect(mockResumeSession).toHaveBeenCalledOnce();
            const config = lastResumeConfig();

            expect(config.events?.streaming).toBe(true);
            expect(config.permissions?.onRequest).toBeDefined();
            // Campos de create NÃO devem estar presentes
            expect(config.model).toBeUndefined();
            expect(config.workingDirectory).toBeUndefined();
        });

        it('disableResume só é incluído em modo resume', async () => {
            const client = fakeClient();
            await resumeSession(client, 'sess-456', {
                disableResume: true,
            });

            const config = lastResumeConfig();
            expect(config.suppressResumeEvent).toBe(true);
            expect(/** @type {Record<string, unknown>} */ (config)['disableResume']).toBeUndefined();
        });

        it('mcpServers e customAgents são passados corretamente em create', async () => {
            const client = fakeClient();
            const mcpServers = { local: { command: 'node', args: ['server.js'] } };
            const customAgents = [{ name: 'test-agent', prompt: 'You are a test agent' }];

            await createSession(client, {
                mcpServers,
                customAgents,
            });

            const config = lastCreateConfig();
            expect(config.mcp?.servers).toEqual(mcpServers);
            expect(config.agents?.definitions).toEqual(customAgents);
        });
    });

    // ─── BUG-06: Validação reasoningEffort ──────────────────────────────

    describe('BUG-06: reasoningEffort validado', () => {
        it('valor válido não emite WARN de reasoningEffort', async () => {
            const client = fakeClient();
            await createSession(client, {
                model: 'gpt-5-mini',
                reasoningEffort: 'high',
                onPermissionRequest: mockApproveAll,
            });

            const warnCalls = mockLog.mock.calls.filter(
                ([level, msg]) => level === 'WARN' && String(msg).includes('reasoningEffort'),
            );
            expect(warnCalls).toHaveLength(0);

            const config = lastCreateConfig();
            expect(config.inference?.reasoningEffort).toBe('high');
        });

        it('xhigh (válido no SDK) não emite WARN de reasoningEffort', async () => {
            const client = fakeClient();
            await createSession(client, {
                model: 'gpt-5-mini',
                reasoningEffort: 'xhigh',
                onPermissionRequest: mockApproveAll,
            });

            const warnCalls = mockLog.mock.calls.filter(
                ([level, msg]) => level === 'WARN' && String(msg).includes('reasoningEffort'),
            );
            expect(warnCalls).toHaveLength(0);
        });

        it('valor inválido emite WARN mas ainda passa ao SDK', async () => {
            const client = fakeClient();
            await createSession(client, {
                model: 'gpt-5-mini',
                reasoningEffort: /** @type {any} */ ('maximum'),
                onPermissionRequest: mockApproveAll,
            });

            // Deve ter emitido WARN
            const warnCalls = mockLog.mock.calls.filter(([level]) => level === 'WARN');
            expect(warnCalls.length).toBeGreaterThanOrEqual(1);
            const firstWarn = warnCalls[0];
            if (!firstWarn) throw new Error('WARN de reasoningEffort não foi emitido');
            expect(firstWarn[1]).toContain('maximum');
            expect(firstWarn[1]).toContain('inválido');

            // Valor ainda é passado (SDK pode ter razões para aceitar)
            const config = lastCreateConfig();
            expect(config.inference?.reasoningEffort).toBe('maximum');
        });
    });

    // ─── BUG-10: Compaction threshold alinhado ──────────────────────────

    describe('BUG-10: infiniteSessions threshold alinhado com SDK', () => {
        it('default backgroundCompactionThreshold é 0.8 (INFINITE_SESSION_DEFAULTS)', async () => {
            const client = fakeClient();
            await createSession(client, {
                infiniteSessions: { enabled: true },
            });

            const config = lastCreateConfig();
            expect(config.state?.infiniteSessions).toBeDefined();
            const infiniteSessions = config.state?.infiniteSessions;
            if (!infiniteSessions) throw new Error('infiniteSessions não foi propagado');
            expect(infiniteSessions.enabled).toBe(true);
            // BUG-10: era 0.75. Agora deve ser 0.8 (INFINITE_SESSION_DEFAULTS)
            expect(infiniteSessions.backgroundCompactionThreshold).toBe(0.8);
        });

        it('override explícito de threshold é respeitado', async () => {
            const client = fakeClient();
            await createSession(client, {
                infiniteSessions: {
                    enabled: true,
                    backgroundCompactionThreshold: 0.9,
                },
            });

            const config = lastCreateConfig();
            expect(config.state?.infiniteSessions?.backgroundCompactionThreshold).toBe(0.9);
        });

        it('bufferExhaustionThreshold é incluído quando explícito', async () => {
            const client = fakeClient();
            await createSession(client, {
                infiniteSessions: {
                    enabled: true,
                    bufferExhaustionThreshold: 0.95,
                },
            });

            const config = lastCreateConfig();
            expect(config.state?.infiniteSessions?.bufferExhaustionThreshold).toBe(0.95);
        });

        it('infiniteSessions NÃO é incluído quando não fornecido', async () => {
            const client = fakeClient();
            await createSession(client, { model: 'gpt-4.1' });

            const config = lastCreateConfig();
            expect(config.state?.infiniteSessions).toBeUndefined();
        });
    });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Fase A2 — Regressão SessionConfig faltantes + approveAll
// ═══════════════════════════════════════════════════════════════════════════════

describe('Fase A2 — Regressão lifecycle.js', () => {
    beforeEach(() => {
        mockLog.mockClear();
        mockCreateSession.mockClear();
        mockResumeSession.mockClear();
    });

    // ─── A2.2: clientName passado ao SDK ────────────────────────────────

    describe('A2.2: clientName é passado ao SDK', () => {
        it('clientName aparece na config quando fornecido', async () => {
            const client = fakeClient();
            await createSession(client, {
                clientName: 'chatgpt-docker-puppeteer',
                onPermissionRequest: mockApproveAll,
            });

            const config = lastCreateConfig();
            expect(config.clientName).toBe('chatgpt-docker-puppeteer');
        });

        it('clientName ausente NÃO aparece na config', async () => {
            const client = fakeClient();
            await createSession(client, {
                model: 'gpt-4.1',
                onPermissionRequest: mockApproveAll,
            });

            const config = lastCreateConfig();
            expect(config.clientName).toBeUndefined();
        });
    });

    // ─── A2.3: WARN ao usar approveAll fallback ─────────────────────────

    describe('A2.3: approveAll fallback emite WARN', () => {
        it('sem onPermissionRequest emite WARN de fallback', async () => {
            const client = fakeClient();
            await createSession(client, { model: 'gpt-4.1' });

            const warnCalls = mockLog.mock.calls.filter(
                ([level, msg]) => level === 'WARN' && String(msg).includes('approveAll'),
            );
            expect(warnCalls).toHaveLength(1);
        });

        it('com onPermissionRequest NÃO emite WARN de fallback', async () => {
            const client = fakeClient();
            await createSession(client, {
                model: 'gpt-4.1',
                onPermissionRequest: mockApproveAll,
            });

            const warnCalls = mockLog.mock.calls.filter(
                ([level, msg]) => level === 'WARN' && String(msg).includes('approveAll'),
            );
            expect(warnCalls).toHaveLength(0);
        });
    });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Fase A3 — boot-wiring lifecycle, novos campos SessionConfig
// ═══════════════════════════════════════════════════════════════════════════════

describe('Fase A3 — boot-wiring lifecycle + SessionConfig fields', () => {
    beforeEach(() => {
        mockLog.mockClear();
        mockCreateSession.mockClear();
        mockResumeSession.mockClear();
    });

    // ─── A3.1: boot-wiring importa e usa client-events.js ──────────────

    describe('A3.1: boot-wiring usa façade de lifecycle/quota do SDK', () => {
        it('boot-wiring.js usa helpers de lifecycle via sdk-access', async () => {
            const fs = await import('node:fs');
            const src = fs.readFileSync(
                new URL('../../../src/copilot/agent/session/boot/boot-wiring.js', import.meta.url),
                'utf-8',
            );
            expect(src).toContain('attachAgentSdkBootLifecycleBridge');
            expect(src).toContain("from '../../facades/sdk-access.js'");
            expect(src).not.toContain("from '#copilot/sdk'");
        });

        it('boot-wiring.js NÃO usa SESSION_LIFECYCLE_EVENTS diretamente em client.on()', async () => {
            const fs = await import('node:fs');
            const src = fs.readFileSync(
                new URL('../../../src/copilot/agent/session/boot/boot-wiring.js', import.meta.url),
                'utf-8',
            );
            const section3Match = src.match(/\/\/ ── 3\. Client lifecycle[\s\S]*?\/\/ ── 4\./);
            if (section3Match) {
                expect(section3Match[0]).not.toMatch(/client\.on\(SESSION_LIFECYCLE_EVENTS\./);
                expect(section3Match[0]).toContain('attachAgentSdkBootLifecycleBridge');
            }
        });
    });

    // ─── A3 — Novos campos SessionConfig passados ao SDK ────────────────

    describe('A3: novos campos SessionConfig passados ao SDK', () => {
        /** @type {[string, string][]} */
        const newFields = [
            ['availableTools', 'tools.availableTools'],
            ['excludedTools', 'tools.excludedTools'],
            ['configDir', 'configDirectory'],
            ['onEvent', 'events.onEvent'],
            ['agent', 'agents.selected'],
            ['skillDirectories', 'skills.directories'],
            ['disabledSkills', 'skills.disabledSkills'],
        ];

        for (const [inputField, sdkField] of newFields) {
            it(`campo '${inputField}' é passado ao SDK como '${sdkField}' quando fornecido`, async () => {
                const client = fakeClient();
                const testValue = inputField === 'onEvent' ? vi.fn() : `test-${inputField}`;
                await createSession(client, {
                    model: 'gpt-4.1',
                    onPermissionRequest: mockApproveAll,
                    [inputField]: testValue,
                });

                const config = lastCreateConfig();
                expect(
                    sdkField
                        .split('.')
                        .reduce(
                            /** @param {unknown} value */ (value, key) =>
                                value && typeof value === 'object' ? Reflect.get(value, key) : undefined,
                            /** @type {unknown} */ (config),
                        ),
                ).toBe(testValue);
            });

            it(`campo SDK '${sdkField}' ausente NÃO aparece na config`, async () => {
                const client = fakeClient();
                await createSession(client, {
                    model: 'gpt-4.1',
                    onPermissionRequest: mockApproveAll,
                });

                const config = lastCreateConfig();
                expect(
                    sdkField
                        .split('.')
                        .reduce(
                            /** @param {unknown} value */ (value, key) =>
                                value && typeof value === 'object' ? Reflect.get(value, key) : undefined,
                            /** @type {unknown} */ (config),
                        ),
                ).toBeUndefined();
            });
        }
    });
});
