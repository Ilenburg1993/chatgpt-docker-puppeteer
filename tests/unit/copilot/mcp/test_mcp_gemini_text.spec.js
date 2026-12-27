// @ts-check
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'vitest';
import { errorResult, getResultSizeHint, okResult, withResultSizeHint } from '#copilot/mcp/public/protocol/tools';
import { boundTextRead, presentToolResult } from '#copilot/testing/mcp/registry';
import { boundLatencyDetails } from '#copilot/testing/mcp/diagnostics/latency/attribution';

describe('MCP text presentation', () => {
    it('keeps cached summaries, private metadata and legacy contracts isolated', () => {
        const value = randomUUID() + ' ç😊\n"\\';
        const original = withResultSizeHint(
            okResult({ content: value, page: { resultBytes: 0, nextCursor: 'next' } }, 'compact', {
                private: 'hidden',
            }),
            { bytes: 3, source: 'fixture', strategy: 'exact' },
        );
        for (const name of [
            'repo_read_file',
            'repo_read_file_chunks',
            'repo_inventory',
            'repo_tree',
            'repo_search_text',
            'repo_file_outline',
            'repo_bulk_inspect',
            'repo_status',
            'repo_diff_files',
            'repo_find_symbol_usages',
        ]) {
            const result = presentToolResult(name, original, true, 65536);
            const text = result.content[0]?.text ?? '';
            assert.deepEqual(JSON.parse(text), result.structuredContent);
            assert.equal(JSON.parse(text).content, value);
            assert.doesNotMatch(text, /hidden/u);
            assert.equal(result._meta, original._meta);
            const bytes = Buffer.byteLength(JSON.stringify(result));
            assert.equal(getResultSizeHint(result)?.bytes, bytes);
            assert.equal(JSON.parse(text).page.resultBytes, bytes);
            assert.equal(presentToolResult(name, original, false, 65536), original);
        }
        assert.equal(original.content[0]?.text, 'compact');
        assert.equal(original.structuredContent['page'].resultBytes, 0);
        for (const name of ['search', 'fetch']) assert.equal(presentToolResult(name, original, true, 65536), original);
    });
    it('preserves original errors and targets without copying raw failure internals', () => {
        const original = {
            ...okResult(
                {
                    failures: [{ path: 'target.js', index: 3, code: 'EEXPECTEDHASH', details: { stack: 'secret' } }],
                    preflightBlockedApply: true,
                },
                'Global preflight blocked',
            ),
            isError: true,
        };
        const text = presentToolResult('repo_apply_patch_batch', original, true, 65536).content[0]?.text ?? '';
        const report = JSON.parse(text);
        assert.equal(report.error, 'Global preflight blocked');
        assert.equal(report.code, 'EEXPECTEDHASH');
        assert.equal(report.failures[0].path, 'target.js');
        assert.equal(report.appliedCount, 0);
        assert.doesNotMatch(text, /secret/u);
        assert.match(report.hint, /hashMode=full/u);
    });
    it('checks page size after decimal width changes and compacts both channels', () => {
        const raw = okResult({ page: { resultBytes: 0 }, entries: ['a'.repeat(4000)] }, 'short');
        const limit = Buffer.byteLength(
            JSON.stringify({ ...raw, content: [{ type: 'text', text: JSON.stringify(raw.structuredContent) }] }),
        );
        for (const bytes of [limit, 1024]) {
            const result = presentToolResult('repo_tree', raw, true, bytes);
            assert.ok(Buffer.byteLength(JSON.stringify(result)) <= bytes);
            assert.equal(result.structuredContent['partialText'], true);
            assert.deepEqual(JSON.parse(result.content[0]?.text ?? ''), result.structuredContent);
        }
    });
    it('preserves nested domain keys while keeping terminal inputs private', () => {
        const result = presentToolResult(
            'terminal_session_read',
            okResult({
                session: { id: 'abc', command: 'secret', args: ['secret'] },
                events: [{ details: { command: 'example', stack: 'frames' } }],
            }),
            true,
            8192,
        );
        const text = result.content[0]?.text ?? '';
        assert.doesNotMatch(text, /secret/u);
        assert.deepEqual(JSON.parse(text).events[0].details, { command: 'example', stack: 'frames' });
    });
    it('bounds resumable reads and keeps the exact wire boundary inclusive', () => {
        const input = { cursor: 'next', maxOutputBytes: 1024 * 1024 };
        assert.deepEqual(boundTextRead('repo_tree', input), { ...input, maxOutputBytes: 256 * 1024 });
        assert.equal(boundTextRead('repo_apply_patch', input), input);
        const raw = okResult({ content: 'x'.repeat(2048) }, 'summary');
        const render = (limit) => presentToolResult('repo_read_file', raw, true, limit);
        const size = Buffer.byteLength(JSON.stringify(render(10000)));
        for (const limit of [size - 1, size, size + 1]) {
            const result = render(limit);
            assert.equal(Boolean(JSON.parse(result.content[0]?.text ?? '').partialText), limit < size);
            assert.ok(Buffer.byteLength(JSON.stringify(result)) <= limit);
        }
    });
    it('keeps command inputs, metadata and error internals out of text', () => {
        const result = presentToolResult(
            'terminal_exec',
            okResult({
                results: [{ args: ['secret'], command: 'secret', stdout: 'ok', stderr: 'warning', exitCode: 1 }],
                _meta: 'secret',
            }),
            true,
            65536,
        );
        const text = result.content[0]?.text ?? '';
        assert.doesNotMatch(text, /secret/u);
        assert.equal(JSON.parse(text).results[0].stderr, 'warning');
        const failed = presentToolResult(
            'terminal_exec',
            errorResult('failed', { code: 'FAIL', stderr: 'secret', stack: 'secret' }),
            true,
            65536,
        );
        assert.equal(failed.isError, true);
        assert.doesNotMatch(failed.content[0]?.text ?? '', /secret/u);
        assert.equal(presentToolResult('repo_status', okResult({ bad: 1n }, 'summary'), true, 65536).isError, true);
    });
    it('keeps compact diagnostic sections when histories exceed the envelope', () => {
        const details = boundLatencyDetails({ history: 'x'.repeat(4220537), samples: [1, 2] });
        assert.deepEqual(details.details, { samples: [1, 2] });
        assert.deepEqual(details.omittedDetailBytes, { history: 4220539 });
    });
});
