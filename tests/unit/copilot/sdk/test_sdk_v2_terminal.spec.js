// @ts-check
import { it, expect } from 'vitest';
import { getAllStaticTools } from '#copilot/tools';
import { assessTerminal, inspectSchemas } from '#copilot/boot';
import { normalizeToolParametersSchema } from '#copilot/sdk/tools';
import { projectSession } from '../../../../src/copilot/sdk/session/project-session.js';

it('publishes input schemas for the full registry including workspace tools', () => {
    const tools = getAllStaticTools();
    expect(inspectSchemas(tools)).toMatchObject({ ok: true, invalid: [] });
    expect(tools.filter((t) => /^workspace_(?:index_|scope_|parse_file|find_imports)/.test(t.name))).toHaveLength(14);
    expect(tools.find((t) => t.name === 'read_file_content')?.parameters).toMatchObject({ required: ['path'] });
    expect(() => normalizeToolParametersSchema({ type: 'array' }, 'invalid')).toThrow(/schema/i);
});
it('distinguishes readiness from a transport ping', () => {
    const state = {
        session: true,
        hub: true,
        namespace: true,
        preflight: { authenticated: true, pingOk: true },
        byok: false,
        providerReady: false,
        schemas: inspectSchemas(getAllStaticTools()),
    };
    expect(assessTerminal(state).status).toBe('ready');
    expect(assessTerminal({ ...state, hub: false }).status).toBe('degraded');
    expect(assessTerminal({ ...state, preflight: { authenticated: false, pingOk: true } }).status).toBe('blocked');
    expect(assessTerminal({ ...state, schemas: inspectSchemas([{ name: 'broken' }]) }).status).toBe('blocked');
});
it('keeps wire model and provider selection distinct', () => {
    const opts = projectSession({
        model: 'org/m',
        provider: { type: 'openai', baseUrl: 'http://localhost/v1' },
        streaming: false,
    });
    expect(opts).toMatchObject({
        model: 'gateway/org/m',
        events: { streaming: false },
        inference: { models: [{ wireModel: 'org/m', provider: 'gateway' }] },
        github: { capi: { enabled: false } },
    });
});
