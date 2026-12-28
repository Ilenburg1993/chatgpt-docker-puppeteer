// @ts-check
/**
 * Presenter puro para narrativa de tools no terminal.
 *
 * O SDK envia eventos de tool em formatos diferentes conforme origem. Este módulo concentra a heurística visual: nome
 * legível, caminho provável, intenção operacional e preview seguro para stdout.
 *
 * @module copilot/terminal/tool-activity-presenter
 */

import { resolveToolName } from '#copilot/config';
import { introspectToolTargets } from '#copilot/observability/tool-target-introspection';
import path from 'node:path';

const FILE_OPERATION_PATTERNS = /** @type {const} */ ([
    { match: /\b(read|view|open|cat|show)\b/i, operation: 'read', label: 'lendo arquivo' },
    { match: /\b(write|create|save)\b/i, operation: 'write', label: 'escrevendo arquivo' },
    { match: /\b(edit|patch|apply|update|replace)\b/i, operation: 'edit', label: 'editando arquivo' },
    { match: /\b(copy|cp)\b/i, operation: 'copy', label: 'copiando arquivo' },
    { match: /\b(move|mv|rename)\b/i, operation: 'move', label: 'movendo arquivo' },
    { match: /\b(delete|remove|rm)\b/i, operation: 'delete', label: 'removendo arquivo' },
    { match: /\b(list|ls|glob|find|search)\b/i, operation: 'list', label: 'inspecionando arquivos' },
]);

const INSPECTION_TOOL_PATTERNS = /** @type {const} */ ([
    {
        match: /\b(get|read|show)\s+(workspace|agent|system|session)\s+(info|state|context)\b/i,
        label: 'inspecionando contexto',
    },
    { match: /\b(get|show)\s+(telemetry|metrics|health|status|capabilities)\b/i, label: 'inspecionando diagnóstico' },
    { match: /\b(list|show)\s+(available\s+)?tools\b/i, label: 'inspecionando tools' },
    { match: /\b(skill|invoke\s+skill|task|todo)\b/i, label: 'inspecionando recurso do agente' },
]);

const GENERIC_TOOL_NAMES = new Set(['external_tool', 'external tool', 'tool', 'unknown', 'unknown_tool']);

