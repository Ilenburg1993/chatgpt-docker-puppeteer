// @ts-check
/** Per-call wire presentation. Never mutate cached results or copy private widget metadata into text. */
import { errorResult, withResultSizeHint } from '#copilot/mcp/public/protocol/tools';

/** @typedef {import('#copilot/mcp/public/protocol/tools').StructuredCallToolResult} Result */

const privateFields = Object.freeze(['_meta', 'stack', 'stdoutTail', 'stderrTail']);
const terminalFields = Object.freeze([
    'args',
    'command',
    'executable',
    'env',
    'stdin',
    'environmentProjection',
    'details',
]);

/** @param {string} name @param {Result} result */
function modelText(name, result) {
    const data = result.structuredContent;
    if (result.isError) {
        return JSON.stringify({
            success: false,
            code: data['code'],
            error: data['error'] ?? result.content[0]?.text,
            hint: data['hint'],
        });
    }
    const terminal = name.startsWith('terminal_');
    return JSON.stringify(data, (key, value) => {
        if (privateFields.includes(key) || (terminal && terminalFields.includes(key))) return undefined;
        return value;
    });
}

/** Only constrain inputs that already support bounded, resumable pages or explicit batch limits.
 * @param {string} name @param {Record<string, unknown>} args
 */
export function boundTextRead(name, args) {
    let field;
    if (['repo_tree', 'repo_inventory', 'repo_read_file_chunks'].includes(name)) field = 'maxOutputBytes';
    else if (name === 'repo_bulk_inspect' && Array.isArray(args['operations'])) field = 'resultBudgetBytes';
    else if (['repo_read_file', 'repo_search_text', 'repo_file_outline'].includes(name) && Array.isArray(args['batch']))
        field = 'batchResultBudgetBytes';
    else if (name === 'repo_file_outline') field = 'maxBytes';
    else return args;
    const ceiling = 256 * 1024;
    const requested = args[field];
    return requested === undefined || (typeof requested === 'number' && requested > ceiling)
        ? { ...args, [field]: ceiling }
        : args;
}

/** @param {string} name @param {Result} result @param {boolean} enabled @param {number} limit @returns {Result} */
export function presentToolResult(name, result, enabled, limit) {
    if (!enabled || name === 'search' || name === 'fetch') return result;
    try {
        const data = result.structuredContent;
        const page = data['page'];
        const paged = page && typeof page === 'object' && Number.isSafeInteger(page.resultBytes);
        /** @type {Result} */
        const wire = {
            ...result,
            structuredContent: paged ? { ...data, page: { ...page } } : data,
            content: [{ type: 'text', text: '' }],
        };
        const block = wire.content[0];
        if (!block) return result;
        block.text = modelText(name, wire);
        let bytes = Buffer.byteLength(JSON.stringify(wire));
        if (bytes > limit) {
            // Never split JSON or replay a side effect. Keep the structured response intact.
            block.text = JSON.stringify({
                partialText: true,
                tool: name,
                success: data['success'],
                ok: data['ok'],
                code: data['code'],
                exitCode: data['exitCode'],
                applied: data['applied'],
                dryRun: data['dryRun'],
                next:
                    name.startsWith('repo_read') || name === 'repo_search_text' || name === 'repo_tree'
                        ? 'Request a smaller range or fewer items from the same starting position.'
                        : 'Details omitted by result limit. Verify state before repeating any operation.',
            });
            bytes = Buffer.byteLength(JSON.stringify(wire));
        } else if (paged) {
            // Both copies of resultBytes have the same decimal width. Re-frame only this page.
            const previous = String(page.resultBytes).length;
            let adjusted = bytes;
            for (let i = 0; i < 3; i++) adjusted = bytes + 2 * (String(adjusted).length - previous);
            wire.structuredContent['page'].resultBytes = adjusted;
            block.text = modelText(name, wire);
            bytes = Buffer.byteLength(JSON.stringify(wire));
        }
        return withResultSizeHint(wire, { bytes, strategy: 'exact', source: 'gemini-json' });
    } catch {
        return errorResult('Result serialization failed. Verify effects before retrying.', {
            code: 'MCP_RESULT_SERIALIZATION_FAILED',
        });
    }
}
