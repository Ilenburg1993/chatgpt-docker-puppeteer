// @ts-check
/** @typedef {ReturnType<typeof import('./env-profile-store.js').readModelGatewayByokProfileSummaries>[number]} Profile */
/** @typedef {{agentProbeStatus?:string|null,lastAgentProbeSuccessAt?:number|null,lastAgentProbeFailureAt?:number|null,lastStatus?:string|null,lastFailureAt?:number|null}} Health */

/** @param {Profile[]} profiles @param {(p:Profile)=>Health|null} health @param {number} [now] */
export function rankTerminalProfiles(profiles, health, now = Date.now()) {
    return profiles
        .map((profile) => {
            const h = health(profile);
            const success = h?.lastAgentProbeSuccessAt ?? 0;
            const failure = Math.max(
                h?.lastStatus === 'failed' ? (h.lastFailureAt ?? 0) : 0,
                h?.lastAgentProbeFailureAt ?? 0,
            );
            const cooling = failure > success && now - failure < 900000;
            const proven = h?.agentProbeStatus === 'ok' && success > failure && now - success < 86400000;
            const model = profile.model?.trim();
            const configured = profile.ready === true && Boolean(model && model !== 'auto') && !profile.errors?.length;
            const free = profile.profileFreeTier === true;
            const automatic = configured && free && !cooling;
            // A free pool can route around an unavailable individual model. Never trust the label without a live test.
            const pool = /(?:^|\/)free$/iu.test(model ?? '');
            const score =
                Number(automatic) * 100 +
                Number(configured) * 50 +
                Number(proven) * 20 +
                Number(pool) * 8 +
                Number(profile.profileCostSource?.startsWith('metadata.') === true) * 4 +
                Number(free);
            const status = !configured
                ? 'configuração incompleta'
                : cooling
                  ? 'falha recente'
                  : proven
                    ? 'teste recente aprovado'
                    : 'sem teste recente';
            return { profile, automatic, score, status, free };
        })
        .sort((a, b) => b.score - a.score || a.profile.name.localeCompare(b.profile.name));
}
