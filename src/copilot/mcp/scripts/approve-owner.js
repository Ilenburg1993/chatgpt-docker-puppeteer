// @ts-check
import { ownerProof, readDevOAuthProcessConfig } from '#copilot/mcp/public/auth';
process.stdout.write(
    (await ownerProof(process.argv[2] ?? '', readDevOAuthProcessConfig().persistence.clientFile)) + '\n',
);
