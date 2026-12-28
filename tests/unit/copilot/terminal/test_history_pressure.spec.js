// @ts-check
import { expect, it, vi } from 'vitest';
import { readHeapPressure } from '../../../../src/copilot/terminal/state/heap-pressure.js';
import {
    appendTerminalIntent,
    readTerminalIntentHistory,
    clearTerminalIntentHistory,
} from '../../../../src/copilot/terminal/state/intent-state.js';
import {
    appendTerminalTranscriptTurn,
    readTerminalTranscriptTurns,
    clearTerminalTranscriptTurns,
} from '../../../../src/copilot/terminal/state/transcript-state.js';
it('mantém interação e intenção mesmo com heap alocado quase cheio', () => {
    const usage = process.memoryUsage();
    const spy = vi.spyOn(process, 'memoryUsage').mockReturnValue({ ...usage, heapUsed: usage.heapTotal });
    try {
        expect(readHeapPressure({ used_heap_size: 97, heap_size_limit: 1000 })).toBe(0.097);
        appendTerminalIntent({ intent: 'testar conexão' });
        appendTerminalTranscriptTurn({ role: 'user', content: 'SIM' });
        expect(readTerminalIntentHistory(1)[0]?.intent).toBe('testar conexão');
        expect(readTerminalTranscriptTurns().at(-1)?.content).toBe('SIM');
    } finally {
        spy.mockRestore();
        clearTerminalIntentHistory();
        clearTerminalTranscriptTurns();
    }
});
