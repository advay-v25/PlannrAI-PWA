import { logText } from '@/lib/log-tag';
import { clearNeedsRescheduling } from '@/lib/bio-data';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isImmutableTarget } from '@/lib/coach/block-resolver';
import { LOCKED_IN_THE_WAY, PatchService, type LockedInTheWay } from '@/lib/services/patch-service';
import { getUserToday } from '@/lib/timezone';
import { heldUpNote, noRoomNote } from '@/lib/calendar/no-room';
import { isLocked } from '@/lib/calendar/locked';
import type { ChangeRecord } from './wording';

export type ApplyResult =
    | { ok: true; undoToken: string | null; changes: ChangeRecord[]; applied: number; errors: string[]; /** What the user should know besides: a block that no longer fitted */ note: string | null }
    | { ok: false; reason: 'rejected' | 'failed' | 'partial'; errors: string[] }
    /** Nothing was changed: these are locked, and would have to make way */
    | { ok: false; reason: 'locked'; errors: string[]; locked: LockedInTheWay[] };

/**
 * The only way a coach change reaches the calendar, whether the user picked an
 * option or Donna acted without asking. Both go through the same safety checks.
 */
export async function applyCoachPatch(userId: string, patch: any, supabase: SupabaseClient): Promise<ApplyResult> {
    const normalized = normalizePatchForService(patch);
    normalized.undoable = true;

    const missing = await resolveBlockIds(normalized, userId, supabase);
    if (missing.length > 0) {
        console.warn('[Coach Apply] Blocks not found:', missing.length);
        return { ok: false, reason: 'failed', errors: missing };
    }

    const rejected = await validateCoachOps(normalized, userId, supabase);
    if (rejected.length > 0) {
        console.warn('[Coach Apply] Validation rejected ops:', logText(rejected));
        return { ok: false, reason: 'rejected', errors: rejected };
    }

    const before = await blocksById(normalized.ops.map((o: any) => o.event_id).filter(Boolean), userId, supabase);
    const result = await PatchService.applyPatch(userId, normalized, supabase, 'coach');
    if (result.code === LOCKED_IN_THE_WAY) return { ok: false, reason: 'locked', errors: result.errors, locked: result.locked! };
    if (!result.success) {
        console.error('[Coach Apply] Patch failed:', result.errors);
        return { ok: false, reason: result.changes === 0 ? 'failed' : 'partial', errors: result.errors || [] };
    }

    await clearNeedsRescheduling(supabase, userId);

    return {
        ok: true,
        undoToken: result.undo_token,
        // One record per block: shortening and then moving it is one change
        changes: normalized.ops
            .filter((_: any, i: number) => result.op_results?.[i]?.ok !== false)
            .filter((op: any, i: number, ops: any[]) => !op.event_id || !ops.slice(i + 1).some((o: any) => o.event_id === op.event_id))
            .map((op: any) => describeOp(op, before))
            .filter(Boolean),
        applied: result.changes,
        errors: result.errors || [],
        note: [
            noRoomNote((result.op_results || []).flatMap((r: any) => r.data?.blocks_skipped || [])),
            heldUpNote((result.op_results || []).flatMap((r: any) => r.data?.goal_shortfalls || [])),
        ].filter(Boolean).join(' ') || null,
    };
}

/** What of this the user should say yes to first: locked blocks it would push, and locked ones it would remove. */
export async function lockedBy(userId: string, patch: any, supabase: SupabaseClient): Promise<{ pushed: LockedInTheWay[]; removed: string[] }> {
    const normalized = normalizePatchForService(patch);
    if ((await resolveBlockIds(normalized, userId, supabase)).length > 0) return { pushed: [], removed: [] };
    const gone = normalized.ops.filter((o: any) => o.op === 'delete_event').map((o: any) => o.event_id);
    const { data, error } = gone.length > 0
        ? await supabase.from('schedule_blocks').select('id, title, context, status, is_locked').eq('user_id', userId).in('id', gone)
        : { data: [], error: null };
    if (error) throw new Error(`Could not read the calendar: ${error.message}`);
    const pushed = (await validateCoachOps(normalized, userId, supabase)).length > 0 ? []
        : await PatchService.lockedInTheWay(userId, normalized, supabase);
    return { pushed, removed: (data || []).filter(isLocked).map((b: any) => b.title || b.context || 'it') };
}