/** @type {Readonly<Record<string, string>>} */
const HUMAN_TOOL_NAMES = Object.freeze({
    ask_user: 'Pergunta ao operador',
    request_user_input: 'Pergunta ao operador',
    report_intent: 'Intenção capturada',
    report_intent_local: 'Intenção capturada',
    read_file_content: 'Ler arquivo',
    read_file: 'Ler arquivo',
    view: 'Ler arquivo',
    glob: 'Listar arquivos',
    list_directory: 'Listar arquivos',
    search_in_files: 'Buscar texto',
    create_file: 'Criar arquivo',
    write_file_content: 'Escrever arquivo',
    write_file: 'Escrever arquivo',
    edit_file: 'Editar arquivo',
    patch_file: 'Editar arquivo',
    move_file: 'Mover arquivo',
    copy_file: 'Copiar arquivo',
    delete_file: 'Excluir arquivo',
    list_files: 'Listar arquivos',
    search_files: 'Buscar arquivos',
    list_tools: 'Listar tools',
    list_available_tools: 'Listar tools',
    toggle_tool: 'Alternar tool',
    diff_files: 'Comparar arquivos',
    get_session_state: 'Estado da sessão',
    hooks_get_pending_tasks: 'Pendências de hooks',
    read_briefing: 'Briefing da sessão',
    get_workspace_info: 'Contexto do workspace',
    get_agent_info: 'Contexto do agente',
    get_system_health: 'Saúde do sistema',
    get_telemetry: 'Telemetria',
    lint_check: 'Verificar lint',
    run_tests: 'Rodar testes',
    typecheck: 'Verificar tipos',
    run_npm_script: 'Rodar script npm',
    run_node_file: 'Rodar arquivo Node',
    git_status: 'Status do Git',
    git_diff: 'Git diff',
    git_changed_files: 'Arquivos alterados',
    git_log: 'Histórico do Git',
    git_create_branch: 'Criar branch',
    git_commit: 'Criar commit',
    git_push: 'Enviar branch',
    session_mode_set: 'Modo da sessão',
    session_plan_read: 'Ler plano',
    session_plan_update: 'Atualizar plano',
    get_tasks: 'Listar tarefas',
    add_task: 'Adicionar tarefa',
    workspace_symbol_search: 'Buscar símbolo',
    workspace_index_build: 'Indexar workspace',
    workspace_index_status: 'Estado do índice',
    workspace_index_search: 'Buscar no índice',
    workspace_index_find_symbol: 'Buscar símbolo no índice',
    workspace_scope_declare: 'Declarar escopo',
    workspace_scope_refresh: 'Atualizar escopo',
    workspace_scope_context: 'Contexto do escopo',
    workspace_scope_find_symbol: 'Buscar símbolo no escopo',
    workspace_scope_list: 'Listar escopos',
    workspace_scope_close: 'Fechar escopo',
    web_fetch: 'Buscar na web',
    web_search: 'Buscar na web',
    fetch_url: 'Abrir URL',
    model_gateway_overview: 'Model Gateway overview',
    model_gateway_control_plane_guide: 'Guia Model Gateway',
    model_gateway_workflow_plan: 'Plano Model Gateway',
    model_gateway_catalog_search: 'Buscar catálogo de modelos',
    model_gateway_route_plan: 'Planejar rota de modelo',
    model_gateway_operation_status: 'Status de operação Model Gateway',
    model_gateway_model_evaluate: 'Avaliar modelos',
    model_gateway_policy_propose: 'Propor política Model Gateway',
    model_gateway_probe_plan: 'Planejar probes de modelo',
    model_gateway_probe_execute: 'Executar probe de modelo',
    model_gateway_model_switch: 'Trocar modelo runtime',
    model_gateway_route_switch: 'Trocar rota runtime',
    model_gateway_catalog_refresh: 'Atualizar catálogo de modelos',
    model_gateway_runtime_reconcile: 'Reconciliar runtime de modelo',
    model_gateway_maintenance: 'Manutenção Model Gateway',
    model_gateway_profile_manage: 'Gerir perfil BYOK',
    exec_command: 'Executar comando',
    'shell.exec_command': 'Executar comando',
    bash: 'Executar comando',
    shell: 'Executar comando',
    read_bash: 'Ler terminal',
    write_bash: 'Escrever terminal',
    stop_bash: 'Parar comando',
    'workspace.read_file': 'Ler arquivo',
    'workspace.write_file': 'Escrever arquivo',
    'workspace.create_file': 'Criar arquivo',
    'workspace.edit_file': 'Editar arquivo',
    'workspace.patch_file': 'Editar arquivo',
    'workspace.move_file': 'Mover arquivo',
    'workspace.copy_file': 'Copiar arquivo',
    'workspace.delete_file': 'Excluir arquivo',
    'workspace.list_files': 'Listar arquivos',
    'workspace.search_files': 'Buscar arquivos',
    repo_status: 'Status do repo',
    repo_tree: 'Listar repo',
    repo_read_file: 'Ler arquivo',
    repo_read_file_chunks: 'Ler arquivo em blocos',
    repo_search_text: 'Buscar texto',
    repo_diff_files: 'Comparar arquivos',
    repo_file_stats: 'Inspecionar arquivo',
    repo_file_outline: 'Mapear arquivo',
    repo_symbol_search: 'Buscar símbolo',
    repo_find_symbol_usages: 'Buscar usos',
    repo_find_imports: 'Buscar imports',
    repo_write_file: 'Escrever arquivo',
    repo_create_file: 'Criar arquivo',
    repo_create_file_plan: 'Planejar criação',
    repo_apply_patch: 'Aplicar patch',
    repo_patch_plan: 'Planejar patch',
    repo_move_file: 'Mover arquivo',
    repo_move_file_plan: 'Planejar movimento',
    repo_quarantine_file: 'Quarentenar arquivo',
    repo_quarantine_file_plan: 'Planejar quarentena',
    repo_restore_quarantined_file: 'Restaurar arquivo',
    repo_remove_file: 'Excluir arquivo',
    repo_apply_file_batch: 'Aplicar lote de arquivos',
    repo_apply_file_batch_plan: 'Planejar lote de arquivos',
    browser_action: 'Ação no navegador',
});

const TOOL_ID_PATTERNS = [
    /^chatcmpl-tool-[a-z0-9-]+$/iu,
    /^toolu_[a-z0-9_-]+$/iu,
    /^call_[a-z0-9_-]+$/iu,
    /^ext:[a-z0-9_-]+/iu,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu,
];

