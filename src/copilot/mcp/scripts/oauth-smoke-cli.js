#!/usr/bin/env node
// @ts-check

import { ownerProof, readDevOAuthProcessConfig } from '#copilot/mcp/public/auth';
import { runMcpOAuthSmoke } from '#copilot/mcp/public/diagnostics/oauth-smoke';
import { getCanonicalMcpTools } from '#copilot/mcp/public/registry';

const env = process.env;
const { clientFile } = readDevOAuthProcessConfig(env).persistence;
const report = await runMcpOAuthSmoke({
    env,
    ...(process.argv.includes('--approve-owner') ? { approveOwner: (ticket) => ownerProof(ticket, clientFile) } : {}),
    localToolNames: getCanonicalMcpTools().map((tool) => tool.name),
});
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (!report['ok']) process.exitCode = 1;
