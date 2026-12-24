import type { SupabaseClient } from '@supabase/supabase-js';
import { isImmutableTarget } from '@/lib/coach/block-resolver';
import { PatchService } from '@/lib/services/patch-service';
import type { ChangeRecord } from './wording';

export type ApplyResult =
    | { ok: true; undoToken: string | null; changes: ChangeRecord[]; applied: number; errors: string[] }
    | { ok: false; reason: 'rejected' | 'failed'; errors: string[] };

/**
 * The only way a coach change reaches the calendar, whether the user picked an
 * option or Donna acted without asking. Both go through the same safety checks.
 */
export async function applyCoachPatch(userId: string, patch: any, supabase: SupabaseClient): Promise<ApplyResult> {
    const normalized = normalizePatchForService(patch);
    normalized.undoable = true;

    // If the AI gave a wrong UUID, find the block by title and date instead
    await resolveBlockIds(normalized, userId, supabase);

    const rejected = await validateCoachOps(normalized, userId, supabase);
    if (rejected.length > 0) {
        console.warn('[Coach Apply] Validation rejected ops:', rejected);
        return { ok: false, reason: 'rejected', errors: rejected };
    }

    const before = await blocksById(normalized.ops.map((o: any) => o.event_id).filter(Boolean), userId, supabase);
    const result = await PatchService.applyPatch(userId, normalized, supabase, 'coach');
    if (!result.success && result.changes === 0) {
        console.error('[Coach Apply] Patch failed:', result.errors);
        return { ok: false, reason: 'failed', errors: result.errors || [] };
    }

    // The schedule was just worked on, so stop suggesting it needs to be
    const { data: profile } = await supabase.from('profiles').select('bio_data').eq('id', userId).maybeSingle();
    const bioData = (profile?.bio_data as any) || {};
    if (bioData.needs_rescheduling) {
        await supabase.from('profiles').update({ bio_data: { ...bioData, needs_rescheduling: false } }).eq('id', userId);
    }

    return {
        ok: true,
        undoToken: result.undo_token,
        // One record per block: shortening and then moving it is one change
        changes: normalized.ops
            .filter((op: any, i: number) => !op.event_id || !normalized.ops.slice(i + 1).some((o: any) => o.event_id === op.event_id))
            .map((op: any) => describeOp(op, before))
            .filter(Boolean),
        applied: result.changes,
        errors: result.errors || [],
    };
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
 * For move_event / update_event / delete_event ops, verify the event_id exists.
 * If it doesn't (AI hallucinated an ID), try to find the block by title on the
 * op's date (or within ±3 days). Mutates ops in-place.
 */
async function resolveBlockIds(patch: any, userId: string, supabase: any) {
    if (!patch.ops || !Array.isArray(patch.ops)) return;

    // First pass: Resolve move_event (missed block)
    const moveOps = patch.ops.filter((o: any) => o.op === 'move_event' || o.op === 'move' || o.op === 'update_event' || o.op === 'update');
    for (const moveOp of moveOps) {
        let existing = null;
        if (moveOp.event_id) {
            const { data } = await supabase.from('schedule_blocks').select('id').eq('id', moveOp.event_id).eq('user_id', userId).maybeSingle();
            existing = data;
        }
        
        if (!existing) {
            console.warn(`[Coach Apply] Move Block ID ${moveOp.event_id || 'missing'} not found. Attempting resolution...`);
            let resolved = false;
            if (moveOp.title && moveOp.title !== 'Block') {
                const { data: candidates } = await supabase.from('schedule_blocks')
                    .select('id, title, date, start_time, status').eq('user_id', userId)
                    .or(`title.ilike.%${moveOp.title}%,context.ilike.%${moveOp.title}%`);
                if (candidates && candidates.length > 0) {
                    const sorted = candidates.sort((a: any, b: any) => (a.status === 'missed' ? -1 : 1));
                    moveOp.event_id = sorted[0].id;
                    resolved = true;
                }
            }
            if (!resolved) {
                // Find the missed block as fallback
                const { data: missedBlocks } = await supabase.from('schedule_blocks')
                    .select('id, title, date, start_time').eq('user_id', userId).eq('status', 'missed')
                    .order('start_time', { ascending: false }).limit(1);
                if (missedBlocks && missedBlocks.length > 0) {
                    moveOp.event_id = missedBlocks[0].id;
                    moveOp.title = missedBlocks[0].title;
                    console.log(`[Coach Apply] Fallback resolved move_event to missed block: ${missedBlocks[0].title}`);
                }
            }
        }
    }

    // Second pass: Resolve delete_event (lower priority block)
    const deleteOps = patch.ops.filter((o: any) => o.op === 'delete_event' || o.op === 'delete');
    for (const deleteOp of deleteOps) {
        let existing = null;
        if (deleteOp.event_id) {
            const { data } = await supabase.from('schedule_blocks').select('id').eq('id', deleteOp.event_id).eq('user_id', userId).maybeSingle();
            existing = data;
        }
        
        if (!existing) {
            console.warn(`[Coach Apply] Delete Block ID ${deleteOp.event_id || 'missing'} not found. Attempting resolution...`);
            let resolved = false;
            if (deleteOp.title && deleteOp.title !== 'Block') {
                const { data: candidates } = await supabase.from('schedule_blocks')
                    .select('id, title, date, start_time').eq('user_id', userId)
                    .or(`title.ilike.%${deleteOp.title}%,context.ilike.%${deleteOp.title}%`);
                if (candidates && candidates.length > 0) {
                    deleteOp.event_id = candidates[0].id;
                    resolved = true;
                }
            }
            if (!resolved) {
                const firstMove = patch.ops.find((o: any) => o.op === 'move_event' || o.op === 'move' || o.op === 'update_event' || o.op === 'update');
                if (firstMove && firstMove.date && firstMove.to_start && firstMove.to_end) {
                    // Find block at the target move location
                    const { data: targetBlocks } = await supabase.from('schedule_blocks')
                        .select('id, title, date, start_time, end_time').eq('user_id', userId)
                        .eq('date', firstMove.date).neq('status', 'missed');
                    const overlapped = targetBlocks?.find((b: any) => (b.start_time < firstMove.to_end && b.end_time > firstMove.to_start));
                    if (overlapped) {
                        deleteOp.event_id = overlapped.id;
                        deleteOp.title = overlapped.title;
                        console.log(`[Coach Apply] Fallback resolved delete_event to overlapping block: ${overlapped.title}`);
                    }
                }
            }
        }
    }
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
            if (blockData) {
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