async function blocksById(ids: string[], userId: string, supabase: SupabaseClient): Promise<Map<string, any>> {
    if (ids.length === 0) return new Map();
    const { data } = await supabase
        .from('schedule_blocks')
        .select('id, title, date, start_time, end_time')
        .eq('user_id', userId)
        .in('id', ids);
    return new Map((data || []).map((b: any) => [b.id, { ...b }]));
}

/** What an op did, in terms the user would recognise. Runs after the patch, so created blocks have ids. */
function describeOp(op: any, before: Map<string, any>): ChangeRecord | null {
    const block = before.get(op.event_id);
    const from = block && { date: block.date, start: block.start_time, end: block.end_time };
    const title = block?.title || op.title || op.payload?.title || 'That';
    switch (op.op) {
        case 'move_event': case 'move':
            return { kind: 'moved', block_id: op.event_id, title, from, to: { date: op.date || block?.date, start: op.to_start, end: op.to_end } };
        case 'update_event': case 'update': {
            const f = op.fields || op.payload || {};
            const to = from && { date: f.date || from.date, start: f.start_time || from.start, end: f.end_time || from.end };
            const moved = to && (to.date !== from.date || to.start !== from.start || to.end !== from.end);
            return { kind: moved ? 'moved' : f.status === 'done' ? 'finished' : 'updated', block_id: op.event_id, title, from, to };
        }
        case 'delete_event': case 'delete':
            return { kind: 'removed', block_id: op.event_id, title, from };
        case 'create_event': case 'create': {
            const p = op.payload || op.event || {};
            return { kind: 'added', block_id: op.event_id, title, to: { date: p.date, start: p.start_time, end: p.end_time } };
        }
        case 'create_todo':
            return { kind: 'listed', title };
        case 'update_todo':
            return { kind: op.fields?.is_completed ? 'ticked' : 'updated', title };
        case 'delete_todo':
            return { kind: 'unlisted', title };
        default:
            return null;
    }
}

/**
 * Normalize Coach SchedulePatch format to PatchService Patch format.
 * Coach response-generator uses: { operations: [{ type: "create_block", data: {...} }] }
 * PatchService expects:          { ops: [{ op: "create_event", event: {...} }] }
 */
