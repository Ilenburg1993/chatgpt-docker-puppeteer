// @ts-check
import { it, expect } from 'vitest';
import { CopilotClient, RuntimeConnection } from '@microsoft/copilot-sdk';
it('restarts a stdio runtime without a model call', async () => {
    const client = new CopilotClient({ mode: 'coding-agent', runtime: RuntimeConnection.forSpawnedStdio() });
    for (let cycle = 0; cycle < 3; cycle++) {
        try {
            await client.start();
            expect(await client.ping('health')).toBeTruthy();
        } finally {
            await client.stop();
        }
    }
}, 30000);
