// @ts-check
/**
 * Tests for ChatGPT connector profile helpers.
 */

import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer as createNetServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'vitest';

import { startHttpMcpServer } from '#copilot/mcp/public/adapters/http1';
import {
    authorizeMcpToolCall,
    buildProtectedResourceMetadata,
    buildWwwAuthenticateChallenge,
    createDevOAuthRuntime,
    normalizeMcpAuthEnforcement,
    normalizeMcpAuthMode,
    parseBearerToken,
    readDevOAuthProcessConfig,
    readMcpAuthConfig,
    scopesForMcpTool,
    securitySchemesForMcpTool,
} from '#copilot/mcp/public/auth';
import { createComposedMcpProcessHost } from '#copilot/mcp/public/composition/process-host';
import {
    buildChatGptConnectorProfile,
    buildCloudflareTunnelRunbook,
    buildSecureTunnelRunbook,
    normalizeMcpUrl,
    readMcpConnectionConfig,
    validatePublicConnectorUrl,
} from '#copilot/mcp/public/connection';
import { runMcpOAuthSmoke } from '#copilot/mcp/public/diagnostics/oauth-smoke';
import { getCanonicalMcpTools } from '#copilot/mcp/public/registry';
async function allocateLoopbackPort() {
    const probe = createNetServer();
    await new Promise((resolve, reject) => {
        probe.once('error', reject);
        probe.listen(0, '127.0.0.1', () => resolve(undefined));
    });
    const address = probe.address();
    assert.ok(address && typeof address === 'object');
    const port = address.port;
    await new Promise((resolve, reject) => probe.close((error) => (error ? reject(error) : resolve(undefined))));
    return port;
}

