// @ts-check
/** @param {readonly {name:string,parameters?:unknown}[]} tools */
export function inspectSchemas(tools) {
    const invalid = tools
        .filter(
            ({ parameters: p }) =>
                !p ||
                typeof p !== 'object' ||
                Reflect.get(p, 'type') !== 'object' ||
                !Reflect.get(p, 'properties') ||
                typeof Reflect.get(p, 'properties') !== 'object' ||
                Array.isArray(Reflect.get(p, 'properties')),
        )
        .map((t) => t.name);
    return { ok: tools.length > 0 && !invalid.length, count: tools.length, invalid };
}
/** @typedef {{pingOk?:boolean,authenticated?:boolean|null,modelValidated?:boolean|null}} Preflight */
/** @typedef {{preflight: Preflight|null, schemas:ReturnType<typeof inspectSchemas>|null, namespace:boolean|null,hub:boolean,byok:boolean,providerReady:boolean,session:boolean}} Snapshot */
/** @param {Snapshot} state */
export function assessTerminal(state) {
    const { preflight, schemas, namespace, hub, byok, providerReady, session } = state;
    const blocked = [],
        warnings = [];
    if (!session) blocked.push('sessão SDK ausente');
    if (!schemas?.ok) blocked.push('registro de ferramentas inválido');
    if (byok ? !providerReady : preflight?.authenticated === false)
        blocked.push(byok ? 'provedor sem configuração válida' : 'autenticação Copilot ausente');
    if (!preflight?.pingOk) warnings.push('ping SDK não confirmado');
    if (!byok && preflight?.authenticated == null) warnings.push('autenticação não verificada');
    if (!byok && preflight?.modelValidated === false) warnings.push('modelo não localizado');
    if (!hub) warnings.push('persistência do hub ausente');
    if (namespace !== true) warnings.push(namespace === false ? 'namespace bloqueado' : 'namespace não verificado');
    return {
        status: blocked.length ? 'blocked' : warnings.length ? 'degraded' : 'ready',
        reasons: [...blocked, ...warnings],
        toolCount: schemas?.count ?? 0,
        namespace,
        hub,
        authenticated: preflight?.authenticated ?? null,
        byok,
    };
}
/** @type {Snapshot} */
const boot = {
    preflight: null,
    schemas: null,
    namespace: null,
    hub: false,
    byok: false,
    providerReady: false,
    session: false,
};
/** @param {Partial<Snapshot>} change */
export function recordTerminalReadiness(change) {
    Object.assign(boot, change);
    return assessTerminal(boot);
}
export function terminalReadiness() {
    return assessTerminal(boot);
}