export function normalizePatchForService(patch: any): any {
    const VALID_BLOCK_TYPES = ['anchor', 'goal', 'meal', 'buffer', 'routine', 'sleep', 'wind_down', 'flex'];

    function sanitizeBlockType(payload: any) {
        if (payload?.block_type && !VALID_BLOCK_TYPES.includes(payload.block_type)) {
            payload.block_type = 'flex';
        }
        return payload;
    }

    // ALWAYS prefer operations[] — it is the primary typed output from the AI.
    // ops[] (CalendarPatchOp format) is only for UI rendering and must NOT be sent to PatchService.
    // When both exist, operations[] takes precedence so we get the full typed conversion below.
    const rawOps = (patch.operations && Array.isArray(patch.operations) && patch.operations.length > 0)
        ? patch.operations
        : null;

    if (rawOps) {
        const ops = rawOps.map((raw: any) => {
            // The response generator names these *_event and keeps their contents in `payload`
            const operation = { ...raw, data: raw.data || raw.payload || raw.event };
            const opType = String(raw.type || raw.op).replace(/_event$/, '_block');
            switch (opType) {
                case 'create_block':
                case 'create':
                    return {
                        op: 'create_event' as const,
                        payload: sanitizeBlockType({
                            date: operation.data?.date || operation.date,
                            start_time: operation.data?.start_time || operation.start_time,
                            end_time: operation.data?.end_time || operation.end_time,
                            title: operation.data?.title || operation.data?.context || operation.title || 'New Block',
                            block_type: VALID_BLOCK_TYPES.includes(operation.data?.block_type || operation.block_type)
                                ? (operation.data?.block_type || operation.block_type) : 'flex',
                            goal_id: operation.data?.goal_id || null,
                            pillar: operation.data?.pillar || null,
                            status: 'planned',
                            is_locked: operation.data?.is_locked || false,
                            checklist: operation.data?.checklist || [],
                        }),
                    };
                case 'move_block':
                case 'move':
                    return {
                        op: 'move_event' as const,
                        event_id: operation.block_id || operation.event_id,
                        title: operation.title || operation.data?.title || operation.data?.context,
                        to_start: operation.new_start || operation.to_start,
                        to_end: operation.new_end || operation.to_end,
                        date: operation.new_date || operation.date,
                        ...(operation.rescheduled_from ? { rescheduled_from: operation.rescheduled_from } : {}),
                    };
                case 'update_block':
                case 'update':
                    return {
                        op: 'update_event' as const,
                        event_id: operation.block_id || operation.event_id,
                        title: operation.title || operation.data?.title,
                        fields: operation.changes || operation.fields || {},
                    };
                case 'delete_block':
                case 'delete':
                    return {
                        op: 'delete_event' as const,
                        event_id: operation.block_id || operation.event_id,
                        title: operation.title || operation.data?.title || operation.data?.context,
                    };
                case 'replan_week':
                    return {
                        op: 'replan_week' as const,
                        payload: {
                            mode: operation.mode || operation.data?.mode || 'balanced',
                            allow_weekend: operation.allow_weekend ?? operation.data?.allow_weekend ?? true,
                        },
                    };
                case 'replan_day':
                    return {
                        op: 'replan_day' as const,
                        payload: {
                            mode: operation.mode || operation.data?.mode || 'balanced',
                        },
                    };
                case 'update_goal':
                    return {
                        op: 'update_goal' as const,
                        goal_id: operation.goal_id,
                        fields: operation.changes || operation.fields || {},
                    };
                case 'create_goal':
                    return {
                        op: 'create_goal' as const,
                        payload: operation.data || {},
                    };
                case 'delete_goal':
                    return {
                        op: 'delete_goal' as const,
                        goal_id: operation.goal_id,
                    };
                case 'create_todo':
                    return {
                        op: 'create_todo' as const,
                        payload: operation.data || {},
                    };
                case 'update_todo':
                    return {
                        op: 'update_todo' as const,
                        todo_id: operation.todo_id,
                        title: operation.title,
                        fields: operation.changes || operation.fields || {},
                    };
                case 'delete_todo':
                    return {
                        op: 'delete_todo' as const,
                        todo_id: operation.todo_id,
                        title: operation.title,
                    };
                case 'create_habit_stack':
                    return {
                        op: 'create_habit_stack' as const,
                        payload: operation.data || {},
                    };
                case 'update_habit_stack':
                    return {
                        op: 'update_habit_stack' as const,
                        stack_id: operation.stack_id,
                        fields: operation.changes || operation.fields || {},
                    };
                case 'delete_habit_stack':
                    return {
                        op: 'delete_habit_stack' as const,
                        stack_id: operation.stack_id,
                    };
                case 'update_settings':
                    return {
                        op: 'update_settings' as const,
                        payload: operation.data || {},
                    };
                case 'update_memory':
                    return {
                        op: 'update_memory' as const,
                        key: operation.key,
                        value: operation.value,
                        kind: operation.kind || 'preference',
                    };
                case 'create_anchor':
                    return {
                        op: 'create_anchor' as const,
                        title: operation.data?.title || operation.title,
                        start_time: operation.data?.start_time || operation.start_time,
                        end_time: operation.data?.end_time || operation.end_time,
                        days_of_week: operation.data?.days_of_week || operation.days_of_week,
                    };
                case 'delete_anchor':
                    return {
                        op: 'delete_anchor' as const,
                        anchor_id: operation.anchor_id,
                    };
                default:
                    console.warn('[Coach Apply] Unknown operation type:', opType);
                    return null;
            }
        }).filter(Boolean);

        return {
            ops,
            ...(patch.may_move?.length ? { may_move: patch.may_move } : {}),
            undoable: patch.undoable !== false,
            reason: patch.reason || 'Coach action',
            scope: ops.some((o: any) => o.op === 'replan_week') ? 'week' : (patch.scope || 'day'),
            // Has no inverse of its own either: without the snapshot it could not be undone
            snapshot_requested: ops.some((o: any) => o.op === 'replan_day'),
        };
    }

    // Fallback: ops[] already in PatchService format (no operations[] present)
    if (patch.ops && Array.isArray(patch.ops)) {
        patch.ops.forEach((op: any) => {
            if (op.type && !op.op) op.op = op.type;
            if (op.op === 'move_block' || op.op === 'move') op.op = 'move_event';
            if (op.op === 'delete_block' || op.op === 'delete') op.op = 'delete_event';
            if (op.op === 'update_block' || op.op === 'update') op.op = 'update_event';
            if (op.op === 'create_block' || op.op === 'create') op.op = 'create_event';
            if (op.op === 'compress_block' || op.op === 'compress') {
                op.op = 'update_event';
                op.changes = op.changes || {};
                if (op.new_start) op.changes.start_time = op.new_start;
                if (op.new_end) op.changes.end_time = op.new_end;
                op.payload = op.payload || op.changes;
            }

            if (op.payload) sanitizeBlockType(op.payload);
            if (op.event) sanitizeBlockType(op.event);
        });
        return patch;
    }

    return { ops: [], undoable: true, reason: 'Coach action', scope: 'day' };
}