describe('copilot MCP ChatGPT connection profile', () => {
    it('normalizes connector URLs to /mcp', () => {
        assert.equal(normalizeMcpUrl('https://example.com'), 'https://example.com/mcp');
        assert.equal(normalizeMcpUrl('https://example.com/mcp'), 'https://example.com/mcp');
    });

    it('validates ChatGPT public connector URL requirements', () => {
        assert.deepEqual(validatePublicConnectorUrl('https://example.com/mcp'), {
            ok: true,
            normalizedUrl: 'https://example.com/mcp',
            resource: 'https://example.com',
        });
        assert.equal(validatePublicConnectorUrl('http://127.0.0.1:3333/mcp').ok, false);
    });

    it('captures connector configuration once and ignores later environment mutation', () => {
        const env = {
            COPILOT_MCP_AUTH_MODE: 'none-dev',
            COPILOT_MCP_CHATGPT_AUTH_MODE: 'none-dev',
            COPILOT_MCP_PUBLIC_URL: 'https://snapshot.example.com/mcp',
            COPILOT_MCP_LOCAL_URL: 'http://127.0.0.1:4444/mcp',
            COPILOT_MCP_ORIGIN_TRANSPORT: 'http',
            COPILOT_MCP_CLOUDFLARE_ORIGIN_URL: 'http://127.0.0.1:4444',
        };
        const config = readMcpConnectionConfig(env);
        env.COPILOT_MCP_PUBLIC_URL = 'https://mutated.example.com/mcp';
        env.COPILOT_MCP_CHATGPT_AUTH_MODE = 'oauth';

        const profile = buildChatGptConnectorProfile({}, config);
        assert.equal(profile.connectorUrl, 'https://snapshot.example.com/mcp');
        assert.equal(profile.localMcpUrl, 'http://127.0.0.1:4444/mcp');
        assert.equal(profile.authMode, 'none-dev');
        assert.equal(Object.isFrozen(config), true);
        assert.equal(Object.isFrozen(config.profile), true);
        assert.equal('secrets' in config.auth, false);
    });

    it('builds canonical ChatGPT form fields and smoke prompts', () => {
        const profile = buildChatGptConnectorProfile({ publicMcpUrl: 'https://example.com/tunnel' });
        assert.equal(profile.name, 'Repo DevContainer MCP');
        assert.equal(profile.connectorUrl, 'https://example.com/tunnel/mcp');
        assert.equal(profile.authMode, 'oauth');
        assert.equal(profile.authReadiness.mode, 'oauth');
        assert.equal(profile.chatgptFormFields.mcpServerUrl, 'https://example.com/tunnel/mcp');
        assert.equal(profile.chatgptFormFields.authentication, 'OAuth');
        assert.ok(profile.description.includes('Dev Container'));
        assert.ok(profile.smokePrompts.some((prompt) => prompt.includes('repo_status')));
        assert.ok(profile.smokePrompts.some((prompt) => prompt.includes('lastSmokeOk')));
    });

    it('builds secure tunnel commands for HTTP and stdio profiles', () => {
        const runbook = buildSecureTunnelRunbook({ tunnelId: 'tunnel_test', localMcpUrl: 'http://127.0.0.1:3333' });
        assert.ok(runbook.httpTunnelCommands.join('\n').includes('--mcp-server-url http://127.0.0.1:3333/mcp'));
        assert.ok(runbook.stdioTunnelCommands.join('\n').includes('--mcp-command'));
        assert.equal(runbook.chatgptUrl, 'https://mcp.aurelin.org/mcp');
    });

    it('builds Cloudflare tunnel commands around the MCP origin root', () => {
        const runbook = buildCloudflareTunnelRunbook({
            publicMcpUrl: 'https://repo-mcp.example.com',
            originUrl: 'http://127.0.0.1:3333',
        });
        assert.equal(runbook.originUrl, 'http://127.0.0.1:3333');
        assert.equal(runbook.chatgptUrl, 'https://repo-mcp.example.com/mcp');
        assert.ok(runbook.quickTunnelCommands.includes('npm run copilot:mcp:cloudflare:quick'));
        assert.ok(runbook.quickTunnelCommands.includes('npm run copilot:mcp:cloudflare:smoke'));
        assert.ok(runbook.notes.some((note) => note.includes('domínio permanente')));
        assert.ok(runbook.notes.some((note) => note.includes('Quick Tunnel')));
        assert.ok(runbook.notes.some((note) => note.includes('origin raiz')));
    });

    it('builds OAuth protected resource metadata and challenge previews', () => {
        const config = readMcpAuthConfig({
            COPILOT_MCP_AUTH_MODE: 'mixed-auth',
            COPILOT_MCP_PUBLIC_URL: 'https://example.com/mcp',
            COPILOT_MCP_OAUTH_ISSUER: 'https://auth.example.com',
        });
        const metadata = buildProtectedResourceMetadata(config);
        assert.equal(config.mode, 'mixed-auth');
        assert.equal(metadata['resource'], 'https://example.com');
        assert.deepEqual(metadata['authorization_servers'], ['https://auth.example.com']);
        assert.deepEqual(metadata['scopes_supported'], ['repo:read', 'repo:write', 'repo:validate', 'repo:admin']);
        assert.match(buildWwwAuthenticateChallenge(['repo:read'], config), /resource_metadata="https:\/\/example\.com/);
    });

    it('defaults OAuth to the built-in development issuer on the MCP resource', () => {
        const config = readMcpAuthConfig({
            COPILOT_MCP_PUBLIC_URL: 'https://mcp.aurelin.org/mcp',
        });
        assert.equal(config.mode, 'oauth');
        assert.equal(config.enforcement, 'all');
        assert.deepEqual(config.authorizationServers, ['https://mcp.aurelin.org']);
        assert.equal(config.expectedIssuer, 'https://mcp.aurelin.org');
        assert.equal(config.expectedAudience, 'https://mcp.aurelin.org');
        assert.equal(config.jwksUri, 'https://mcp.aurelin.org/oauth/jwks.json');
        const issuerRuntime = createDevOAuthRuntime({ processConfig: readDevOAuthProcessConfig({}) });
        assert.equal(issuerRuntime.isEnabled(config), true);
        const metadata = issuerRuntime.buildMetadata(config);
        assert.equal(metadata['issuer'], 'https://mcp.aurelin.org');
        assert.equal(metadata['authorization_endpoint'], 'https://mcp.aurelin.org/oauth/authorize');
        assert.equal(metadata['token_endpoint'], 'https://mcp.aurelin.org/oauth/token');
        assert.equal(metadata['jwks_uri'], 'https://mcp.aurelin.org/oauth/jwks.json');
        assert.equal(metadata['userinfo_endpoint'], 'https://mcp.aurelin.org/oauth/userinfo');
        assert.equal(metadata['client_id_metadata_document_supported'], true);
        assert.ok(/** @type {string[]} */ (metadata['grant_types_supported']).includes('refresh_token'));
        assert.deepEqual(metadata['token_endpoint_auth_methods_supported'], ['none', 'private_key_jwt']);
        assert.ok(/** @type {string[]} */ (metadata['scopes_supported']).includes('openid'));
        assert.ok(/** @type {string[]} */ (metadata['scopes_supported']).includes('offline_access'));
        assert.ok(/** @type {string[]} */ (metadata['claims_supported']).includes('email'));
        assert.deepEqual(buildProtectedResourceMetadata(config)['scopes_supported'], [
            'repo:read',
            'repo:write',
            'repo:validate',
            'repo:admin',
        ]);
        const clientMetadata = issuerRuntime.buildClientMetadata(config);
        assert.equal(clientMetadata['client_id'], 'https://mcp.aurelin.org/.well-known/oauth-client/codex-smoke.json');
        assert.deepEqual(clientMetadata['redirect_uris'], ['https://chatgpt.com/connector/oauth/codex-smoke']);
        assert.ok(/** @type {string[]} */ (clientMetadata['grant_types']).includes('refresh_token'));
    });

    it('maps tool annotations to planned OAuth scopes and mixed security schemes', () => {
        assert.equal(normalizeMcpAuthMode('dev-mixed-auth'), 'mixed-auth');
        const tools = getCanonicalMcpTools();
        const readTool = tools.find((tool) => tool.name === 'repo_status');
        const writeTool = tools.find((tool) => tool.name === 'repo_apply_patch');
        assert.ok(readTool);
        assert.ok(writeTool);
        assert.deepEqual(scopesForMcpTool(readTool), ['repo:read']);
        assert.deepEqual(scopesForMcpTool(writeTool), ['repo:write']);
        const schemes = securitySchemesForMcpTool(
            writeTool,
            readMcpAuthConfig({
                COPILOT_MCP_AUTH_MODE: 'mixed-auth',
                COPILOT_MCP_PUBLIC_URL: 'https://example.com/mcp',
                COPILOT_MCP_OAUTH_ISSUER: 'https://auth.example.com',
            }),
        );
        assert.ok(schemes.some((scheme) => scheme.type === 'noauth'));
        assert.ok(schemes.some((scheme) => scheme.type === 'oauth2'));
    });

    it('keeps temporary tunnel auth enforcement off by default outside oauth mode', async () => {
        const tools = getCanonicalMcpTools();
        const writeTool = tools.find((tool) => tool.name === 'repo_apply_patch');
        assert.ok(writeTool);
        assert.equal(normalizeMcpAuthEnforcement(undefined, 'mixed-auth'), 'off');
        assert.equal(parseBearerToken('Bearer abc.def'), 'abc.def');
        const decision = await authorizeMcpToolCall(
            writeTool,
            { bearerToken: undefined },
            readMcpAuthConfig({
                COPILOT_MCP_AUTH_MODE: 'mixed-auth',
                COPILOT_MCP_PUBLIC_URL: 'https://example.com/mcp',
            }),
        );
        assert.equal(decision.allowed, true);
        assert.equal(decision.required, false);
        assert.equal(decision.principal?.verified, false);
        assert.equal(decision.principal?.mode, 'none-dev');
        assert.equal(decision.principal?.key.length, 64);
    });

    it('does not bypass auth for public OAuth diagnostics outside oauth mode', async () => {
        const tools = getCanonicalMcpTools();
        const diagnosticTool = tools.find((tool) => tool.name === 'mcp_oauth_friction_audit');
        assert.ok(diagnosticTool);
        const env = {
            COPILOT_MCP_AUTH_MODE: 'mixed-auth',
            COPILOT_MCP_AUTH_ENFORCEMENT: 'all',
            COPILOT_MCP_PUBLIC_URL: 'https://example.com/mcp',
            COPILOT_MCP_PUBLIC_OAUTH_DIAGNOSTICS: 'true',
        };
        const config = readMcpAuthConfig(env);
        const decision = await authorizeMcpToolCall(diagnosticTool, { bearerToken: undefined }, config, env);
        assert.equal(decision.allowed, false);
        assert.equal(decision.code, 'MCP_AUTH_REQUIRED');
    });

    it('requires scoped auth when enforcement is enabled and accepts configured static bearer token', async () => {
        const tools = getCanonicalMcpTools();
        const writeTool = tools.find((tool) => tool.name === 'repo_apply_patch');
        assert.ok(writeTool);
        const env = {
            COPILOT_MCP_AUTH_MODE: 'mixed-auth',
            COPILOT_MCP_AUTH_ENFORCEMENT: 'write',
            COPILOT_MCP_PUBLIC_URL: 'https://example.com/mcp',
            COPILOT_MCP_STATIC_BEARER_TOKEN: 'dev-token',
            COPILOT_MCP_STATIC_BEARER_TOKEN_ENABLED: 'true',
        };
        const config = readMcpAuthConfig(env);
        const missing = await authorizeMcpToolCall(writeTool, { bearerToken: undefined }, config, env);
        assert.equal(missing.allowed, false);
        assert.equal(missing.code, 'MCP_AUTH_REQUIRED');
        assert.match(String(missing.challenge ?? ''), /repo:write/);
        const accepted = await authorizeMcpToolCall(writeTool, { bearerToken: 'dev-token' }, config, env);
        assert.equal(accepted.allowed, true);
        assert.equal(accepted.method, 'static-bearer');
    });

    it.each([
        ['https://chatgpt.com', 'http://127.0.0.1/callback', 'openid repo:read repo:write repo:validate repo:admin'],
        ['https://gemini.google.com', 'https://oauth-redirect.googleusercontent.com/r/aurelin-test', undefined],
        ['https://gemini.google.com', 'https://oauth-redirect.googleusercontent.com/r/readonly', 'repo:read'],
        ['https://gemini.google.com', 'https://oauth-redirect.googleusercontent.com/r/par', undefined],
        ['https://gemini.google.com', 'https://oauth-redirect-sandbox.googleusercontent.com/a/aurelin-test', '   '],
    ])('preserves scopes and rotates tokens after restart for %s %s', async (origin, redirectUri, requestedScope) => {
        const tempDir = await mkdtemp(path.join(os.tmpdir(), 'copilot-mcp-oauth-'));
        const oldEnv = snapshotEnv([
            'COPILOT_MCP_AUTH_MODE',
            'COPILOT_MCP_AUTH_ENFORCEMENT',
            'COPILOT_MCP_PUBLIC_URL',
            'COPILOT_MCP_CLOUDFLARE_PUBLIC_URL',
            'COPILOT_MCP_DEV_OAUTH_KEY_FILE',
            'COPILOT_MCP_DEV_OAUTH_REFRESH_TOKEN_FILE',
            'COPILOT_MCP_DEV_OAUTH_CLIENT_FILE',
            'COPILOT_MCP_AUDIT_FILE',
            'COPILOT_MCP_ALLOWED_ORIGINS',
        ]);
        /** @type {import('node:http').Server | null} */
        let server = null;
        /** @type {ReturnType<typeof createComposedMcpProcessHost> | null} */
        let processHost = null;
        try {
            const port = await allocateLoopbackPort();
            const resource = `http://127.0.0.1:${port}`;
            process.env['COPILOT_MCP_AUTH_MODE'] = 'oauth';
            process.env['COPILOT_MCP_AUTH_ENFORCEMENT'] = 'all';
            const issuer = origin === 'https://gemini.google.com' ? 'https://issuer.example.org' : resource;
            const key = randomBytes(32);
            await writeFile(path.join(tempDir, 'oauth-clients.json.owner.key'), key.toString('hex'), { mode: 0o600 });
            process.env['COPILOT_MCP_PUBLIC_URL'] = `${issuer}/mcp`;
            process.env['COPILOT_MCP_CLOUDFLARE_PUBLIC_URL'] = 'https://mcp.aurelin.org/mcp';
            process.env['COPILOT_MCP_DEV_OAUTH_KEY_FILE'] = path.join(tempDir, 'oauth-key.pem');
            process.env['COPILOT_MCP_DEV_OAUTH_REFRESH_TOKEN_FILE'] = path.join(tempDir, 'refresh-tokens.json');
            process.env['COPILOT_MCP_DEV_OAUTH_CLIENT_FILE'] = path.join(tempDir, 'oauth-clients.json');
            process.env['COPILOT_MCP_AUDIT_FILE'] = path.join(tempDir, 'audit.jsonl');
            delete process.env['COPILOT_MCP_ALLOWED_ORIGINS'];
            processHost = createComposedMcpProcessHost({
                hostId: `mcp-connection-profile-oauth-${randomBytes(6).toString('hex')}`,
                env: process.env,
                backgroundServices: false,
            });
            server = await startHttpMcpServer({
                host: '127.0.0.1',
                port,
                processHost,
                processConfig: processHost.processConfig,
            });
            const address = server.address();
            assert.ok(address && typeof address === 'object');
            assert.equal(address.port, port);

            const preflight = await fetch(`${resource}/.well-known/oauth-authorization-server`, {
                method: 'OPTIONS',
                headers: {
                    origin,
                    'access-control-request-method': 'GET',
                },
            });
            assert.equal(preflight.status, 204);
            assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
            assert.match(String(preflight.headers.get('access-control-allow-headers') ?? ''), /authorization/u);

            const registered = await postJson(
                `${resource}/oauth/register`,
                {
                    client_name: 'Unit Test Client',
                    redirect_uris: [redirectUri],
                    token_endpoint_auth_method: 'none',
                },
                origin,
            );
            const clientId = String(registered['client_id']);
            assert.match(clientId, /^mcp_dev_/u);
            const clientStoreText = await readFile(process.env['COPILOT_MCP_DEV_OAUTH_CLIENT_FILE'], 'utf8');
            assert.ok(clientStoreText.includes(clientId));
            await closeHttpMcpServer(server);
            server = null;
            await processHost.dispose();
            processHost = createComposedMcpProcessHost({
                hostId: `mcp-connection-profile-oauth-restart-${randomBytes(6).toString('hex')}`,
                env: process.env,
                backgroundServices: false,
            });
            server = await startHttpMcpServer({
                host: '127.0.0.1',
                port,
                processHost,
                processConfig: processHost.processConfig,
            });

            const codeVerifier = base64Url(randomBytes(32));
            const codeChallenge = base64Url(createHash('sha256').update(codeVerifier).digest());
            const authorize = new URL(`${resource}/oauth/authorize`);
            authorize.searchParams.set('response_type', 'code');
            authorize.searchParams.set('client_id', clientId);
            authorize.searchParams.set('redirect_uri', redirectUri);
            if (requestedScope !== undefined) authorize.searchParams.set('scope', requestedScope);
            const expectedScope = requestedScope?.trim() || 'repo:read repo:write repo:validate repo:admin';
            authorize.searchParams.set('resource', issuer);
            authorize.searchParams.set('code_challenge', codeChallenge);
            authorize.searchParams.set('code_challenge_method', 'S256');
            const state = redirectUri.endsWith('/par') ? 'p'.repeat(12288) : ' +/=%&'.padEnd(4096, 'g');
            authorize.searchParams.set('state', state);
            if (redirectUri.endsWith('/readonly')) {
                for (const invalid of ['x'.repeat(12289), '+'.repeat(4097), 'abc\r\nxyz']) {
                    const bad = new URL(authorize);
                    bad.searchParams.set('state', invalid);
                    const rejected = await fetch(bad, { redirect: 'manual' });
                    assert.equal(rejected.status, 400);
                    assert.equal(rejected.headers.has('location'), false);
                    assert.equal(rejected.headers.has('x-aurelin-ticket'), false);
                }
                const duplicate = new URL(authorize);
                duplicate.searchParams.append('state', 'other');
                assert.equal((await fetch(duplicate, { redirect: 'manual' })).status, 400);
                const badPar = new URLSearchParams(authorize.searchParams);
                badPar.set('state', 'x'.repeat(12289));
                assert.equal(
                    (await fetch(resource + '/oauth/par', { method: 'POST', headers: { origin }, body: badPar }))
                        .status,
                    400,
                );
            }
            if (redirectUri.endsWith('/par')) {
                const par = await postForm(resource + '/oauth/par', Object.fromEntries(authorize.searchParams), origin);
                authorize.search = new URLSearchParams({
                    client_id: clientId,
                    request_uri: String(par['request_uri']),
                }).toString();
            }
            let authorizationResponse = await fetch(authorize, { redirect: 'manual' });
            if (issuer !== resource) {
                assert.equal(authorizationResponse.status, 200);
                assert.equal(authorizationResponse.headers.get('referrer-policy'), 'strict-origin');
                assert.equal(authorizationResponse.headers.has('location'), false);
                const ticket = authorizationResponse.headers.get('x-aurelin-ticket');
                assert.ok(ticket);
                const html = await authorizationResponse.text();
                assert.equal(html.includes(state), false);
                assert.ok(html.includes(expectedScope) && html.includes(redirectUri) && html.includes(clientId));
                const proof = createHmac('sha256', key)
                    .update('aurelin-consent-v1:' + ticket)
                    .digest('hex')
                    .slice(0, 32);
                const submit = (requestOrigin = issuer, code = proof, accept = 'application/json') =>
                    fetch(resource + '/oauth/authorize', {
                        method: 'POST',
                        redirect: 'manual',
                        headers: { origin: requestOrigin, accept },
                        body: new URLSearchParams({ ticket, proof: code, decision: 'approve', scope: 'repo:admin' }),
                    });
                assert.equal((await submit(origin)).status, 403);
                const deniedOrigin = await submit('null', proof, 'text/html');
                assert.equal(deniedOrigin.status, 403);
                assert.match(deniedOrigin.headers.get('content-type') ?? '', /text\/html/u);
                const typo = await submit(issuer, 'typo', 'text/html');
                assert.equal(typo.status, 403);
                assert.match(await typo.text(), /restantes: 2/u);
                authorizationResponse = await submit(issuer, '  ' + proof + '  ');
                assert.equal((await submit()).status, 403);
                if (!redirectUri.endsWith('/par')) {
                    const challenge = await fetch(authorize, { redirect: 'manual' });
                    const token = challenge.headers.get('x-aurelin-ticket');
                    assert.ok(token);
                    const correct = createHmac('sha256', key)
                        .update('aurelin-consent-v1:' + token)
                        .digest('hex')
                        .slice(0, 32);
                    for (const code of [proof, proof, proof, correct]) {
                        const denied = await fetch(resource + '/oauth/authorize', {
                            method: 'POST',
                            redirect: 'manual',
                            headers: { origin: issuer },
                            body: new URLSearchParams({ ticket: token, proof: code, decision: 'approve' }),
                        });
                        assert.equal(denied.status, 403);
                    }
                    for (const decision of ['deny', 'approve']) {
                        const fresh = await fetch(authorize, { redirect: 'manual' });
                        const next = fresh.headers.get('x-aurelin-ticket');
                        assert.ok(next && next !== ticket);
                        const invalid = await fetch(resource + '/oauth/authorize', {
                            method: 'POST',
                            redirect: 'manual',
                            headers: { origin: issuer },
                            body: new URLSearchParams({ ticket: next, proof, decision }),
                        });
                        assert.equal(invalid.status, 403);
                        assert.equal(invalid.headers.has('location'), false);
                    }
                }
            }
            assert.equal(authorizationResponse.status, 302);
            const location = authorizationResponse.headers.get('location');
            assert.ok(location);
            assert.deepEqual(new URL(location).searchParams.getAll('state'), [state]);
            assert.equal(new URL(location).origin, new URL(redirectUri).origin);
            assert.equal(new URL(location).pathname, new URL(redirectUri).pathname);
            const code = new URL(location).searchParams.get('code');
            assert.ok(code);

            const tokenSet = await postForm(
                `${resource}/oauth/token`,
                {
                    grant_type: 'authorization_code',
                    client_id: clientId,
                    redirect_uri: redirectUri,
                    code,
                    code_verifier: codeVerifier,
                    resource: issuer,
                },
                origin,
            );
            assert.equal(tokenSet['scope'], expectedScope);
            const refreshToken = String(tokenSet['refresh_token']);
            assert.match(refreshToken, /^rt_/u);
            const storeText = await readFile(process.env['COPILOT_MCP_DEV_OAUTH_REFRESH_TOKEN_FILE'], 'utf8');
            assert.equal(storeText.includes(refreshToken), false);
            assert.ok(storeText.includes(hashRefreshTokenForTest(refreshToken)));

            await closeHttpMcpServer(server);
            server = null;
            await processHost.dispose();
            processHost = createComposedMcpProcessHost({
                hostId: `mcp-connection-profile-refresh-restart-${randomBytes(6).toString('hex')}`,
                env: process.env,
                backgroundServices: false,
            });
            const persistenceAfterRestart = await processHost.authRuntime.issuerRuntime.readPersistenceStatus();
            assert.equal(persistenceAfterRestart.loadedFromFile, true);
            assert.equal(persistenceAfterRestart.tokenCount, 1);
            server = await startHttpMcpServer({
                host: '127.0.0.1',
                port,
                processHost,
                processConfig: processHost.processConfig,
            });

            const refreshed = await postForm(
                `${resource}/oauth/token`,
                {
                    grant_type: 'refresh_token',
                    client_id: clientId,
                    refresh_token: refreshToken,
                    resource: issuer,
                },
                origin,
            );
            assert.equal(refreshed['scope'], expectedScope);
            assert.equal(typeof refreshed['access_token'], 'string');
            assert.match(String(refreshed['refresh_token']), /^rt_/u);
            assert.notEqual(refreshed['refresh_token'], refreshToken);
            const rotatedRefreshToken = String(refreshed['refresh_token']);

            const revokeResponse = await fetch(`${resource}/oauth/revoke`, {
                method: 'POST',
                headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
                body: new URLSearchParams({
                    token: rotatedRefreshToken,
                    token_type_hint: 'refresh_token',
                    client_id: clientId,
                }),
            });
            assert.equal(revokeResponse.status, 200);
            const persistenceAfterRevoke = await processHost.authRuntime.issuerRuntime.readPersistenceStatus();
            assert.equal(persistenceAfterRevoke.tokenCount, 0);
            const refreshStoreAfterRevoke = JSON.parse(
                await readFile(process.env['COPILOT_MCP_DEV_OAUTH_REFRESH_TOKEN_FILE'], 'utf8'),
            );
            assert.equal(refreshStoreAfterRevoke.consumedRefreshTokenHashes.length, 0);
            assert.equal(refreshStoreAfterRevoke.revokedRefreshTokenFamilies.length, 1);
            const revokedRefreshResponse = await fetch(`${resource}/oauth/token`, {
                method: 'POST',
                headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
                body: new URLSearchParams({
                    grant_type: 'refresh_token',
                    client_id: clientId,
                    refresh_token: rotatedRefreshToken,
                    resource: issuer,
                }),
            });
            assert.equal(revokedRefreshResponse.status, 400);
            assert.equal((await revokedRefreshResponse.json()).error, 'invalid_grant');

            const compatibility = await processHost.toolCapabilities.audit.readCompatibilitySummary({
                tailBytes: 512 * 1024,
                maxEvents: 5000,
            });
            assert.ok(compatibility.oauth.clientActivity.bySource.dcr > 0);
            assert.ok((compatibility.oauth.clientActivity.byResolution['dynamic-registration'] ?? 0) > 0);
            assert.ok(compatibility.oauth.grants.byGrantType.authorization_code > 0);
            assert.ok(compatibility.oauth.grants.byGrantType.refresh_token > 0);
            assert.ok(compatibility.oauth.grants.byClientSource.dcr > 0);
            assert.ok(compatibility.oauth.grants.byOutcome.succeeded >= 2);
            const auditText = await readFile(process.env['COPILOT_MCP_AUDIT_FILE'], 'utf8');
            assert.equal(auditText.includes(clientId), false);
            assert.equal(auditText.includes(refreshToken), false);
        } finally {
            if (server) await closeHttpMcpServer(server);
            await processHost?.dispose();
            restoreEnv(oldEnv);
            await rm(tempDir, { recursive: true, force: true });
        }
    });

    it('returns active refresh credentials to baseline after repeated canonical CIMD smoke runs', async () => {
        const tempDir = await mkdtemp(path.join(os.tmpdir(), 'copilot-mcp-oauth-smoke-hygiene-'));
        const oldEnv = snapshotEnv([
            'COPILOT_MCP_AUTH_MODE',
            'COPILOT_MCP_AUTH_ENFORCEMENT',
            'COPILOT_MCP_PUBLIC_URL',
            'COPILOT_MCP_CLOUDFLARE_PUBLIC_URL',
            'COPILOT_MCP_DEV_OAUTH_KEY_FILE',
            'COPILOT_MCP_DEV_OAUTH_REFRESH_TOKEN_FILE',
            'COPILOT_MCP_DEV_OAUTH_CLIENT_FILE',
            'COPILOT_MCP_AUDIT_FILE',
            'COPILOT_MCP_ALLOWED_ORIGINS',
        ]);
        /** @type {import('node:http').Server | null} */
        let server = null;
        /** @type {ReturnType<typeof createComposedMcpProcessHost> | null} */
        let processHost = null;
        try {
            const port = await allocateLoopbackPort();
            const resource = `http://127.0.0.1:${port}`;
            process.env['COPILOT_MCP_AUTH_MODE'] = 'oauth';
            process.env['COPILOT_MCP_AUTH_ENFORCEMENT'] = 'all';
            process.env['COPILOT_MCP_PUBLIC_URL'] = `${resource}/mcp`;
            process.env['COPILOT_MCP_CLOUDFLARE_PUBLIC_URL'] = 'https://mcp.aurelin.org/mcp';
            process.env['COPILOT_MCP_DEV_OAUTH_KEY_FILE'] = path.join(tempDir, 'oauth-key.pem');
            process.env['COPILOT_MCP_DEV_OAUTH_REFRESH_TOKEN_FILE'] = path.join(tempDir, 'refresh-tokens.json');
            process.env['COPILOT_MCP_DEV_OAUTH_CLIENT_FILE'] = path.join(tempDir, 'oauth-clients.json');
            process.env['COPILOT_MCP_AUDIT_FILE'] = path.join(tempDir, 'audit.jsonl');
            process.env['COPILOT_MCP_ALLOWED_ORIGINS'] =
                'https://chatgpt.com,https://claude.ai,https://gemini.google.com,http://127.0.0.1';

            processHost = createComposedMcpProcessHost({
                hostId: `mcp-oauth-smoke-hygiene-${randomBytes(6).toString('hex')}`,
                env: process.env,
                backgroundServices: false,
            });
            server = await startHttpMcpServer({
                host: '127.0.0.1',
                port,
                processHost,
                processConfig: processHost.processConfig,
            });
            const baseline = await processHost.authRuntime.issuerRuntime.readPersistenceStatus();
            assert.equal(baseline.tokenCount, 0);

            for (let iteration = 1; iteration <= 2; iteration += 1) {
                const smoke = await runMcpOAuthSmoke({
                    env: process.env,
                    resource,
                    timeoutMs: 5_000,
                    retryAttempts: 1,
                    retryBaseDelayMs: 0,
                    retryMaxDelayMs: 0,
                    runDcrCompatibility: false,
                    runLegacyCompatibility: false,
                    runPrivateKeyJwt: false,
                    runNegativeResourceChecks: false,
                    localToolNames: getCanonicalMcpTools().map((tool) => tool.name),
                });
                assert.equal(
                    smoke['ok'],
                    true,
                    `canonical CIMD smoke ${iteration} should pass: ${JSON.stringify(smoke['failedChecks'])}`,
                );
                const cimd = /** @type {Record<string, unknown>} */ (smoke['cimdFlow']);
                assert.equal(cimd['primaryOk'], true);
                const cleanup = /** @type {Record<string, unknown>} */ (cimd['cleanup']);
                assert.equal(cleanup['ok'], true);

                /** @type {typeof baseline} */
                const persistence = await processHost.authRuntime.issuerRuntime.readPersistenceStatus();
                assert.equal(persistence.tokenCount, baseline.tokenCount);
                /** @type {string} */
                const persistedText = await readFile(process.env['COPILOT_MCP_DEV_OAUTH_REFRESH_TOKEN_FILE'], 'utf8');
                const persisted = JSON.parse(persistedText);
                assert.equal(persisted.tokens.length, 0);
                assert.equal(/"rt_[A-Za-z0-9_-]+"/u.test(persistedText), false);
                // Revocation tombstones are intentionally retained for replay safety, but are time-bounded to 30 days.
                assert.ok(persisted.revokedRefreshTokenFamilies.length >= iteration);
                assert.ok(
                    persisted.revokedRefreshTokenFamilies.every(
                        (/** @type {unknown} */ record) =>
                            record !== null &&
                            typeof record === 'object' &&
                            'expiresAt' in record &&
                            Number(record.expiresAt) > Date.now() &&
                            Number(record.expiresAt) <= Date.now() + 30 * 24 * 60 * 60 * 1000 + 5_000,
                    ),
                );
            }
        } finally {
            if (server) await closeHttpMcpServer(server);
            await processHost?.dispose();
            restoreEnv(oldEnv);
            await rm(tempDir, { recursive: true, force: true });
        }
    });

    it('authorizes exact trusted CIMD clients and persists only aggregate host-class evidence', async () => {
        const tempDir = await mkdtemp(path.join(os.tmpdir(), 'copilot-mcp-claude-oauth-'));
        const oldEnv = snapshotEnv([
            'COPILOT_MCP_AUTH_MODE',
            'COPILOT_MCP_AUTH_ENFORCEMENT',
            'COPILOT_MCP_PUBLIC_URL',
            'COPILOT_MCP_CLOUDFLARE_PUBLIC_URL',
            'COPILOT_MCP_DEV_OAUTH_KEY_FILE',
            'COPILOT_MCP_DEV_OAUTH_REFRESH_TOKEN_FILE',
            'COPILOT_MCP_DEV_OAUTH_CLIENT_FILE',
            'COPILOT_MCP_AUDIT_FILE',
            'COPILOT_MCP_DEV_OAUTH_DIAGNOSTICS_ENABLED',
            'COPILOT_MCP_DEV_OAUTH_TRUST_CLAUDE_CIMD_FALLBACK',
            'COPILOT_MCP_ALLOWED_ORIGINS',
        ]);
        /** @type {import('node:http').Server | null} */
        let server = null;
        /** @type {ReturnType<typeof createComposedMcpProcessHost> | null} */
        let processHost = null;
        try {
            const port = await allocateLoopbackPort();
            const resource = `http://127.0.0.1:${port}`;
            process.env['COPILOT_MCP_AUTH_MODE'] = 'oauth';
            process.env['COPILOT_MCP_AUTH_ENFORCEMENT'] = 'all';
            process.env['COPILOT_MCP_PUBLIC_URL'] = `${resource}/mcp`;
            process.env['COPILOT_MCP_CLOUDFLARE_PUBLIC_URL'] = 'https://mcp.aurelin.org/mcp';
            process.env['COPILOT_MCP_DEV_OAUTH_KEY_FILE'] = path.join(tempDir, 'oauth-key.pem');
            process.env['COPILOT_MCP_DEV_OAUTH_REFRESH_TOKEN_FILE'] = path.join(tempDir, 'refresh-tokens.json');
            process.env['COPILOT_MCP_DEV_OAUTH_CLIENT_FILE'] = path.join(tempDir, 'oauth-clients.json');
            process.env['COPILOT_MCP_AUDIT_FILE'] = path.join(tempDir, 'audit.jsonl');
            process.env['COPILOT_MCP_DEV_OAUTH_DIAGNOSTICS_ENABLED'] = 'true';
            process.env['COPILOT_MCP_DEV_OAUTH_TRUST_CLAUDE_CIMD_FALLBACK'] = 'true';
            process.env['COPILOT_MCP_ALLOWED_ORIGINS'] = 'https://claude.ai,http://127.0.0.1';
            processHost = createComposedMcpProcessHost({
                hostId: `mcp-connection-profile-claude-${randomBytes(6).toString('hex')}`,
                env: process.env,
                backgroundServices: false,
            });
            server = await startHttpMcpServer({
                host: '127.0.0.1',
                port,
                processHost,
                processConfig: processHost.processConfig,
            });
            const address = server.address();
            assert.ok(address && typeof address === 'object');
            assert.equal(address.port, port);

            const codeVerifier = base64Url(randomBytes(32));
            const codeChallenge = base64Url(createHash('sha256').update(codeVerifier).digest());
            const authorize = new URL(`${resource}/oauth/authorize`);
            authorize.searchParams.set('response_type', 'code');
            authorize.searchParams.set('client_id', 'https://claude.ai/oauth/mcp-oauth-client-metadata');
            authorize.searchParams.set('redirect_uri', 'https://claude.ai/api/mcp/auth_callback');
            authorize.searchParams.set('scope', 'repo:read');
            authorize.searchParams.set('resource', resource);
            authorize.searchParams.set('code_challenge', codeChallenge);
            authorize.searchParams.set('code_challenge_method', 'S256');

            const authorizationResponse = await fetch(authorize, { redirect: 'manual' });
            assert.equal(authorizationResponse.status, 302);
            const location = authorizationResponse.headers.get('location');
            assert.ok(location);
            const callback = new URL(location);
            assert.equal(callback.origin, 'https://claude.ai');
            assert.equal(callback.pathname, '/api/mcp/auth_callback');
            assert.ok(callback.searchParams.get('code'));

            const statusResponse = await fetch(`${resource}/oauth/status`);
            assert.equal(statusResponse.status, 200);
            const status = /** @type {Record<string, unknown>} */ (await statusResponse.json());
            assert.equal(status['trustedClaudeCimdFallbackEnabled'], true);

            const chatGptVerifier = base64Url(randomBytes(32));
            const chatGptChallenge = base64Url(createHash('sha256').update(chatGptVerifier).digest());
            const chatGptAuthorize = new URL(`${resource}/oauth/authorize`);
            chatGptAuthorize.searchParams.set('response_type', 'code');
            chatGptAuthorize.searchParams.set('client_id', 'https://chatgpt.com/oauth/unit_test/client.json');
            chatGptAuthorize.searchParams.set('redirect_uri', 'https://chatgpt.com/connector/oauth/unit_test');
            chatGptAuthorize.searchParams.set('scope', 'repo:read');
            chatGptAuthorize.searchParams.set('resource', resource);
            chatGptAuthorize.searchParams.set('code_challenge', chatGptChallenge);
            chatGptAuthorize.searchParams.set('code_challenge_method', 'S256');
            const chatGptAuthorizationResponse = await fetch(chatGptAuthorize, { redirect: 'manual' });
            assert.equal(chatGptAuthorizationResponse.status, 302);
            const chatGptLocation = chatGptAuthorizationResponse.headers.get('location');
            assert.ok(chatGptLocation);
            assert.equal(new URL(chatGptLocation).origin, 'https://chatgpt.com');

            // ChatGPT's current platform-wide CIMD identity no longer carries a per-connector handle. Keep this exact
            // production shape protected independently from the older /oauth/<handle>/client.json compatibility path.
            const platformVerifier = base64Url(randomBytes(32));
            const platformChallenge = base64Url(createHash('sha256').update(platformVerifier).digest());
            const platformAuthorize = new URL(`${resource}/oauth/authorize`);
            platformAuthorize.searchParams.set('response_type', 'code');
            platformAuthorize.searchParams.set('client_id', 'https://chatgpt.com/oauth/client.json');
            platformAuthorize.searchParams.set('redirect_uri', 'https://chatgpt.com/connector_platform_oauth_redirect');
            platformAuthorize.searchParams.set('scope', 'repo:read offline_access');
            platformAuthorize.searchParams.set('resource', resource);
            platformAuthorize.searchParams.set('code_challenge', platformChallenge);
            platformAuthorize.searchParams.set('code_challenge_method', 'S256');
            const platformAuthorizationResponse = await fetch(platformAuthorize, { redirect: 'manual' });
            assert.equal(platformAuthorizationResponse.status, 302);
            const platformLocation = platformAuthorizationResponse.headers.get('location');
            assert.ok(platformLocation);
            const platformCallback = new URL(platformLocation);
            assert.equal(platformCallback.origin, 'https://chatgpt.com');
            assert.equal(platformCallback.pathname, '/connector_platform_oauth_redirect');
            assert.ok(platformCallback.searchParams.get('code'));

            const compatibility = await processHost.toolCapabilities.audit.readCompatibilitySummary({
                tailBytes: 256 * 1024,
                maxEvents: 2000,
            });
            assert.ok(compatibility.oauth.clientActivity.bySource.cimd >= 3);
            assert.ok(compatibility.oauth.clientActivity.byHostClass.claude > 0);
            assert.ok(compatibility.oauth.clientActivity.byHostClass.chatgpt >= 2);
            assert.ok((compatibility.oauth.clientActivity.byResolution['trusted-fallback'] ?? 0) >= 3);
            const auditText = await readFile(process.env['COPILOT_MCP_AUDIT_FILE'], 'utf8');
            assert.equal(auditText.includes('https://claude.ai/oauth/mcp-oauth-client-metadata'), false);
            assert.equal(auditText.includes('https://chatgpt.com/oauth/unit_test/client.json'), false);
            assert.equal(auditText.includes('https://chatgpt.com/oauth/client.json'), false);
        } finally {
            if (server) await closeHttpMcpServer(server);
            await processHost?.dispose();
            restoreEnv(oldEnv);
            await rm(tempDir, { recursive: true, force: true });
        }
    });
});

/** @param {import('node:http').Server} server */
async function closeHttpMcpServer(server) {
    if (!server.listening) return;
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve(undefined))));
}

