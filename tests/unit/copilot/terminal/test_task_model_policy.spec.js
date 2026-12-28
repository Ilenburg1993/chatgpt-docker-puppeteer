// @ts-check

import { readFile } from 'node:fs/promises';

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
    it('fixa a task LLM-B em Auto, isolando-a de COPILOT_MODEL herdado', async () => {
        const taskFile = new URL('../../../../.vscode/tasks.json', import.meta.url);
        const config = /** @type {WorkspaceTasks} */ (parse(await readFile(taskFile, 'utf8')));
        const task = config.tasks?.find((candidate) => candidate.label === 'terminal:llm-b');

        expect(task?.options?.env).toMatchObject({
            LLM_B_PROFILE: 'sdk',
            COPILOT_MODEL: 'auto',
        });
    });
});