/**
 * Every block an op names has to be one of the user's. The model sometimes makes
 * an id up: then the title may decide, but only when exactly one block has it, is
 * still ahead and is not done. Anything looser once deleted a finished block from
 * the month before. Returns what could not be found.
 */
async function resolveBlockIds(patch: any, userId: string, supabase: SupabaseClient): Promise<string[]> {
    const ops = ((patch.ops || []) as any[]).filter(o => /^(?:move|update|delete)(?:_event)?$/.test(o.op));
    if (ops.length === 0) return [];
    const known = await blocksById(ops.map(o => o.event_id).filter(Boolean), userId, supabase);
    const missing: string[] = [];
    for (const op of ops.filter(o => !known.has(o.event_id))) {
        const title = String(op.title || '').trim().toLowerCase();
        const { data, error } = title
            ? await supabase.from('schedule_blocks').select('id, title, status')
                .eq('user_id', userId).gte('date', await getUserToday(supabase, userId))
            : { data: [], error: null };
        if (error) throw new Error(`Could not read the calendar: ${error.message}`);
        const matches = (data || []).filter((b: any) =>
            (b.title || '').trim().toLowerCase() === title && !['done', 'skipped', 'cancelled'].includes(b.status));
        if (matches.length === 1) op.event_id = matches[0].id;
        else missing.push(`No block to ${op.op.replace('_event', '')}: ${op.title || op.event_id || 'unnamed'}`);
    }
    return missing;
}

/**
 * Server-side validation: reject coach operations that violate hard rules.
 * Returns an array of error strings. Empty = all valid.
 */