/**
 * @param {string[]} keys
 * @returns {Record<string, string | undefined>}
 */
function snapshotEnv(keys) {
    return Object.fromEntries(keys.map((key) => [key, process.env[key]]));
}

/**
 * @param {Record<string, string | undefined>} snapshot
 * @returns {void}
 */
function restoreEnv(snapshot) {
    for (const [key, value] of Object.entries(snapshot)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
}

/**
 * @param {Buffer} buffer
 * @returns {string}
 */
function base64Url(buffer) {
    return buffer.toString('base64').replace(/=/gu, '').replace(/\+/gu, '-').replace(/\//gu, '_');
}

/**
 * @param {string} token
 * @returns {string}
 */
function hashRefreshTokenForTest(token) {
    return createHash('sha256').update(token).digest('hex');
}

/**
 * @param {string} url
 * @param {Record<string, unknown>} body
 * @returns {Promise<Record<string, unknown>>}
 */
async function postJson(url, body, origin = 'https://chatgpt.com') {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify(body),
    });
    const text = await response.text();
    assert.ok(response.ok, `${response.status} ${text}`);
    return /** @type {Record<string, unknown>} */ (JSON.parse(text));
}

/**
 * @param {string} url
 * @param {Record<string, string>} body
 * @returns {Promise<Record<string, unknown>>}
 */
async function postForm(url, body, origin = 'https://chatgpt.com') {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
        body: new URLSearchParams(body),
    });
    const text = await response.text();
    assert.ok(response.ok, `${response.status} ${text}`);
    return /** @type {Record<string, unknown>} */ (JSON.parse(text));
}
