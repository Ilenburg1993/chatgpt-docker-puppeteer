// @ts-check
/** Process-owned cloudflared log diagnostics. */

import {
    isCloudflaredActionableOriginErrorLine,
    isCloudflaredBenignClientOrStreamCancellationLine,
} from '../error-taxonomy.js';
import { createCloudflareManagedProcessController } from './cli-process.js';

/**
 * @param {import('../config.js').CloudflareTunnelConfig} config
 * @returns {Promise<Record<string, unknown>>}
 */
export async function readCloudflaredOriginDiagnostics(config) {
    const processes = createCloudflareManagedProcessController(config);
    const tailBytes = 64_000;
    let text, metadata;
    try {
        [text, metadata] = await Promise.all([
            processes.readCloudflaredLogTail(tailBytes + 1),
            processes.cloudflared.readMetadata(),
        ]);
    } catch {
        return {
            logFile: processes.logs.cloudflared,
            originUsesLocalhost: false,
            originUsesLoopbackIp: false,
            recentOriginErrors: [],
            recentBenignOriginCancellations: [],
            recentTunnelTransportErrors: [],
            recentMetricsBindErrors: [],
            recommendation: 'cloudflared log not found yet; run make copilot-mcp-restart and smoke after startup.',
        };
    }
    const lines = text.split(/\r?\n/u);
    // Read one byte of lookbehind. A sliced timestamp must not turn an old failure into a live one.
    if (Buffer.byteLength(text) > tailBytes) lines.shift();
    const start = Date.parse(metadata?.startedAt ?? '');
    const processStartedAt = Number.isFinite(start) ? new Date(start).toISOString() : null;
    let previousGenerationErrorsCount = 0;
    const logLines = lines.filter((line) => {
        const timestamp = line.split(' ', 1)[0] ?? '';
        const ms = Date.parse(timestamp);
        if (
            !processStartedAt ||
            !Number.isFinite(ms) ||
            ms >= (timestamp.includes('.') ? start : Math.floor(start / 1000) * 1000)
        )
            return true;
        if (
            isCloudflaredOriginErrorLine(line) ||
            isCloudflaredTunnelTransportErrorLine(line) ||
            isCloudflaredMetricsBindErrorLine(line)
        )
            previousGenerationErrorsCount++;
        return false;
    });
    const endpointPattern = /https?:\/\/(?:localhost|\[::1\]|127\.0\.0\.1):3333\b/iu;
    const activeEndpoint = logLines.findLast((line) => endpointPattern.test(line));
    const endpoint = activeEndpoint ?? lines.findLast((line) => endpointPattern.test(line)) ?? '';
    const recentOriginErrorCandidates = logLines.filter(isCloudflaredOriginErrorLine);
    const recentOriginErrors = recentOriginErrorCandidates.filter(isCloudflaredActionableOriginErrorLine).slice(-8);
    const recentBenignOriginCancellations = recentOriginErrorCandidates
        .filter(isCloudflaredBenignClientOrStreamCancellationLine)
        .slice(-8);
    const recentTunnelTransportErrors = logLines.filter(isCloudflaredTunnelTransportErrorLine).slice(-8);
    const recentMetricsBindErrors = logLines.filter(isCloudflaredMetricsBindErrorLine).slice(-4);
    const originUsesLocalhost = /https?:\/\/(?:localhost|\[::1\]):3333\b/iu.test(endpoint);
    const originUsesLoopbackIp = /https?:\/\/127\.0\.0\.1:3333\b/iu.test(endpoint);
    return {
        logFile: processes.logs.cloudflared,
        processStartedAt,
        previousGenerationErrorsCount,
        originFromPreviousGeneration: !activeEndpoint && Boolean(endpoint),
        originUsesLocalhost,
        originUsesLoopbackIp,
        recentOriginErrors,
        recentBenignOriginCancellations,
        recentTunnelTransportErrors,
        recentMetricsBindErrors,
        recommendation: originUsesLocalhost
            ? 'Use 127.0.0.1:3333 instead of localhost:3333 if the origin only binds IPv4. Preserve its configured scheme.'
            : null,
    };
}

/** @param {string} line */
export function isCloudflaredOriginErrorLine(line) {
    return (
        /\bERR\b|\bWRN\b|error=/iu.test(line) &&
        /origin service|originService=|first record does not look like a TLS handshake|connection refused|502|1033/iu.test(
            line,
        )
    );
}

/** @param {string} line */
export function isCloudflaredTunnelTransportErrorLine(line) {
    return (
        /\bERR\b|\bWRN\b|error=/iu.test(line) &&
        /failed to accept QUIC stream|failed to run the datagram handler|no recent network activity|accept stream listener|Serve tunnel error|Connection terminated|Failed to dial a quic connection/iu.test(
            line,
        )
    );
}

/** @param {string} line */
export function isCloudflaredMetricsBindErrorLine(line) {
    return /Error opening metrics server listener|failed to bind to address|bind: address already in use/iu.test(line);
}
