import { logText } from '@/lib/log-tag';
import { clearNeedsRescheduling } from '@/lib/bio-data';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterOps, brokenRule, loadWeek, type Asked, type Broken, type Now } from '@/lib/coach/core-rules';
import { PatchService } from '@/lib/services/patch-service';
import { getUserToday, getUserTimezone, nowInTimezone } from '@/lib/timezone';
import { heldUpNote, noRoomNote } from '@/lib/calendar/no-room';
import { isLocked } from '@/lib/calendar/locked';
import type { ChangeRecord } from './wording';

export type ApplyResult =
    | { ok: true; undoToken: string | null; changes: ChangeRecord[]; applied: number; errors: string[]; /** What the user should know besides: a block that no longer fitted */ note: string | null }
    /** `broken`: nothing was changed, because it would break one of the core rules */
    | { ok: false; reason: 'rejected' | 'failed' | 'partial'; errors: string[]; broken?: Broken };

/** `asked`: what the user said themselves. Everything besides it has to keep to the core rules. */
export interface CoachPatch { operations: any[]; asked?: Asked; reason?: string }

/**
 * The only way a coach change reaches the calendar, whether the user picked an
 * option or Donna acted without asking. Both go through the same safety checks.
 */
export async function applyCoachPatch(userId: string, patch: CoachPatch, supabase: SupabaseClient, now?: Now): Promise<ApplyResult> {
    const normalized = normalizePatchForService(patch);
    normalized.undoable = true;

    const missing = await resolveBlockIds(normalized, userId, supabase);
    if (missing.length > 0) {
        console.warn('[Coach Apply] Blocks not found:', missing.length);
        return { ok: false, reason: 'failed', errors: missing };
    }

    const broken = await ruleBrokenBy(normalized, patch.asked, userId, supabase, now);
    if (broken) {
        console.warn('[Coach Apply] Breaks a core rule:', broken.rule);
        return { ok: false, reason: 'rejected', errors: [`Breaks a core rule: ${broken.rule}`], broken };
    }

    const before = await blocksById(normalized.ops.map((o: any) => o.event_id).filter(Boolean), userId, supabase);
    const result = await PatchService.applyPatch(userId, normalized, supabase, 'coach');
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

/** The gate, before anything is written. */
async function ruleBrokenBy(patch: any, asked: Asked | undefined, userId: string, supabase: SupabaseClient, now?: Now): Promise<Broken | null> {
    const ops = ((patch.ops || []) as any[]).filter(o => /^(?:create|move|update|delete)(?:_event)?$/.test(o.op));
    if (ops.length === 0) return null;
    const known = await blocksById(ops.map(o => o.event_id).filter(Boolean), userId, supabase);
    const dates = [...known.values()].map(b => b.date)
        .concat(ops.flatMap(o => [o.date, o.new_date, (o.fields || o.payload || o.event)?.date]).filter(Boolean));
    if (dates.length === 0) return null;
    const week = await loadWeek(supabase, userId, dates, now ?? await clockOf(userId, supabase));
    return brokenRule(week, afterOps(week.calendar.blocks, ops), asked);
}

async function clockOf(userId: string, supabase: SupabaseClient): Promise<Now> {
    const { data } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
    return nowInTimezone(getUserTimezone(data?.timezone));
}

/** The names of the locked blocks among these. Taking one off is asked first. */
export async function lockedAmong(ids: string[], userId: string, supabase: SupabaseClient): Promise<string[]> {
    if (ids.length === 0) return [];
    const { data, error } = await supabase.from('schedule_blocks').select('id, title, context, status, is_locked').eq('user_id', userId).in('id', ids);
    if (error) throw new Error(`Could not read the calendar: ${error.message}`);
    return (data || []).filter(isLocked).map((b: any) => b.title || b.context || 'it');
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
