// @ts-check
import { it, expect } from 'vitest';
import { CopilotClient, RuntimeConnection, approveAll } from '@microsoft/copilot-sdk';
import { createSession, resumeSession } from '#copilot/sdk/session';
const client = () => new CopilotClient({ mode: 'coding-agent', runtime: RuntimeConnection.forSpawnedStdio() });
it('resumes a named idle session across provider changes without inference', async () => {
    let c = client();
    let id;
    try {
        const first = await createSession(c, {
            name: 'LLM-B integration',
            model: 'auto',
            onPermissionRequest: approveAll,
        });
        id = first.sessionId;
        await first.session.disconnect();
        await c.stop();
        c = client();
        const second = await resumeSession(c, id, {
            model: 'org/model',
            provider: { type: 'openai', baseUrl: 'http://127.0.0.1:9999/v1', apiKey: 'fixture' },
            onPermissionRequest: approveAll,
        });
        expect(second.sessionId).toBe(id);
        expect(await second.session.rpc.model.getCurrent()).toMatchObject({ modelId: 'gateway/org/model' });
        await second.session.disconnect();
        await c.stop();
        c = client();
        const third = await resumeSession(c, id, { model: 'auto', onPermissionRequest: approveAll });
        expect(third.sessionId).toBe(id);
        expect((await third.session.rpc.model.getCurrent()).modelId).not.toContain('gateway/');
        await third.session.disconnect();
    } finally {
        try {
            if (id) await c.deleteSession(id);
        } finally {
            await c.stop();
        }
    }
}, 30000);
