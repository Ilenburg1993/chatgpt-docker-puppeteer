// @ts-check
import { getHeapStatistics } from 'node:v8';

/** V8 can grow the committed heap. Only its limit measures the available headroom.
 * @param {Pick<ReturnType<typeof getHeapStatistics>,'used_heap_size'|'heap_size_limit'>} [heap]
 */
export function readHeapPressure(heap = getHeapStatistics()) {
    return heap.heap_size_limit > 0 ? heap.used_heap_size / heap.heap_size_limit : 0;
}
