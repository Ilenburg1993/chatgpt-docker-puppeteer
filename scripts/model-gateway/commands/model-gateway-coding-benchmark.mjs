// @ts-check
import { readFileSync } from 'node:fs';
import { readBoundedResponseJson } from '#copilot/infra/public/platform/http-response';

// Closed edit vocabulary. Never run source returned by a model.
const prompt = `Repair five independent Node.js functions by filling each ? with one of the given choices. Return only a JSON array of five strings, in order.
1. Preserve 0, false, and empty string, replacing only null and undefined. (x,d)=>x ? d. Choices: ||, ??, &&
2. Cache has TTL 5. Age 5 must expire. (age)=>age ? 5 returns whether still valid. Choices: >=, <=, <, >
3. Return a fresh array of numbers in ascending order without changing input. xs=>xs.?( (a,b)=>a-b ). Choices: sort, toSorted, reverse
4. Wait for all inputs even on rejection, retaining individual outcomes. ps=>Promise.?(ps). Choices: any, all, allSettled, race
5. Output of this unmodified function as a string: ()=>[1,2,3].map(parseInt).join(','). Choices: 1,2,3 or 1,NaN,NaN or NaN,NaN,NaN`;
const expected = ['??', '<', 'toSorted', 'allSettled', [1, 2, 3].map(parseInt).join(',')];
/** @param {unknown} answer */
function grade(answer) {
    let values;
    try {
        values = typeof answer === 'string' ? JSON.parse(answer.trim()) : null;
    } catch {
        values = null;
    }
    const valid =
        Array.isArray(values) && values.length === expected.length && values.every((v) => typeof v === 'string');
    const passed = expected.map((v, i) => valid && values[i] === v);
    return { valid, passed, score: valid ? passed.filter(Boolean).length : null, total: expected.length };
}

/** @param {string} profile @param {string} model */
async function run(profile, model) {
    const { bootstrapApplicationInfraSqliteProvider, disposeApplicationInfra } =
        await import('../../../src/copilot/boot/application-infra.js');
    await bootstrapApplicationInfraSqliteProvider();
    try {
        const { modelGatewayCatalogSearchTool } = await import('../../../src/copilot/tools/model-gateway/index.js');
        const { createModelGatewayEnvProfileStore } =
            await import('../../../src/copilot/model-gateway/profiles/env-profile-store.js');
        const response = JSON.parse(
            String(
                await modelGatewayCatalogSearchTool.handler({
                    query: 'coding:free',
                    providerId: null,
                    requireTools: false,
                    requireStreaming: false,
                    requireReasoning: false,
                    onlyEligible: false,
                    limit: 50,
                }),
            ),
        );
        const row = response.data?.entries?.find(
            (/** @type {Record<string,unknown>} */ r) =>
                r['providerProfile'] === profile &&
                r['providerModel'] === model &&
                r['agent'] === true &&
                r['next'] === 'route_plan' &&
                r['routeProfile'] === 'default',
        );
        const base =
            row?.providerId === 'kilo'
                ? 'https://api.kilo.ai/api/gateway'
                : row?.providerId === 'openrouter'
                  ? 'https://openrouter.ai/api/v1'
                  : null;
        if (!base || !(model.endsWith(':free') || model === 'openrouter/free' || model === 'kilo-auto/free'))
            return { status: 'not_verified_free' };
        const env = { ...process.env, COPILOT_BYOK_PROFILE: profile };
        for (const k of [
            'COPILOT_BYOK_API_KEY',
            'COPILOT_BYOK_BEARER_TOKEN',
            'COPILOT_BYOK_HEADERS_JSON',
            'COPILOT_BYOK_BASE_URL',
            'COPILOT_BYOK_PROVIDER_PRESET',
            'COPILOT_MODEL_GATEWAY_PROVIDER_ID',
            'COPILOT_BYOK_MODEL',
        ])
            Reflect.deleteProperty(env, k);
        const { env: e, profile: p } = createModelGatewayEnvProfileStore({ env }).materializeActiveEnv({
            preserveGatewayRoute: false,
        });
        const key = e['COPILOT_BYOK_API_KEY'] || e['COPILOT_BYOK_BEARER_TOKEN'];
        if (
            !key ||
            p?.name !== profile ||
            e['COPILOT_BYOK_BASE_URL'] !== base ||
            e['COPILOT_BYOK_HEADERS_JSON'] ||
            (e['COPILOT_BYOK_API_KEY'] && e['COPILOT_BYOK_BEARER_TOKEN'])
        )
            return { status: 'binding_mismatch' };
        const start = performance.now();
        try {
            const r = await fetch(base + '/chat/completions', {
                method: 'POST',
                redirect: 'error',
                signal: AbortSignal.timeout(45000),
                headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
                body: JSON.stringify({
                    model,
                    messages: [{ role: 'user', content: prompt }],
                    max_tokens: 3072,
                    reasoning: { effort: 'low' },
                    stream: false,
                }),
            });
            if (!r.ok) {
                await r.body?.cancel();
                return { status: 'http_error', http: r.status, ms: Math.round(performance.now() - start) };
            }
            const data = await readBoundedResponseJson(r, { maxBytes: 262144 });
            const choice = Reflect.get(Object(data), 'choices')?.[0];
            const result = grade(choice?.message?.content);
            if (!result.valid)
                return {
                    status:
                        choice?.finish_reason === 'length'
                            ? 'truncated'
                            : choice?.message?.content
                              ? 'invalid_output'
                              : 'empty',
                    ms: Math.round(performance.now() - start),
                };
            return {
                status: 'graded',
                ms: Math.round(performance.now() - start),
                ...result,
            };
        } catch (err) {
            return {
                status: err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'response_error',
                ms: Math.round(performance.now() - start),
            };
        }
    } finally {
        await disposeApplicationInfra();
    }
}
const [mode, profile, model, ...extra] = process.argv.slice(2);
if (mode === '--prompt') console.log(prompt);
else if (mode === '--grade') console.log(JSON.stringify(grade(readFileSync(0, 'utf8'))));
else if (mode === '--live' && profile && model && !extra.length) {
    const result = await run(profile, model);
    console.log(JSON.stringify({ suite: 'js-edits-v1', profile, model, ...result }));
    if (result.status !== 'graded') process.exitCode = 1;
} else {
    console.log('codingBenchmark --prompt | --grade < answer.json | --live PROFILE MODEL');
    process.exitCode = 2;
}
