// @ts-check
import http from 'node:http';

export function buildByokProbeCommands({ fixtureBaseUrl = 'http://127.0.0.1:11434/v1' } = {}) {
    return [
        '/byok',
        '/byok env',
        '/byok providers',
        '/byok health',
        '/byok profiles',
        '/byok models refresh',
        '/byok models free reasoning safe 8',
        '/byok recommend free reasoning safe 5',
        '/byok use codex-fixture',
        '/byok providers',
        '/byok health',
        '/byok models refresh',
        '/byok models provider:openai-compatible free reasoning safe 8',
        '/byok recommend provider:openai-compatible 5',
        '/byok recommend 5',
        '/byok recommend free reasoning safe 5',
        '/byok model fixture/model-b',
        '/byok',
        `/byok provider openai-compatible fixture/model-c ${fixtureBaseUrl}`,
        '/byok',
        '/byok use sdk',
        '/byok',
        '/usage now',
        '/events 30',
        '/events 30 --raw',
        '/errors 10',
        '/quit',
    ];
}

export function buildByokFixtureEnv({ baseUrl = 'http://127.0.0.1:11434/v1' } = {}) {
    const fixtureToken = ['codex', 'fixture', 'token', 'never', 'print'].join('-');
    return {
        COPILOT_BYOK_ENABLED: 'false',
        COPILOT_BYOK_PROFILE: '',
        COPILOT_BYOK_MODEL_DISCOVERY_ENABLED: 'true',
        COPILOT_BYOK_MODELS: 'fixture/model-a,fixture/model-b',
        COPILOT_BYOK_PROFILES_JSON: JSON.stringify({
            'codex-fixture': {
                preset: 'openai-compatible',
                baseUrl,
                bearerToken: fixtureToken,
                model: 'fixture/model-a',
                models: 'fixture/model-a,fixture/model-b',
                modelDiscoveryEnabled: true,
                contextWindowTokens: 123456,
                supportsReasoning: true,
                supportsVision: false,
                metadata: {
                    owner: 'terminal-live',
                    purpose: 'byok-control-plane-fixture',
                },
            },
        }),
    };
}

export function startByokFixtureProviderServer() {
    /** @type {Promise<{ baseUrl: string; close: () => Promise<void> }>} */
    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            if (req.url === '/v1/models' || req.url === '/models') {
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(
                    JSON.stringify({
                        object: 'list',
                        data: [
                            { id: 'fixture/model-a', object: 'model' },
                            { id: 'fixture/model-b', object: 'model' },
                            { id: 'fixture/model-remote-c', object: 'model' },
                        ],
                    }),
                );
                return;
            }
            res.writeHead(404, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'not_found' }));
        });
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            if (!address || typeof address === 'string') {
                server.close();
                reject(new Error('BYOK fixture provider did not expose a TCP address'));
                return;
            }
            server.unref();
            resolve({
                baseUrl: `http://127.0.0.1:${address.port}/v1`,
                close: () =>
                    new Promise((closeResolve) => {
                        server.close(() => closeResolve());
                    }),
            });
        });
    });
}