async function validateCoachOps(patch: any, userId: string, supabase: any): Promise<string[]> {
    if (!patch.ops || !Array.isArray(patch.ops)) return [];

    const errors: string[] = [];

    // Collect all move/create target slots
    const targetSlots: Array<{ op: string; date: string; start: string; end: string; title: string; blockId?: string }> = [];

    // For move/update ops without full date/time context, look up current state
    const checkBlockIds: string[] = [];
    for (const op of patch.ops) {
        if (op.event_id && ['move_event', 'move', 'update_event', 'update'].includes(op.op)) {
            checkBlockIds.push(op.event_id);
        }
    }

    // Fetch current state for blocks being moved or updated
    let blockDataMap: Record<string, any> = {};
    if (checkBlockIds.length > 0) {
        const { data: blocks } = await supabase
            .from('schedule_blocks')
            .select('id, date, start_time, end_time')
            .eq('user_id', userId)
            .in('id', checkBlockIds);
        if (blocks) {
            blockDataMap = blocks.reduce((acc: Record<string, any>, b: any) => ({ ...acc, [b.id]: b }), {});
        }
    }

    for (const op of patch.ops) {
        if (op.op === 'move_event' || op.op === 'move') {
            const date = op.date || op.new_date || (op.event_id && blockDataMap[op.event_id]?.date);
            const start = op.to_start || op.new_start || (op.event_id && blockDataMap[op.event_id]?.start_time);
            const end = op.to_end || op.new_end || (op.event_id && blockDataMap[op.event_id]?.end_time);
            if (date && start && end) {
                targetSlots.push({ op: 'move', date, start, end, title: op.title || '', blockId: op.event_id });
            }
        }
        if (op.op === 'update_event' || op.op === 'update') {
            const blockData = op.event_id ? blockDataMap[op.event_id] : null;
            // Only a mark or a name: it stays where it is, so nothing new can be in its way
            const isElsewhere = ['date', 'start_time', 'end_time'].some(key => op.fields?.[key] && !String(blockData?.[key]).startsWith(op.fields[key]));
            if (blockData && isElsewhere) {
                const date = op.fields?.date || blockData.date;
                const start = op.fields?.start_time || blockData.start_time;
                const end = op.fields?.end_time || blockData.end_time;
                if (date && start && end) {
                    targetSlots.push({ op: 'update', date, start, end, title: op.title || '', blockId: op.event_id });
                }
            }
        }
        if (op.op === 'create_event' || op.op === 'create') {
            const p = op.payload || {};
            if (p.date && p.start_time && p.end_time) {
                targetSlots.push({ op: 'create', date: p.date, start: p.start_time, end: p.end_time, title: p.title || '' });
            }
        }
    }

    if (targetSlots.length === 0) return [];

    // Get all unique dates we need to check
    const dates = [...new Set(targetSlots.map(s => s.date))];

    // Fetch all blocks on those dates
    const { data: existingBlocks } = await supabase
        .from('schedule_blocks')
        .select('id, title, context, block_type, goal_id, date, start_time, end_time')
        .eq('user_id', userId)
        .in('date', dates);

    if (!existingBlocks) return [];

    // Helper: check if two time ranges overlap
    const overlaps = (s1: string, e1: string, s2: string, e2: string): boolean => {
        const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
        const a1 = toMin(s1), a2 = toMin(e1), b1 = toMin(s2), b2 = toMin(e2);
        return a1 < b2 && b1 < a2;
    };

    // Collect IDs being deleted in this patch (they won't be there after)
    const deletedIds = new Set(
        patch.ops
            .filter((o: any) => o.op === 'delete_event' || o.op === 'delete')
            .map((o: any) => o.event_id)
            .filter(Boolean)
    );

    // Simulate post-patch state for moved/updated blocks
    for (const b of existingBlocks) {
        const moveOp = patch.ops.find((o: any) => (o.op === 'move_event' || o.op === 'move') && o.event_id === b.id);
        if (moveOp) {
            if (moveOp.date || moveOp.new_date) b.date = moveOp.date || moveOp.new_date;
            if (moveOp.to_start || moveOp.new_start) b.start_time = moveOp.to_start || moveOp.new_start;
            if (moveOp.to_end || moveOp.new_end) b.end_time = moveOp.to_end || moveOp.new_end;
        }
        const updateOp = patch.ops.find((o: any) => (o.op === 'update_event' || o.op === 'update') && o.event_id === b.id);
        if (updateOp && updateOp.fields) {
            if (updateOp.fields.date) b.date = updateOp.fields.date;
            if (updateOp.fields.start_time) b.start_time = updateOp.fields.start_time;
            if (updateOp.fields.end_time) b.end_time = updateOp.fields.end_time;
        }
    }


    // Check if the patch includes a replan_day operation, which handles auto-cascading
    const hasReplan = patch.ops.some((o: any) => o.op === 'replan_day' || o.op === 'replan_week');

    // Check each target slot against immutable blocks
    for (const slot of targetSlots) {
        const dayBlocks = existingBlocks.filter((b: any) => b.date === slot.date);
        for (const block of dayBlocks) {
            // Skip the block being moved (it won't be in its old slot anymore)
            if (slot.blockId && block.id === slot.blockId) continue;
            // Skip blocks being deleted in the same patch
            if (deletedIds.has(block.id)) continue;
            
            // Check for overlaps: Coach patches can cascade flexible blocks,
            // so we ONLY reject overlaps with IMMUTABLE blocks (sleep, meal, wind_down, anchor).
            if (isImmutableTarget(block)) {
                if (overlaps(slot.start, slot.end, block.start_time, block.end_time)) {
                    errors.push(
                        `Cannot ${slot.op} "${slot.title}" at ${slot.start}-${slot.end} — overlaps with immutable ${block.block_type} block "${block.title}" (${block.start_time}-${block.end_time})`
                    );
                }
            }
        }
    }

    // Check for same-goal swap: if there's a delete + move/create for the same goal, reject
    const deleteOps = patch.ops.filter((o: any) => o.op === 'delete_event' || o.op === 'delete');
    const moveCreateOps = patch.ops.filter((o: any) =>
        ['move_event', 'move', 'create_event', 'create'].includes(o.op)
    );

    if (deleteOps.length > 0 && moveCreateOps.length > 0) {
        for (const delOp of deleteOps) {
            if (!delOp.event_id) continue;
            const deletedBlock = existingBlocks.find((b: any) => b.id === delOp.event_id);
            if (!deletedBlock || !deletedBlock.goal_id) continue;

            for (const mcOp of moveCreateOps) {
                const mcId = mcOp.event_id || mcOp.block_id;
                if (mcId) {
                    const movedBlock = existingBlocks.find((b: any) => b.id === mcId);
                    if (movedBlock && movedBlock.goal_id === deletedBlock.goal_id) {
                        errors.push(
                            `Same-goal swap rejected: removing "${deletedBlock.title}" and adding/moving "${movedBlock.title}" — both belong to the same goal. This results in no net change.`
                        );
                    }
                }
            }
        }
    }

    return errors;
}
