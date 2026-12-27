// @ts-check
/** Per-call wire presentation. Never mutate cached results or copy private widget metadata into text. */
import { errorResult, withResultSizeHint } from '#copilot/mcp/public/protocol/tools';

/** @typedef {import('#copilot/mcp/public/protocol/tools').StructuredCallToolResult} Result */

/** @param {Record<string,unknown>} row */
function terminalOutput(row) {
    const { args, command, executable, env, stdin, environmentProjection, ...output } = row;
    return output;
}

/** @param {string} name @param {Result} result */
function modelText(name, result) {
    const { _meta, stack, stdoutTail, stderrTail, ...data } = result.structuredContent;
    if (result.isError) {
        const failures = Array.isArray(data['failures'])
            ? data['failures']
                  .filter((row) => row && typeof row === 'object')
                  .map(
                      ({
                          index,
                          path,
                          code,
                          error,
                          retryability,
                          mutationState,
                          affectedOperationIndices,
                          nextAction,
                      }) => ({
                          index,
                          path,
                          code,
                          error,
                          retryability,
                          mutationState,
                          affectedOperationIndices,
                          nextAction,
                      }),
                  )
            : [];
        const first = failures.find((row) => row.code !== 'ERR_PATCH_BATCH_GROUP_ABORTED');
        const message = [data['error'], result.content[0]?.text, first?.error, data['code']].find(
            (value) => typeof value === 'string' && value.trim(),
        );
        return JSON.stringify({
            success: false,
            code: data['code'] ?? first?.code ?? 'MCP_TOOL_ERROR',
            error: message ?? 'Tool failed. Check the operation state before retrying.',
            hint:
                data['hint'] ??
                (first?.code === 'EEXPECTEDHASH'
                    ? 'Read the target again with repo_read_file hashMode=full. Review changes, use sha256 (not returnedSha256) and preview before applying.'
                    : first?.nextAction),
            invalidOptions:
                data['code'] === 'ERR_PATCH_BATCH_OPTION_INACTIVE' ? data['details']?.invalidOptions : undefined,
            preflightBlockedApply: data['preflightBlockedApply'],
            partial: data['partial'],
            appliedCount: data['appliedCount'] ?? (data['preflightBlockedApply'] ? 0 : undefined),
            failedCount: data['failedCount'],
            skippedCount: data['skippedCount'],
            ...(failures.length ? { failures } : {}),
        });
    }
    if (!name.startsWith('terminal_')) return JSON.stringify(data);
    const output = terminalOutput(data);
    if (Array.isArray(output['results'])) output['results'] = output['results'].map(terminalOutput);
    if (Array.isArray(output['sessions'])) output['sessions'] = output['sessions'].map(terminalOutput);
    if (output['session'] && typeof output['session'] === 'object') {
        output['session'] = terminalOutput(data['session']);
    }
    return JSON.stringify(output);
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

/** @param {string} name @param {Result} result @param {boolean} enabled @param {number} limit
 * @param {boolean} [strictOutput] @param {Record<string, unknown>} [budget] @returns {Result} */
export function presentToolResult(name, result, enabled, limit, strictOutput = false, budget) {
    if (!enabled || name === 'search' || name === 'fetch') return result;
    try {
        const data = result.structuredContent;
        const page = data['page'];
        const paged = page && typeof page === 'object' && Number.isSafeInteger(page.resultBytes);
        /** @type {Result} */
        const wire = {
            ...result,
            structuredContent: {
                ...data,
                ...(paged ? { page: { ...page } } : {}),
                ...(!strictOutput && budget ? { presentationBudget: budget } : {}),
            },
        };
        // Read the original handler message before replacing content. The source may be shared by a cache.
        const block = { type: /** @type {const} */ ('text'), text: modelText(name, wire) };
        wire.content = [block];
        let bytes = Buffer.byteLength(JSON.stringify(wire));
        if (paged && !result.isError) {
            const previous = String(page.resultBytes).length;
            let adjusted = bytes;
            for (let i = 0; i < 3; i++) adjusted = bytes + 2 * (String(adjusted).length - previous);
            wire.structuredContent['page'].resultBytes = adjusted;
            block.text = modelText(name, wire);
            bytes = Buffer.byteLength(JSON.stringify(wire));
        }
        if (bytes > limit) {
            const receipt = {
                partialText: true,
                tool: name,
                success: data['success'],
                ok: data['ok'],
                code: data['code'],
                exitCode: data['exitCode'],
                applied: typeof data['applied'] === 'boolean' ? data['applied'] : undefined,
                appliedCount: data['appliedCount'],
                failedCount: data['failedCount'],
                invalidOptions:
                    data['code'] === 'ERR_PATCH_BATCH_OPTION_INACTIVE' ? data['details']?.invalidOptions : undefined,
                preflightBlockedApply: data['preflightBlockedApply'],
                dryRun: data['dryRun'],
                error: result.isError ? 'Tool failed. Error report exceeds result limit.' : undefined,
                next:
                    name === 'repo_read_file'
                        ? 'Use repo_read_file_chunks with a smaller range and follow nextCursor.'
                        : name.startsWith('repo_read') ||
                            name === 'repo_search_text' ||
                            name === 'repo_tree' ||
                            name === 'repo_inventory' ||
                            name === 'repo_file_outline'
                          ? 'Request a smaller range or fewer items from the same starting position.'
                          : 'Details omitted by result limit. Verify state before repeating any operation.',
            };
            block.text = JSON.stringify(receipt);
            if (!strictOutput)
                wire.structuredContent = Object.fromEntries(
                    Object.entries(receipt).filter(([, value]) => value !== undefined),
                );
            bytes = Buffer.byteLength(JSON.stringify(wire));
            if (bytes > limit)
                return errorResult('Result exceeds the delivery limit. Verify effects before retrying.', {
                    code: 'MCP_TOOL_RESULT_REJECTED',
                });
        }
        return withResultSizeHint(wire, { bytes, strategy: 'exact', source: 'gemini-json' });
    } catch {
        return errorResult('Result serialization failed. Verify effects before retrying.', {
            code: 'MCP_RESULT_SERIALIZATION_FAILED',
        });
    }
}
