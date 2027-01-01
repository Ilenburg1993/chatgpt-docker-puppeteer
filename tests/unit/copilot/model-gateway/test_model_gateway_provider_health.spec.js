// @ts-check

import {
    createAccountHealthIndexLookup,
    evaluateGatewayModelHealthRoute,
} from '../../../../src/copilot/model-gateway/routing/health-routing.js';
import { planModelGatewayProbeBackoff } from '../../../../src/copilot/model-gateway/probes/backoff-planner.js';
import { createAccountBackoff } from '../../../../src/copilot/model-gateway/probes/admission.js';
import { createProfileScopes } from '../../../../src/copilot/model-gateway/account-access/profile-access.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfiguredFsGrant, createConfiguredFsIo } from '#copilot/infra/public/composition/filesystem/configured';
import { afterEach, describe, expect, it } from 'vitest';

import {
    comparableModelGatewayRuntimeHealthRecord,
    configureByokProviderHealthPersistenceStoreForTests,
    createByokProviderHealthPersistenceStore,
    diffModelGatewayRuntimeHealthSnapshots,
    flushByokProviderHealth,
    hydrateByokProviderHealthFromDisk,
    readByokProviderHealthPersistenceFingerprint,
    readByokProviderHealthState,
    readHydratedByokProviderHealthSnapshot,
    readByokProviderModelHealth,
    recordByokProviderModelAgentProbeFailure,
    recordByokProviderModelAgentProbeSuccess,
    recordByokProviderModelCallFailure,
    recordByokProviderModelCallSuccess,
    recordByokProviderModelProbeResult,
    resetByokProviderHealthForTests,
    restoreByokProviderHealthPersistenceStoreForTests,
    summarizeModelGatewayRuntimeHealthRecords,
} from '../../../../src/copilot/model-gateway/health/index.js';

/** @type {string[]} */
const cleanupDirs = [];

async function useTempHealthPath() {
    const dir = await mkdtemp(join(tmpdir(), 'copilot-byok-health-'));
    cleanupDirs.push(dir);
    const filePath = join(dir, 'health.json');
    const io = createConfiguredFsIo(
        createConfiguredFsGrant({
            id: 'test.model-gateway.provider-health',
            exactPaths: [filePath],
            operations: ['read', 'stat', 'write'],
            symlinkPolicy: 'deny',
            durability: ['file-and-directory'],
        }),
    );
    configureByokProviderHealthPersistenceStoreForTests(
        createByokProviderHealthPersistenceStore({ binding: { enabled: true, path: filePath }, io }),
    );
    return filePath;
}