const ABSOLUTE_POSIX_PATH_PATTERN = /(^|[\s(["'`:=])((?:\/[^\s"'`)]+){2,})/gu;
const ABSOLUTE_WINDOWS_PATH_PATTERN = /(^|[\s(["'`:=])([A-Za-z]:\\[^\s"'`)]+)/gu;

/**
 * @typedef {'read'
 *     | 'write'
 *     | 'edit'
 *     | 'copy'
 *     | 'move'
 *     | 'delete'
 *     | 'list'
 *     | 'run'
 *     | 'inspect'
 *     | 'ask'
 *     | 'intent'
 *     | 'unknown'} TerminalToolOperation
 *
 *
 * @typedef {{
 *     toolName: string;
 *     canonicalToolName: string | null;
 *     displayToolName: string;
 *     operation: TerminalToolOperation;
 *     label: string;
 *     path: string | null;
 *     target: string | null;
 *     fileTargets: string[];
 *     directoryTargets: string[];
 *     urlTargets: string[];
 *     searchTerms: string[];
 *     patchFiles: string[];
 *     lineRange: { start: number | null; end: number | null } | null;
 *     commands: string[];
 *     filters: string[];
 *     questionChoices: string[];
 *     allowFreeformQuestion: boolean | null;
 *     resultCount: number | null;
 *     resultSummary: string | null;
 *     primaryTargetKind: 'file' | 'directory' | 'url' | 'search' | 'patch' | 'command' | 'filter' | null;
 *     detail: string;
 *     startLine: string;
 *     progressLinePrefix: string;
 *     completeLine: (success: boolean, durationLabel: string) => string;
 * }} TerminalToolActivityPresentation
 */

/**
 * @param {unknown} value
 * @returns {Record<string, unknown> | null}
 */
function objectOrNull(value) {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? /** @type {Record<string, unknown>} */ (value)
        : null;
}

/**
 * @param {unknown} value
 * @returns {Record<string, unknown> | null}
 */
function objectOrParsedJson(value) {
    const object = objectOrNull(value);
    if (object) return object;
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (!text.startsWith('{')) return null;
    try {
        const parsed = JSON.parse(text);
        return objectOrNull(parsed);
    } catch {
        return null;
    }
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function stringOrNull(value) {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * @param {string | null | undefined} value
 * @returns {boolean}
 */
export function isGenericTerminalToolName(value) {
    if (!value) return true;
    return GENERIC_TOOL_NAMES.has(value.trim().toLowerCase());
}

/**
 * - Normaliza payload de argumentos de tool, incluindo eventos externos que chegam como `{ data: { arguments:
 *   string|object } }`.
 *
 * @param {unknown} raw
 * @returns {Record<string, unknown>}
 */
export function normalizeTerminalToolArgsPayload(raw) {
    const parsedRaw = objectOrParsedJson(raw);
    if (!parsedRaw) return {};
    const base = parsedRaw;
    const wrappedArgs = base['arguments'] ?? base['args'] ?? base['toolArgs'] ?? base['input'] ?? null;
    if (wrappedArgs === null || wrappedArgs === undefined) return base;
    if (typeof wrappedArgs === 'string') {
        try {
            const parsed = JSON.parse(wrappedArgs);
            if (parsed && typeof parsed === 'object') {
                return /** @type {Record<string, unknown>} */ (parsed);
            }
        } catch {
            // fallback para payload original
        }
    }
    if (wrappedArgs && typeof wrappedArgs === 'object') {
        return /** @type {Record<string, unknown>} */ (wrappedArgs);
    }
    return base;
}

/**
 * @param {Record<string, unknown> | null | undefined} evt
 * @returns {Record<string, unknown>}
 */
export function extractTerminalToolArgsPayload(evt) {
    const source = objectOrNull(evt);
    if (!source) return {};
    const nestedData = objectOrParsedJson(source['data']);
    const nestedPayload = objectOrParsedJson(source['payload']);
    const candidates = [
        source['args'],
        source['arguments'],
        source['toolArgs'],
        source['input'],
        nestedData?.['args'],
        nestedData?.['arguments'],
        nestedData?.['toolArgs'],
        nestedData?.['input'],
        nestedPayload?.['args'],
        nestedPayload?.['arguments'],
        nestedPayload?.['toolArgs'],
        nestedPayload?.['input'],
        source['data'],
        source['payload'],
    ];
    for (const candidate of candidates) {
        const normalized = normalizeTerminalToolArgsPayload(candidate);
        if (Object.keys(normalized).length > 0) return normalized;
    }
    return {};
}

/**
 * @param {unknown} value
 * @returns {unknown}
 */
function normalizeToolResultEnvelope(value) {
    const envelope = objectOrParsedJson(value);
    if (!envelope) return value ?? null;
    const llmText = envelope['textResultForLlm'];
    const parsedLlmText = objectOrParsedJson(llmText);
    if (parsedLlmText) return parsedLlmText;
    const nested =
        objectOrParsedJson(envelope['result']) ??
        objectOrParsedJson(envelope['output']) ??
        objectOrParsedJson(envelope['data']) ??
        null;
    return nested ?? envelope;
}

/**
 * @param {Record<string, unknown> | null | undefined} evt
 * @returns {unknown}
 */
export function extractTerminalToolResultPayload(evt) {
    const source = objectOrNull(evt);
    if (!source) return null;
    const nestedData = objectOrParsedJson(source['data']);
    const nestedPayload = objectOrParsedJson(source['payload']);
    const candidates = [
        source['toolResult'],
        source['result'],
        source['output'],
        nestedData?.['toolResult'],
        nestedData?.['result'],
        nestedData?.['output'],
        nestedPayload?.['toolResult'],
        nestedPayload?.['result'],
        nestedPayload?.['output'],
    ];
    for (const candidate of candidates) {
        if (candidate === null || candidate === undefined) continue;
        const normalized = normalizeToolResultEnvelope(candidate);
        if (normalized !== null && normalized !== undefined) return normalized;
    }
    return null;
}

/**
 * @param {Record<string, unknown>} record
 * @param {string[]} keys
 * @returns {string | null}
 */
function readFirstSpecificToolName(record, keys) {
    for (const key of keys) {
        const value = stringOrNull(record[key]);
        if (value && !isGenericTerminalToolName(value)) return value;
    }
    return null;
}

/**
 * Eventos de tool do SDK podem chegar como `external_tool`, `tool` ou `unknown` no topo, enquanto a identidade real
 * vive dentro de `data`, `payload`, `input`, `args` ou `arguments` serializado. A UX inteira depende deste ponto
 * central para não espalhar casos especiais nos renderers.
 *
 * @param {Record<string, unknown>} evt
 * @returns {string | null}
 */
function inferNestedToolName(evt) {
    const candidates = [
        evt,
        evt['data'],
        evt['payload'],
        evt['input'],
        evt['args'],
        evt['arguments'],
        objectOrParsedJson(evt['data']),
        objectOrParsedJson(evt['payload']),
        objectOrParsedJson(evt['input']),
        objectOrParsedJson(evt['args']),
        objectOrParsedJson(evt['arguments']),
    ];
    for (const candidate of candidates) {
        const object = objectOrParsedJson(candidate);
        if (!object) continue;
        const name = readFirstSpecificToolName(object, [
            'canonicalToolName',
            'canonicalName',
            'toolName',
            'tool_name',
            'mcpToolName',
            'requestedTool',
            'targetTool',
            'functionName',
            'commandName',
            'name',
            'tool',
            'operation',
        ]);
        if (name) return name;
    }
    return null;
}

/**
 * - @param {unknown} args
 *
 * @returns {string | null}
 */
function inferQuestion(args) {
    const data = objectOrNull(args);
    if (!data) return null;
    return stringOrNull(data['question']) ?? stringOrNull(data['message']) ?? stringOrNull(data['prompt']);
}

/**
 * @param {unknown} args
 * @returns {string[]}
 */
function inferQuestionChoices(args) {
    const data = objectOrNull(args);
    if (!data) return [];
    const value = data['choices'] ?? data['options'];
    if (!Array.isArray(value)) return [];
    return value.flatMap((choice) => {
        const text = stringOrNull(choice);
        return text ? [text] : [];
    });
}

/**
 * @param {unknown} args
 * @returns {boolean | null}
 */
function inferQuestionAllowFreeform(args) {
    const data = objectOrNull(args);
    if (!data) return null;
    return true;
}

/**
 * @param {Record<string, unknown>} record
 * @returns {string | null}
 */
function inferIntentText(record) {
    const candidates = [
        record,
        objectOrNull(record['args']),
        objectOrNull(record['arguments']),
        objectOrNull(record['input']),
        objectOrNull(record['data']),
        objectOrParsedJson(record['args']),
        objectOrParsedJson(record['arguments']),
        objectOrParsedJson(record['input']),
        objectOrParsedJson(record['data']),
    ];
    for (const candidate of candidates) {
        if (!candidate) continue;
        const intent =
            stringOrNull(candidate['intent']) ??
            stringOrNull(candidate['message']) ??
            stringOrNull(candidate['summary']) ??
            stringOrNull(candidate['description']);
        if (intent) return intent;
    }
    return null;
}

/**
 * @param {string | null | undefined} value
 * @returns {boolean}
 */
function isInternalCallIdentifier(value) {
    if (!value) return false;
    const text = value.trim();
    return TOOL_ID_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * @param {string[]} values
 * @returns {string[]}
 */
function uniqueNonEmptyStrings(values) {
    const seen = new Set();
    /** @type {string[]} */
    const result = [];
    for (const value of values) {
        const normalized = typeof value === 'string' ? value.trim() : '';
        if (!normalized || seen.has(normalized)) continue;
        seen.add(normalized);
        result.push(normalized);
    }
    return result;
}

/**
 * @param {string[]} values
 * @returns {string[]}
 */
function uniqueOperatorPaths(values) {
    const seen = new Set();
    /** @type {string[]} */
    const result = [];
    for (const value of values) {
        const displayPath = formatTerminalToolPathForOperator(value);
        if (!displayPath || seen.has(displayPath)) continue;
        seen.add(displayPath);
        result.push(displayPath);
    }
    return result;
}

/**
 * @param {string} toolName
 * @param {string | null} canonicalToolName
 * @returns {string}
 */
function resolveHumanToolName(toolName, canonicalToolName) {
    const canonical = canonicalToolName?.trim();
    const raw = toolName.trim();
    if (HUMAN_TOOL_NAMES[raw]) return HUMAN_TOOL_NAMES[raw];
    if (canonical && HUMAN_TOOL_NAMES[canonical]) return HUMAN_TOOL_NAMES[canonical];
    if (/^io\.read(?:\.|$)/iu.test(raw)) return 'Leitura local';
    if (/^io\.mkdir(?:\.|$)/iu.test(raw)) return 'Pasta local';
    if (/^io\.(?:write|append)(?:\.|$)/iu.test(raw)) return 'Escrita local';
    if (/^io\.copy(?:\.|$)/iu.test(raw)) return 'Cópia local';
    if (/^io\.move(?:\.|$)/iu.test(raw)) return 'Movimento local';
    if (/^io\.patch(?:\.|$)/iu.test(raw)) return 'Edição local';
    if (/^io\.(?:delete|remove)(?:\.|$)/iu.test(raw)) return 'Exclusão local';
    if (/^io\.search(?:\.|$)/iu.test(raw)) return 'Busca local';
    if (/^io\.(?:scan|stat|fetch)(?:\.|$)/iu.test(raw)) return 'Inspeção local';
    if (/^bridge\.git\.diff(?:\.|$)/iu.test(raw)) return 'Git diff';
    return HUMAN_TOOL_NAMES[raw] ?? raw;
}

/**
 * @param {ReturnType<typeof introspectToolTargets>} meta
 * @returns {string | null}
 */
function buildTargetSummary(meta) {
    /** @type {string[]} */
    const chunks = [];
    if (meta.fileTargets.length > 0) {
        const preview = meta.fileTargets.slice(0, 2).map(formatTerminalToolPathForOperator).join(', ');
        const extra = meta.fileTargets.length > 2 ? ` (+${meta.fileTargets.length - 2})` : '';
        chunks.push(`arquivo${meta.fileTargets.length > 1 ? 's' : ''}: ${preview}${extra}`);
    }
    if (meta.urlTargets.length > 0) {
        const preview = meta.urlTargets.slice(0, 2).join(', ');
        const extra = meta.urlTargets.length > 2 ? ` (+${meta.urlTargets.length - 2})` : '';
        chunks.push(`página${meta.urlTargets.length > 1 ? 's' : ''}: ${preview}${extra}`);
    }
    if (meta.searchTerms.length > 0) {
        const preview = meta.searchTerms[0] ?? '';
        chunks.push(`busca: ${compactTerminalToolText(preview, 52)}`);
    }
    if (meta.lineRange) {
        const start = meta.lineRange.start ?? '?';
        const end = meta.lineRange.end ?? '?';
        chunks.push(`linhas ${start}-${end}`);
    }
    if (meta.filters.length > 0) {
        chunks.push(
            meta.filters
                .slice(0, 2)
                .map((filter) => compactTerminalToolText(filter, 48))
                .join(' · '),
        );
    }
    if (chunks.length === 0 && meta.directoryTargets.length > 0) {
        chunks.push(`diretório: ${formatTerminalToolPathForOperator(meta.directoryTargets[0] ?? '')}`);
    }
    if (chunks.length === 0) return meta.primaryTarget;
    return chunks.join(' · ');
}

/**
 * @param {ReturnType<typeof introspectToolTargets>} meta
 * @returns {string | null}
 */
function buildCommandSummary(meta) {
    const command = meta.commands[0] ?? null;
    return command ? compactTerminalToolText(command, 120) : null;
}

/**
 * @param {ReturnType<typeof introspectToolTargets>} meta
 * @returns {string | null}
 */
function buildResultSummary(meta) {
    if (meta.resultSummary) return compactTerminalToolText(meta.resultSummary, 72);
    if (meta.resultCount !== null) {
        return `${meta.resultCount} resultado${meta.resultCount === 1 ? '' : 's'}`;
    }
    return null;
}

/**
 * @param {unknown} value
 * @returns {{ operation?: unknown; path?: string | null; summary?: string | null; status?: string | null } | null}
 */
function extractToolPresentationHint(value) {
    const result = objectOrNull(value);
    const presentation = objectOrNull(result?.['presentation']);
    const terminalSummary = objectOrNull(result?.['terminalSummary']);
    if (!presentation && !terminalSummary) return null;
    return {
        operation: presentation?.['operation'] ?? terminalSummary?.['operation'],
        path: stringOrNull(presentation?.['path']) ?? stringOrNull(terminalSummary?.['path']),
        summary: stringOrNull(presentation?.['summary']) ?? stringOrNull(terminalSummary?.['summary']),
        status: stringOrNull(presentation?.['status']),
    };
}

/**
 * @param {string} toolName
 * @param {string | null} canonicalToolName
 * @returns {boolean}
 */
function isBatchFileTool(toolName, canonicalToolName) {
    const normalized = `${toolName} ${canonicalToolName ?? ''}`.toLowerCase();
    return normalized.includes('repo_apply_file_batch');
}

/**
 * @param {ReturnType<typeof introspectToolTargets>} meta
 * @returns {string | null}
 */
function buildOperationCountSummary(meta) {
    if (typeof meta.operationCount !== 'number' || !Number.isFinite(meta.operationCount) || meta.operationCount <= 0) {
        return null;
    }
    return `${meta.operationCount} ${meta.operationCount === 1 ? 'operação' : 'operações'}`;
}

/**
 * @param {unknown} value
 * @returns {{ operation: TerminalToolOperation; label: string } | null}
 */
function normalizeExplicitOperation(value) {
    const operation =
        stringOrNull(value)
            ?.toLowerCase()
            .replace(/[_:-]+/g, ' ') ?? null;
    if (!operation) return null;
    if (/\b(read|view|fetch|open)\b/u.test(operation)) return { operation: 'read', label: 'lendo arquivo' };
    if (/\b(write|create|append|mkdir|save)\b/u.test(operation)) {
        return { operation: 'write', label: 'escrevendo arquivo' };
    }
    if (/\b(edit|patch|update|replace)\b/u.test(operation)) return { operation: 'edit', label: 'editando arquivo' };
    if (/\b(copy|cp)\b/u.test(operation)) return { operation: 'copy', label: 'copiando arquivo' };
    if (/\b(move|mv|rename)\b/u.test(operation)) return { operation: 'move', label: 'movendo arquivo' };
    if (/\b(delete|remove|rm|unlink)\b/u.test(operation)) return { operation: 'delete', label: 'removendo arquivo' };
    if (/\b(list|scan|search|stat|glob|find)\b/u.test(operation)) {
        return { operation: 'list', label: 'inspecionando arquivos' };
    }
    if (/\b(run|exec|shell|command|terminal)\b/u.test(operation))
        return { operation: 'run', label: 'executando comando' };
    if (/\b(inspect|status|health|diagnostic|telemetry|metrics)\b/u.test(operation)) {
        return { operation: 'inspect', label: 'inspecionando diagnóstico' };
    }
    if (/\b(ask|question|elicitation|input request|request user input|human input)\b/u.test(operation)) {
        return { operation: 'ask', label: 'aguardando decisão humana' };
    }
    if (/\b(intent|report intent)\b/u.test(operation)) return { operation: 'intent', label: 'registrando intenção' };
    return null;
}

/**
 * @param {string} toolName
 * @param {string | null} path
 * @param {unknown} explicitOperation
 * @returns {{ operation: TerminalToolOperation; label: string }}
 */
function inferOperation(toolName, path, explicitOperation) {
    const normalizedExplicitOperation = normalizeExplicitOperation(explicitOperation);
    if (normalizedExplicitOperation) return normalizedExplicitOperation;

    const canonical = resolveToolName(toolName) ?? toolName;
    const normalized = `${toolName} ${canonical}`.replace(/[_:-]+/g, ' ');
    const normalizedTechnicalName = `${toolName} ${canonical}`.toLowerCase();

    if (normalizedTechnicalName.includes('model_gateway_control_plane_guide'))
        return { operation: 'inspect', label: 'consultando o guia de operação' };
    if (normalizedTechnicalName.includes('model_gateway_workflow_plan'))
        return { operation: 'inspect', label: 'avaliando rotas e planejando verificações' };
    if (
        /model_gateway_(?:overview|catalog_search|route_plan|operation_status|model_evaluate|policy_propose|probe_plan)\b/u.test(
            normalizedTechnicalName,
        )
    )
        return { operation: 'inspect', label: 'consultando o Model Gateway' };
    if (
        /model_gateway_(?:probe_execute|model_switch|route_switch|catalog_refresh|runtime_reconcile|maintenance)\b/u.test(
            normalizedTechnicalName,
        )
    )
        return { operation: 'run', label: 'executando operação do Model Gateway' };

    if (normalizedTechnicalName.includes('repo_apply_file_batch_plan')) {
        return { operation: 'inspect', label: 'planejando lote de arquivos' };
    }
    if (normalizedTechnicalName.includes('repo_apply_file_batch')) {
        return { operation: 'write', label: 'aplicando lote de arquivos' };
    }
    if (
        normalizedTechnicalName.includes('repo_patch_plan') ||
        normalizedTechnicalName.includes('repo_create_file_plan') ||
        normalizedTechnicalName.includes('repo_move_file_plan') ||
        normalizedTechnicalName.includes('repo_quarantine_file_plan')
    ) {
        return { operation: 'inspect', label: 'planejando operação de arquivo' };
    }
    if (normalizedTechnicalName.includes('repo_restore_quarantined_file')) {
        return { operation: 'move', label: 'restaurando arquivo' };
    }
    if (normalizedTechnicalName.includes('repo_quarantine_file')) {
        return { operation: 'move', label: 'quarentenando arquivo' };
    }

    if (/\bexternal\s*tool\b/i.test(normalized)) {
        return { operation: 'run', label: 'executando integração externa' };
    }

    if (/\b(ask user|request user input|permission|elicitation)\b/i.test(normalized)) {
        return { operation: 'ask', label: 'aguardando decisão humana' };
    }

    if (/\b(report intent|intent)\b/i.test(normalized)) {
        return { operation: 'intent', label: 'registrando intenção' };
    }

    if (/\b(shell|terminal|exec|bash|command|npm|node|test)\b/i.test(normalized)) {
        return { operation: 'run', label: 'executando comando' };
    }

    if (/\b(report|telemetry|diagnostic|health|status)\b/i.test(normalized)) {
        return { operation: 'inspect', label: 'inspecionando diagnóstico' };
    }

    if (/\b(list tools|list available tools)\b/i.test(normalized)) {
        return { operation: 'list', label: 'listando tools' };
    }

    for (const pattern of INSPECTION_TOOL_PATTERNS) {
        if (pattern.match.test(normalized)) {
            return { operation: 'inspect', label: pattern.label };
        }
    }

    for (const pattern of FILE_OPERATION_PATTERNS) {
        if (pattern.match.test(normalized)) {
            return {
                operation: /** @type {TerminalToolOperation} */ (pattern.operation),
                label: pattern.label,
            };
        }
    }
    if (path) return { operation: 'inspect', label: 'operando arquivo' };
    return { operation: 'inspect', label: 'executando ferramenta não classificada' };
}

/**
 * @param {string} text
 * @param {number} max
 * @returns {string}
 */
export function compactTerminalToolText(text, max = 140) {
    const compact = text.replace(/\s+/g, ' ').trim();
    return compact.length > max ? `${compact.slice(0, Math.max(0, max - 1))}…` : compact;
}

/**
 * Normaliza paths para a superfície humana do terminal. O dado bruto continua em SSE/export/diag; aqui otimizamos a
 * leitura do operador: paths dentro do workspace viram relativos e paths absolutos externos são encurtados pelo fim.
 *
 * @param {string | null | undefined} value
 * @returns {string}
 */
export function formatTerminalToolPathForOperator(value) {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw) return '';
    if (/^https?:\/\//iu.test(raw) || raw.startsWith('file://')) return raw;

    const workspaceRoot = path.resolve(process.cwd());
    const normalized = raw.replace(/\\/gu, '/');
    const absolute = path.isAbsolute(raw) || /^[A-Za-z]:[\\/]/u.test(raw);
    if (!absolute) return normalized.replace(/^\.\//u, '');

    const resolved = path.resolve(raw);
    const relative = path.relative(workspaceRoot, resolved).replace(/\\/gu, '/');
    if (relative && !relative.startsWith('../') && relative !== '..') return relative;
    if (!relative) return '.';

    const segments = normalized.split('/').filter(Boolean);
    if (segments.length <= 4) return normalized;
    return `/…/${segments.slice(-4).join('/')}`;
}

/**
 * Compacta texto operacional e troca ocorrências de paths absolutos por paths humanos. Útil para detalhes já compostos
 * como `arquivo: /workspaces/projeto/package.json · linhas 1-3`.
 *
 * @param {string | null | undefined} value
 * @param {number} [max=140] Default is `140`
 * @returns {string}
 */
export function compactTerminalOperatorToolText(value, max = 140) {
    const raw = typeof value === 'string' ? value : value == null ? '' : String(value);
    const withPosixPaths = raw.replace(ABSOLUTE_POSIX_PATH_PATTERN, (_match, prefix, candidate) => {
        return `${prefix}${formatTerminalToolPathForOperator(candidate)}`;
    });
    const withWindowsPaths = withPosixPaths.replace(ABSOLUTE_WINDOWS_PATH_PATTERN, (_match, prefix, candidate) => {
        return `${prefix}${formatTerminalToolPathForOperator(candidate)}`;
    });
    return compactTerminalToolText(withWindowsPaths, max);
}

/**
 * Humaniza texto operacional de superfícies default do terminal sem destruir o envelope técnico preservado em `/events
 * --raw`, `/tools raw`, export estruturado e diagnósticos detalhados.
 *
 * @param {unknown} value
 * @param {{ preserveProtocolNames?: boolean }} [opts]
 * @returns {string}
 */
export function humanizeTerminalToolSurfaceText(value, opts = {}) {
    const preserveProtocolNames = opts.preserveProtocolNames === true;
    return String(value ?? '')
        .replace(/\brequest_user_input ainda executando\b[^·\n]*/giu, 'Pergunta ao operador aguardando resposta')
        .replace(/\bLLM-B\s+tool\/Executando tool\b/giu, 'LLM-B ferramenta · Ferramenta em uso')
        .replace(/\btool\/Executando tool\b/giu, 'ferramenta · Ferramenta em uso')
        .replace(/\btool\/([^·\n]+)/giu, 'ferramenta · $1')
        .replace(/\bturn\/([^·\n]+)/giu, 'turno · $1')
        .replace(/\bthinking\/([^·\n]+)/giu, 'pensando · $1')
        .replace(/\bstreaming\/([^·\n]+)/giu, 'respondendo · $1')
        .replace(/\bchatcmpl-tool-[a-z0-9-]+\b/giu, 'id interno')
        .replace(/\b(?:toolu|call)_[a-z0-9_-]+\b/giu, 'id interno')
        .replace(/\b[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+\b/giu, (token) => {
            const normalized = token.toLowerCase();
            if (
                preserveProtocolNames &&
                (normalized === 'ask_user' ||
                    normalized === 'request_user_input' ||
                    normalized.endsWith('.ask_user') ||
                    normalized.endsWith('.request_user_input'))
            ) {
                return token;
            }
            const label = getTerminalHumanToolName(token);
            return label === token ? token : label;
        })
        .replace(/^Executando tool\b/iu, 'Executando ferramenta')
        .replace(/^Tool em andamento\b/iu, 'Ferramenta em andamento')
        .replace(/^Tool concluída\b/iu, 'Ferramenta concluída')
        .replace(/^Tool falhou\b/iu, 'Ferramenta falhou')
        .replace(/^I\/O read concluído\b/iu, 'I/O leitura concluída')
        .replace(/^I\/O write concluído\b/iu, 'I/O escrita concluída')
        .replace(/^ask_user SDK solicitado\b/iu, 'Pergunta ao operador solicitada')
        .replace(/^request_user_input\b/iu, 'Pergunta ao operador')
        .replace(/^Pending messages alteradas$/iu, 'Contexto da conversa atualizado')
        .replace(/^LLM-B trabalhando$/iu, 'Aguardando resposta')
        .trim();
}

/**
 * @param {string | null | undefined} value
 * @param {number} [size=12] Default is `12`
 * @returns {string | null}
 */
export function compactTerminalDiagnosticId(value, size = 12) {
    if (!value) return null;
    const text = String(value).trim();
    if (!text) return null;
    return text.length <= size ? text : `${text.slice(0, Math.max(0, size))}…`;
}

/**
 * @param {string | null | undefined} value
 * @returns {boolean}
 */
export function isTerminalInternalCallIdentifier(value) {
    return isInternalCallIdentifier(value);
}

/**
 * @param {string} toolName
 * @returns {string}
 */
export function getTerminalHumanToolName(toolName) {
    return resolveHumanToolName(toolName, resolveToolName(toolName));
}

/**
 * @param {TerminalToolOperation} operation
 * @returns {'fileRead' | 'fileWrite' | 'fileEdit' | 'fileDelete' | 'question' | 'thinking' | 'tool'}
 */
export function mapTerminalToolOperationRole(operation) {
    if (operation === 'read') return 'fileRead';
    if (operation === 'write' || operation === 'copy') return 'fileWrite';
    if (operation === 'edit' || operation === 'move') return 'fileEdit';
    if (operation === 'delete') return 'fileDelete';
    if (operation === 'ask') return 'question';
    if (operation === 'intent') return 'thinking';
    return 'tool';
}

/**
 * @param {Record<string, unknown>} evt
 * @param {string} fallbackName
 * @returns {TerminalToolActivityPresentation}
 */
export function buildTerminalToolActivityPresentation(evt, fallbackName = 'tool') {
    const explicitToolName = stringOrNull(evt['toolName']) ?? stringOrNull(evt['name']);
    const nestedToolName = inferNestedToolName(evt);
    const toolName =
        explicitToolName && !isGenericTerminalToolName(explicitToolName)
            ? explicitToolName
            : (nestedToolName ?? fallbackName);
    const canonicalToolName = resolveToolName(toolName);
    const displayToolName = resolveHumanToolName(toolName, canonicalToolName);
    const toolArgs = extractTerminalToolArgsPayload(evt);
    const toolResult = extractTerminalToolResultPayload(evt);
    const presentationHint = extractToolPresentationHint(toolResult);
    const meta = introspectToolTargets({ toolName, args: toolArgs, result: toolResult });
    const fileTargets = uniqueOperatorPaths(meta.fileTargets);
    const directoryTargets = uniqueNonEmptyStrings(meta.directoryTargets);
    const urlTargets = uniqueNonEmptyStrings(meta.urlTargets);
    const searchTerms = uniqueNonEmptyStrings(meta.searchTerms);
    const patchFiles = uniqueOperatorPaths(meta.patchFiles);
    const commands = uniqueNonEmptyStrings(meta.commands);
    const filters = uniqueNonEmptyStrings(meta.filters);
    const normalizedMeta = {
        ...meta,
        fileTargets,
        directoryTargets,
        urlTargets,
        searchTerms,
        patchFiles,
        commands,
        filters,
        primaryTarget: fileTargets[0] ?? meta.primaryTarget,
    };
    const isStructuredInputTool = (canonicalToolName ?? toolName) === 'request_user_input';
    const isIntentTool = (canonicalToolName ?? toolName) === 'report_intent_local' || toolName === 'report_intent';
    const questionPreview = isStructuredInputTool ? inferQuestion(toolArgs) : null;
    const questionChoices = isStructuredInputTool ? inferQuestionChoices(toolArgs) : [];
    const allowFreeformQuestion = isStructuredInputTool ? inferQuestionAllowFreeform(toolArgs) : null;
    const intentPreview = isIntentTool ? inferIntentText({ ...evt, args: toolArgs }) : null;
    const path = isStructuredInputTool ? null : (presentationHint?.path ?? fileTargets[0] ?? null);
    const { operation, label } = inferOperation(toolName, path, evt['operation'] ?? presentationHint?.operation);
    const commandSummary = operation === 'run' ? buildCommandSummary(normalizedMeta) : null;
    const targetSummary = buildTargetSummary(normalizedMeta);
    const operationCountSummary = isBatchFileTool(toolName, canonicalToolName)
        ? buildOperationCountSummary(normalizedMeta)
        : null;
    const batchTargetSummary = [operationCountSummary, targetSummary].filter(Boolean).join(' · ') || null;
    const targetCandidate =
        questionPreview ??
        intentPreview ??
        commandSummary ??
        batchTargetSummary ??
        targetSummary ??
        stringOrNull(evt['mcpServerName']) ??
        null;
    const target = isInternalCallIdentifier(targetCandidate) ? null : targetCandidate;
    const targetSuffix = target ? ` · ${target}` : '';
    const effectiveLabel = isStructuredInputTool ? 'aguardando decisão humana' : label;
    const detail = `${effectiveLabel}${targetSuffix}`;
    const startLine = target ? `${effectiveLabel}: ${target}` : effectiveLabel;
    const progressLinePrefix = target ? `${displayToolName} · ${target}` : displayToolName;
    const resultSummary = presentationHint?.summary
        ? compactTerminalToolText(presentationHint.summary, 96)
        : buildResultSummary(meta);

    return {
        toolName,
        canonicalToolName,
        displayToolName,
        operation,
        label,
        path,
        target,
        fileTargets,
        directoryTargets,
        urlTargets,
        searchTerms,
        patchFiles,
        lineRange: meta.lineRange,
        commands,
        filters,
        questionChoices,
        allowFreeformQuestion,
        resultCount: meta.resultCount,
        resultSummary,
        primaryTargetKind: meta.primaryTargetKind,
        detail,
        startLine,
        progressLinePrefix,
        completeLine(success, durationLabel) {
            const outcome = success ? 'concluído' : 'falhou';
            const safeDuration =
                typeof durationLabel === 'string' && durationLabel.trim().length > 0 ? durationLabel.trim() : 'n/d';
            const resultSuffix = resultSummary ? ` · ${resultSummary}` : '';
            return `${effectiveLabel} ${outcome}${targetSuffix}${resultSuffix} (${safeDuration})`;
        },
    };
}
