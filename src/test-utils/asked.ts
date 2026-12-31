import type { Asked } from '@/lib/coach/core-rules';

/** The user asked for exactly these operations: every block, time, length and day in them. */
export function askedFor(...operations: any[]): Asked {
    return {
        blocks: operations.map(op => op.block_id || op.event_id).filter(Boolean), time: true, length: true,
        dates: operations.map(op => op.new_date || op.date || (op.data || op.payload || op.changes || op.fields)?.date).filter(Boolean),
    };
}