describe('BYOK provider chat health state', () => {
    afterEach(async () => {
        resetByokProviderHealthForTests();
        restoreByokProviderHealthPersistenceStoreForTests();
        while (cleanupDirs.length > 0) {
            const dir = cleanupDirs.pop();
            if (dir) await rm(dir, { recursive: true, force: true });
        }
    });

    it('preserva chat e agente em processos simultâneos com histórico inicialmente vazio', async () => {
        const file = await useTempHealthPath();
        const code = `
            import * as h from './src/copilot/model-gateway/health/provider-health.js';
            import {writeFile,access} from 'node:fs/promises';
            import {setTimeout as pause} from 'node:timers/promises';
            const base=process.env.TERMINAL_BYOK_PROVIDER_HEALTH_PATH;
            const id=process.argv[1];
            await h.hydrateByokProviderHealthFromDisk();
            await writeFile(base+id,'ready');
            while(!await access(base+(id==='1'?'2':'1')).then(()=>true,()=>false)) await pause(5);
            const target={providerId:'fixture',providerModel:'shared'};
            h.recordByokProviderModelAgentProbeSuccess({...target,accountProfile:id,providerModel:'dual'});
            if(id==='1') h.recordByokProviderModelAgentProbeSuccess(target);
            else h.recordByokProviderModelCallSuccess(target);
            h.recordByokProviderModelCallSuccess({...target,providerModel:id});
            await h.flushByokProviderHealth();
            if(h.readByokProviderHealthState().error)process.exitCode=1;
        `;
        await Promise.all(
            ['1', '2'].map((id) =>
                promisify(execFile)(process.execPath, ['--input-type=module', '-e', code, id], {
                    timeout: 10000,
                    env: {
                        PATH: process.env['PATH'],
                        TERMINAL_BYOK_PROVIDER_HEALTH_PATH: file,
                        COPILOT_IO_FILE_LOCKS_ENABLED: 'off',
                    },
                }),
            ),
        );
        resetByokProviderHealthForTests();
        await hydrateByokProviderHealthFromDisk();
        expect(readByokProviderModelHealth({ providerId: 'fixture', providerModel: 'shared' })).toMatchObject({
            lastStatus: 'ok',
            agentProbeStatus: 'ok',
        });
        const dual = readByokProviderModelHealth({ providerId: 'fixture', providerModel: 'dual' });
        expect(dual?.accountEvidence?.map((f) => f.accountProfile).sort()).toEqual(['1', '2']);
        for (const id of ['1', '2'])
            expect(readByokProviderModelHealth({ providerId: 'fixture', providerModel: id })?.lastStatus).toBe('ok');
    }, 15000);

    it('restaura A e B sem transferir provas e mantém a falha da conta após reinício', async () => {
        await useTempHealthPath();
        const target = { providerId: 'openrouter', providerModel: 'openrouter/free', routeProfile: 'repo_agent' };
        const profiles = ['a', 'b'].map((name) => ({ name, preset: 'openrouter' }));
        const scopes = createProfileScopes({
            COPILOT_BYOK_PROFILES_JSON: JSON.stringify(
                Object.fromEntries(
                    profiles.map((p) => [p.name, { preset: p.preset, apiKey: p.name, model: target.providerModel }]),
                ),
            ),
        });
        async function reload() {
            await flushByokProviderHealth();
            resetByokProviderHealthForTests();
            return (await readHydratedByokProviderHealthSnapshot({ refresh: true })).records;
        }
        for (const [accountProfile, timestamp] of Object.entries({ a: 1000, b: 2000 })) {
            const id = { ...target, accountProfile, timestamp };
            recordByokProviderModelCallSuccess(id);
            recordByokProviderModelAgentProbeSuccess(id);
            recordByokProviderModelProbeResult({
                ...id,
                probeKind: 'streaming',
                status: 'ok',
                ok: true,
                providerAttempted: true,
            });
            await reload();
        }
        const records = await reload();
        /** @param {string} profile @param {typeof records} rows */
        function decision(profile, rows) {
            const index = createAccountHealthIndexLookup(rows, profiles, scopes, () => ({ profile }));
            return evaluateGatewayModelHealthRoute(target, {
                runtimeHealthIndex: index(target),
                routeProfile: target.routeProfile,
                now: 4000,
                requireAgentProbeOk: true,
            });
        }
        for (const profile of ['a', 'b', 'a']) {
            const result = decision(profile, records);
            expect(result.include).toBe(true);
            expect(result.runtimeProof).toMatchObject({
                chatFresh: true,
                agentFresh: true,
                latestProofAt: profile === 'a' ? 1000 : 2000,
                freshProbeKinds: ['agent', 'streaming'],
            });
        }
        recordByokProviderModelProbeResult({
            ...target,
            accountProfile: 'a',
            timestamp: 3000,
            probeKind: 'agent',
            status: 'failed',
            ok: false,
            providerAttempted: true,
            failureStatusCode: 401,
            failureKind: 'auth',
            message: 'discard-me',
        });
        recordByokProviderModelAgentProbeSuccess({ ...target, accountProfile: 'b', timestamp: 3500 });
        const after = await reload();
        expect(decision('a', after).include).toBe(false);
        expect(decision('b', after).include).toBe(true);
        expect(JSON.stringify(after[0]?.accountEvidence)).not.toContain('discard-me');
        const opts = {
            recommendations: [{ ...target, probeKinds: ['agent'] }],
            now: 4000,
            scopes,
            healthRecords: after,
        };
        expect(planModelGatewayProbeBackoff({ ...opts, accountFor: () => 'a' }).deferred).toHaveLength(1);
        expect(planModelGatewayProbeBackoff({ ...opts, accountFor: () => 'b' }).ready).toHaveLength(1);
    });

    it('atualiza um leitor aberto após escrita externa e remoção sem perder alterações locais', async () => {
        const file = await useTempHealthPath();
        const refresh = () => readHydratedByokProviderHealthSnapshot({ refresh: true });
        expect((await refresh()).records).toHaveLength(0);
        const code = `import * as h from './src/copilot/model-gateway/health/provider-health.js';
        h.recordByokProviderModelCallFailure({routeProfile:'repo_agent',providerId:'openrouter',providerModel:'m',accountProfile:'a',failureStatusCode:429,retryAfterSeconds:120});
        await h.flushByokProviderHealth();`;
        await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], {
            timeout: 10000,
            env: { PATH: process.env['PATH'], TERMINAL_BYOK_PROVIDER_HEALTH_PATH: file },
        });
        const snapshots = await Promise.all([refresh(), refresh()]);
        for (const s of snapshots)
            expect(s.records[0]).toMatchObject({
                accountProfile: 'a',
                lastFailureStatusCode: 429,
                lastRetryAfterSeconds: 120,
            });
        await writeFile(file, 'invalid');
        await expect(refresh()).rejects.toThrow();
        await rm(file);
        recordByokProviderModelCallSuccess({ providerId: 'other', providerModel: 'local' });
        expect((await refresh()).records.map((r) => r.providerModel)).toEqual(['local']);
        await flushByokProviderHealth();
    }, 15000);
    it('mantém o limite de A quando B usa a mesma tarefa e o mesmo modelo após reinício', async () => {
        await useTempHealthPath();
        const target = { providerId: 'fixture', routeProfile: 'repo_agent', providerModel: 'm', probeKind: 'agent' };
        const now = Date.now();
        recordByokProviderModelProbeResult({
            ...target,
            status: 'failed',
            failureStatusCode: 429,
            retryAfterSeconds: 90,
            accountProfile: 'a',
            providerAttempted: true,
            timestamp: now - 2,
        });
        recordByokProviderModelProbeResult({
            ...target,
            status: 'ok',
            ok: true,
            accountProfile: 'b',
            providerAttempted: true,
            timestamp: now - 1,
        });
        await flushByokProviderHealth();
        resetByokProviderHealthForTests();
        const { records } = await readHydratedByokProviderHealthSnapshot({ refresh: true });
        const check = createAccountBackoff(records, now, createProfileScopes({}));
        expect(check('fixture', 'a', 'm')?.until).toBe(now - 2 + 90000);
        expect(check('fixture', 'b', 'm')).toBeNull();
        expect(records[0]?.agentProbeFailureCount).toBe(1);
    });
    it('projeta fingerprint físico pelo persistence owner sem expor nova authority de path', async () => {
        await useTempHealthPath();
        expect(await readByokProviderHealthPersistenceFingerprint()).toBe('missing');

        recordByokProviderModelCallSuccess({
            routeProfile: 'fingerprint',
            providerId: 'fixture',
            providerModel: 'model',
            timestamp: 1_700_000_000_000,
        });
        await flushByokProviderHealth();

        expect(await readByokProviderHealthPersistenceFingerprint()).toMatch(/^\d+:\d+$/u);
    });

    it('persiste falha redigida e reidrata entre instâncias do processo', async () => {
        await useTempHealthPath();

        recordByokProviderModelCallFailure({
            routeProfile: 'cerebras-free',
            providerId: 'cerebras',
            providerModel: 'gpt-oss-120b',
            message: 'Provider rejected request with Bearer abcdefghijklmnopqrstuvwxyz012345',
            errorContext: 'model_call',
            failureKind: 'rate-limit',
            failureStatusCode: 429,
            retryAfterSeconds: 30,
            resetAt: '2026-05-25T00:01:00.000Z',
            timestamp: 1_700_000_000_000,
        });
        await flushByokProviderHealth();
        resetByokProviderHealthForTests();
        await hydrateByokProviderHealthFromDisk();

        const health = readByokProviderModelHealth({
            routeProfile: 'cerebras-free',
            providerId: 'cerebras',
            providerModel: 'gpt-oss-120b',
        });

        expect(health?.routeProfile).toBe('cerebras-free');
        expect(health?.providerId).toBe('cerebras');
        expect(health?.providerModel).toBe('gpt-oss-120b');
        expect(health?.lastStatus).toBe('failed');
        expect(health?.failureCount).toBe(1);
        expect(health?.lastMessage).toContain('[redacted]');
        expect(health?.lastMessage).not.toContain('abcdefghijklmnopqrstuvwxyz012345');
        expect(health?.lastFailureKind).toBe('rate-limit');
        expect(health?.lastFailureStatusCode).toBe(429);
        expect(health?.lastRetryAfterSeconds).toBe(30);
        expect(health?.lastResetAt).toBe('2026-05-25T00:01:00.000Z');
        expect(readByokProviderHealthState().records).toBe(1);
    });

    it('marca sucesso posterior como status operacional atual sem apagar histórico de falha', async () => {
        await useTempHealthPath();

        recordByokProviderModelCallFailure({
            routeProfile: 'kilo',
            providerId: 'kilo-code',
            providerModel: 'kilo-auto/free',
            message: 'timeout',
            errorContext: 'model_call',
            timestamp: 1_700_000_000_000,
        });
        recordByokProviderModelCallSuccess({
            routeProfile: 'kilo',
            providerId: 'kilo-code',
            providerModel: 'kilo-auto/free',
            successContext: 'llm.usage',
            timestamp: 1_700_000_010_000,
        });
        await flushByokProviderHealth();
        resetByokProviderHealthForTests();
        await hydrateByokProviderHealthFromDisk();

        const health = readByokProviderModelHealth({
            routeProfile: 'kilo',
            providerId: 'kilo-code',
            providerModel: 'kilo-auto/free',
        });

        expect(health?.lastStatus).toBe('ok');
        expect(health?.failureCount).toBe(1);
        expect(health?.successCount).toBe(1);
        expect(health?.lastFailureAt).toBe(1_700_000_000_000);
        expect(health?.lastSuccessAt).toBe(1_700_000_010_000);
        expect(health?.lastFailureKind).toBeNull();
        expect(health?.lastSuccessContext).toBe('llm.usage');
    });

    it('persiste health agente separado do chat para tool calling e ask_user', async () => {
        await useTempHealthPath();

        recordByokProviderModelCallSuccess({
            routeProfile: 'kilo',
            providerId: 'kilo-code',
            providerModel: 'kilo-auto/free',
            timestamp: 1_700_000_000_000,
        });
        recordByokProviderModelAgentProbeFailure({
            routeProfile: 'kilo',
            providerId: 'kilo-code',
            providerModel: 'kilo-auto/free',
            message: 'tool was not invoked',
            errorContext: 'byok_agent_probe',
            timestamp: 1_700_000_010_000,
        });
        recordByokProviderModelAgentProbeSuccess({
            routeProfile: 'kilo',
            providerId: 'kilo-code',
            providerModel: 'kilo-auto/free',
            timestamp: 1_700_000_020_000,
        });
        await flushByokProviderHealth();
        resetByokProviderHealthForTests();
        await hydrateByokProviderHealthFromDisk();

        const health = readByokProviderModelHealth({
            routeProfile: 'kilo',
            providerId: 'kilo-code',
            providerModel: 'kilo-auto/free',
        });

        expect(health?.lastStatus).toBe('ok');
        expect(health?.agentProbeStatus).toBe('ok');
        expect(health?.agentProbeFailureCount).toBe(1);
        expect(health?.agentProbeSuccessCount).toBe(1);
        expect(health?.lastAgentProbeFailureAt).toBe(1_700_000_010_000);
        expect(health?.lastAgentProbeSuccessAt).toBe(1_700_000_020_000);
    });

    it('migra registros schema v1 profile/provider/model para identidade gateway canônica', async () => {
        const filePath = await useTempHealthPath();
        await writeFile(
            /** @type {string} */ (filePath),
            `${JSON.stringify({
                schemaVersion: 1,
                updatedAt: '2026-05-24T00:00:00.000Z',
                records: [
                    {
                        key: 'legacy|groq|llama',
                        profile: 'legacy',
                        provider: 'groq',
                        model: 'llama',
                        lastStatus: 'ok',
                        successCount: 1,
                        lastSuccessAt: 1_700_000_030_000,
                    },
                ],
            })}\n`,
            'utf8',
        );
        await hydrateByokProviderHealthFromDisk();

        const health = readByokProviderModelHealth({
            routeProfile: 'legacy',
            providerId: 'groq',
            providerModel: 'llama',
        });

        expect(health).toEqual(
            expect.objectContaining({
                key: 'legacy|groq|llama',
                routeProfile: 'legacy',
                providerId: 'groq',
                providerModel: 'llama',
                lastStatus: 'ok',
            }),
        );
    });

    it('registra probes descartáveis por tipo sem transformar streaming/json em saúde de chat', async () => {
        await useTempHealthPath();

        recordByokProviderModelProbeResult({
            routeProfile: 'openrouter-free',
            providerId: 'openrouter',
            providerModel: 'stream-model',
            probeKind: 'streaming',
            status: 'no-delta',
            ok: false,
            providerAttempted: true,
            message: 'sem delta',
            errorContext: 'byok_streaming_probe',
            failureKind: 'rate-limit',
            failureStatusCode: 429,
            retryAfterSeconds: 10,
            timestamp: 1_700_000_040_000,
        });
        recordByokProviderModelProbeResult({
            routeProfile: 'openrouter-free',
            providerId: 'openrouter',
            providerModel: 'stream-model',
            probeKind: 'json',
            status: 'ok',
            ok: true,
            providerAttempted: true,
            timestamp: 1_700_000_050_000,
        });
        await flushByokProviderHealth();
        resetByokProviderHealthForTests();
        await hydrateByokProviderHealthFromDisk();

        const health = readByokProviderModelHealth({
            routeProfile: 'openrouter-free',
            providerId: 'openrouter',
            providerModel: 'stream-model',
        });

        expect(health?.lastStatus).toBeNull();
        expect(health?.probes?.['streaming']).toEqual(
            expect.objectContaining({
                status: 'no-delta',
                ok: false,
                failureCount: 1,
                lastMessage: 'sem delta',
                lastFailureKind: 'rate-limit',
                lastFailureStatusCode: 429,
                lastRetryAfterSeconds: 10,
            }),
        );
        expect(health?.probes?.['json']).toEqual(
            expect.objectContaining({
                status: 'ok',
                ok: true,
                successCount: 1,
            }),
        );
    });

    it('classifica diff de runtime health separando regressão, falha nova e recuperação', () => {
        const before = [
            comparableModelGatewayRuntimeHealthRecord({
                routeProfile: 'kilo',
                providerId: 'kilo-code',
                providerModel: 'stable',
                lastStatus: 'ok',
                lastSuccessAt: 1_000,
            }),
            comparableModelGatewayRuntimeHealthRecord({
                routeProfile: 'kilo',
                providerId: 'kilo-code',
                providerModel: 'recovering',
                agentProbeStatus: 'failed',
                lastAgentProbeFailureAt: 1_000,
            }),
            comparableModelGatewayRuntimeHealthRecord({
                routeProfile: 'openrouter-free',
                providerId: 'openrouter',
                providerModel: 'unknown-before',
            }),
        ];
        const after = [
            comparableModelGatewayRuntimeHealthRecord({
                routeProfile: 'kilo',
                providerId: 'kilo-code',
                providerModel: 'stable',
                lastStatus: 'failed',
                lastSuccessAt: 1_000,
                lastFailureAt: 2_000,
                lastFailureKind: 'model_call',
            }),
            comparableModelGatewayRuntimeHealthRecord({
                routeProfile: 'kilo',
                providerId: 'kilo-code',
                providerModel: 'recovering',
                agentProbeStatus: 'ok',
                lastAgentProbeFailureAt: 1_000,
                lastAgentProbeSuccessAt: 3_000,
            }),
            comparableModelGatewayRuntimeHealthRecord({
                routeProfile: 'openrouter-free',
                providerId: 'openrouter',
                providerModel: 'unknown-before',
                agentProbeStatus: 'failed',
                lastAgentProbeFailureAt: 2_000,
            }),
            comparableModelGatewayRuntimeHealthRecord({
                routeProfile: 'kilo',
                providerId: 'kilo-code',
                providerModel: 'new-empty-agent',
                agentProbeStatus: 'failed',
                lastAgentProbeFailureAt: 4_000,
            }),
        ];

        const diff = diffModelGatewayRuntimeHealthSnapshots(before, after);
        const summary = summarizeModelGatewayRuntimeHealthRecords(after);

        expect(diff.summary).toEqual({
            added: 1,
            removed: 0,
            changed: 3,
            regressions: 1,
            newFailures: 1,
            becameFailed: 1,
            recovered: 1,
        });
        expect(diff.regressions[0]?.key).toBe('kilo|kilo-code|stable');
        expect(diff.newFailures[0]?.key).toBe('kilo|kilo-code|new-empty-agent');
        expect(diff.recovered[0]?.key).toBe('kilo|kilo-code|recovering');
        expect(summary.byStatus['failed']).toBe(3);
        expect(summary.byStatus['ok']).toBe(1);
    });

    it('inclui probes live na comparação sem tratar vision como falha bloqueante', () => {
        const before = [
            comparableModelGatewayRuntimeHealthRecord({
                routeProfile: 'repo_agent',
                providerId: 'zai',
                providerModel: 'glm-4.5-flash',
                probes: {
                    live_turn: { status: 'ok', ok: true },
                    live_tool_protocol: { status: 'ok', ok: true },
                    vision: { status: 'failed', ok: false },
                },
            }),
        ];
        const after = [
            comparableModelGatewayRuntimeHealthRecord({
                routeProfile: 'repo_agent',
                providerId: 'zai',
                providerModel: 'glm-4.5-flash',
                probes: {
                    live_turn: { status: 'failed', ok: false },
                    live_tool_protocol: { status: 'ok', ok: true },
                    vision: { status: 'failed', ok: false },
                },
            }),
        ];

        const diff = diffModelGatewayRuntimeHealthSnapshots(before, after);
        const summary = summarizeModelGatewayRuntimeHealthRecords(after);
        const beforeRecord = before[0];
        const afterRecord = after[0];
        if (!beforeRecord || !afterRecord) throw new Error('Snapshots de saúde incompletos.');

        expect(beforeRecord.failedProbeKinds).toEqual(['vision']);
        expect(beforeRecord.blockingFailedProbeKinds).toEqual([]);
        expect(afterRecord.blockingFailedProbeKinds).toEqual(['live_turn']);
        expect(diff.summary).toEqual({
            added: 0,
            removed: 0,
            changed: 1,
            regressions: 1,
            newFailures: 0,
            becameFailed: 1,
            recovered: 0,
        });
        expect(diff.changed[0]?.changedFields).toContain('probeStatusFingerprint');
        expect(summary.byProbeStatus['live_turn:failed']).toBe(1);
        expect(summary.byProbeStatus['vision:failed']).toBe(1);
    });
});
