// @ts-check

import { readFile } from 'node:fs/promises';

import { resolveTerminalResumeModel } from '../../../../src/copilot/agent/session/initializers/resume-model.js';
import { parse } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';

/**
 * @typedef {object} WorkspaceTask
 * @property {string} [label]
 * @property {{ env?: Record<string, string> }} [options]
 */

/**
 * @typedef {object} WorkspaceTasks
 * @property {WorkspaceTask[]} [tasks]
 */

describe('terminal task model policy', () => {
    it('retoma o modelo da sessão e reserva Auto para a abertura sem vínculo', async () => {
        const taskFile = new URL('../../../../.vscode/tasks.json', import.meta.url);
        const config = /** @type {WorkspaceTasks} */ (parse(await readFile(taskFile, 'utf8')));
        const task = config.tasks?.find((candidate) => candidate.label === 'terminal:llm-b');

        expect(task?.options?.env).toMatchObject({
            LLM_B_PROFILE: 'resume',
            COPILOT_MODEL: 'auto',
        });
    });
});

describe('restauração do vínculo confirmado', () => {
    const model = 'particle-ai/particle-1:free';
    const env = {
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
            kilo: {
                preset: 'kilo-code',
                model: 'kilo-auto/free',
                bearerToken: 'fixture-only',
                baseUrl: 'https://api.kilo.ai/api/gateway',
            },
        }),
    };
    const binding = {
        enabled: /** @type {const} */ (true),
        profile: 'kilo',
        preset: 'custom',
        model,
        providerType: 'openai',
        baseUrl: 'https://api.kilo.ai/api/gateway',
    };
    const state = { model, byokSessionBinding: binding };
    const route = { providerId: 'kilo', providerModel: model, providerProfile: 'kilo', baseUrl: binding.baseUrl };
    it('preserva o modelo escolhido, inclusive sem rota no estado legado', () => {
        for (const stored of [route, null]) {
            const choice = resolveTerminalResumeModel(state, stored, env);
            expect(choice).toMatchObject({
                model,
                unavailable: false,
                route: { providerModel: model, providerProfile: 'kilo' },
            });
            expect(JSON.stringify(choice)).not.toContain('fixture-only');
        }
    });
    it('separa o alias local do ingress do modelo real e rejeita rota preparada divergente', () => {
        const ingress = { ...route, bindingStrategy: 'ingress', sdkVisibleModel: 'model-gateway-live' };
        const saved = {
            ...state,
            byokSessionBinding: {
                ...binding,
                model: 'model-gateway-live',
                baseUrl: 'http://127.0.0.1:3009/v1/model-gateway-ingress/test',
            },
        };
        expect(resolveTerminalResumeModel(saved, ingress, env)).toMatchObject({ model, unavailable: false });
        for (const invalid of [
            null,
            { ...ingress, providerModel: 'other' },
            { ...ingress, sdkVisibleModel: 'other' },
        ]) {
            expect(resolveTerminalResumeModel(saved, invalid, env).unavailable).toBe(true);
        }
    });
    it('descarta preparação incompleta, perfil removido e URL divergente', () => {
        for (const choice of [
            resolveTerminalResumeModel(state, route, {}),
            resolveTerminalResumeModel(state, { ...route, baseUrl: 'https://other.example' }, env),
            resolveTerminalResumeModel(state, { ...route, providerModel: 'not-committed' }, env),
            resolveTerminalResumeModel({ model }, route, env),
        ])
            expect(choice).toEqual({ model: 'auto', route: null, unavailable: true });
    });
});
