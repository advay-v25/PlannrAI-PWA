/**
 * The ONE place a planned week is written to the database.
 *
 * There used to be two: `apply-schedule/route.ts` (the Plan Week button) and a
 * hand-rolled delete/insert inside `plan_next_week` (the weekly review). They
 * diverged, as two implementations of the same job always do — the weekly
 * review's copy dropped every sleep/meal/wind-down block on the floor, never
 * ran the commitment-overlap filter, never enforced per-goal daily limits, and
 * never normalised block types or pillars. The calendar it produced was missing
 * half a day.
 *
 * Everything that decides WHAT a week contains stays with the caller. This
 * module only decides how it reaches Postgres.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_TIMEZONE, nowInTimezone } from '@/lib/timezone';
import { markAfterMove } from '@/lib/calendar/moved-block';
import { resolveDaySettings } from '@/lib/calendar/context-builder';
import { resolvedAnchorRanges } from '@/lib/calendar/travel';
import { RELEASED_STATUSES } from '@/lib/calendar/released';
import { isStillWanted } from '@/lib/calendar/rescheduled';
import { countsAsTime, hasStarted, isDone, keepsItsPlace, nextQuarter } from '@/lib/calendar/from-now';
import { isForGoal, isLocked } from '@/lib/calendar/locked';
import { NO_ROOM_CODES, type SkipCode } from '@/lib/calendar/no-room';
import { findOtherPlaces, isBody, type OnTheDay, type PlannedGoal } from './another-place';
import { bodyFitsAt, bodyLimitOf, type BodyOnDay } from '@/lib/calendar/body-limit';
import { placeRescheduled } from './place-rescheduled';
import { logText, tagOf } from '@/lib/log-tag';

export type WriteAction = 'plan_week' | 'weekly_review' | 'optimize_day' | 'replan' | 'manual';

/**
 * Actions whose clear step is allowed to delete anything not locked.
 *
 * ONLY direct user edits. Every planner-driven action must take the preserving
 * branch — `manual` is the natural-looking choice for a coach replan and it
 * would quietly let one delete anchors and finished work.
 */
const UNRESTRICTED_ACTIONS: ReadonlySet<WriteAction> = new Set<WriteAction>(['manual']);

export interface BlockDraft {
    date: string;
    start_time: string;
    end_time: string;
    title: string;
    block_type: string;
    goal_id?: string | null;
    pillar?: string | null;
    checklist?: any;
    status?: string;
    is_locked?: boolean;
    is_fixed?: boolean;
    commitment_id?: string | null;
    source?: string | null;
    meta?: any;
}

/** A block that did not make it in, and why. These used to be console.log only. */
export interface SkippedBlock {
    title: string;
    date: string;
    start_time: string;
    /** For the log. */
    reason: string;
    /** For everything that has to know what kind of reason it is. */
    code: SkipCode;
    /** Lost only because a day has one sport block, as Settings says. */
    body_limit?: boolean;
}

export interface WeekWriteResult {
    added: number;
    updated: number;
    removed: number;
    /** Reported, not merely logged — the caller can now tell the user. */
    skipped: SkippedBlock[];
    /** Rows the database itself rejected, per row rather than per batch. */
    failed: Array<{ title: string; date: string; error: string }>;
    version_id: string | null;
}

export interface WriteWeekOptions {
    userId: string;
    supabase: SupabaseClient;
    action: WriteAction;
    /** Inclusive date window to clear before inserting. */
    clearRange?: { start: string; end: string } | null;
    /** Nothing on or before this date may be deleted. */
    notBefore?: string | null;
    add?: BlockDraft[];
    update?: Array<{ id: string; changes: Record<string, any> }>;
    remove?: string[];
    /**
     * Rescheduled blocks the caller would otherwise clear by id, and the days they may
     * go to. The ones in `clearRange` are found here.
     */
    setAside?: { blocks: any[]; range: { start: string; end: string } } | null;
    /**
     * On for every planner-driven write. Off only for a caller that has
     * already resolved its blocks against the target week's commitments.
     */
    filterCommitmentOverlaps?: boolean;
    enforceGoalDailyLimits?: boolean;
    /** Snapshot for undo. Off when the caller records its own version. */
    snapshot?: boolean;
    /**
     * §4: the day the plan is being generated (D), as YYYY-MM-DD in the user's
     * timezone. Completion marks survive only on blocks that already existed on
     * days BEFORE this; everything from this day onward is written unmarked,
     * whatever it was before. Defaults to today in the app timezone.
     */
    markCutoffDate?: string;
}

/** Statuses that represent a real completion judgement, not planner scratch state. */
const COMPLETION_MARKS = new Set(['done', 'in_progress', 'missed', 'incomplete', 'skipped']);

const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) =>
    timeToMin(aStart) < timeToMin(bEnd) && timeToMin(aEnd) > timeToMin(bStart);

/** Rows are inserted in chunks so one bad row cannot cost the whole week. */
const INSERT_CHUNK = 100;

export const ALLOWED_BLOCK_TYPES = [
    'anchor',
    'goal',
    'meal',
    'buffer',
    'routine',
    'sleep',
    'wind_down',
    'flex',
] as const;

const BLOCK_TYPE_ALIASES: Record<string, string> = {
    focus: 'goal', body: 'goal', mind: 'goal', craft: 'goal',
    task: 'flex', break: 'buffer', free: 'buffer', transition: 'buffer',
    exercise: 'goal', work: 'goal', deep_work: 'goal',
    admin: 'flex', personal: 'flex',
};

/** Maps generator block_type values onto the DB's check constraint. */
export function normalizeBlockType(type: string): string {
    if ((ALLOWED_BLOCK_TYPES as readonly string[]).includes(type)) return type;
    return BLOCK_TYPE_ALIASES[type] || 'flex';
}

/** Lowercases and validates a pillar; an invalid one becomes null, not a 500. */
export function normalizePillar(pillar: string | null | undefined): string | null {
    if (!pillar) return null;
    const lower = String(pillar).toLowerCase();
    return ['mind', 'body', 'craft', 'soul'].includes(lower) ? lower : null;
}

export const timeToMin = (t: string): number => {
    const [h, m] = String(t || '0:0').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
};

export function addDaysIso(date: string, days: number): string {
    const d = new Date(`${date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().split('T')[0];
}

/** What the plan left behind, next to what was there before, so that undoing it can tell what was changed since. */
async function remember({ userId, supabase }: WriteWeekOptions, result: WeekWriteResult) {
    if (!result.version_id) return result;
    const { data: version } = await supabase.from('schedule_versions').select('patch_json').eq('id', result.version_id).eq('user_id', userId).maybeSingle();
    const range = version?.patch_json?.range;
    if (!range) return result;
    const { data, error } = await supabase.from('schedule_blocks').select('*').eq('user_id', userId).gte('date', range.start).lte('date', range.end);
    const failed = error ?? (await supabase.from('schedule_versions').update({ snapshot_after: data }).eq('id', result.version_id).eq('user_id', userId)).error;
    if (failed) console.warn('[WeekWriter] Could not remember the new calendar for Undo:', failed.message);
    return result;
}

export async function writeWeek(opts: WriteWeekOptions): Promise<WeekWriteResult> {
    const range = opts.setAside?.range ?? opts.clearRange;
    if (!range && UNRESTRICTED_ACTIONS.has(opts.action)) return remember(opts, await writePlan(opts, [], null));

    const { data: owner } = await opts.supabase.from('profiles').select('timezone').eq('id', opts.userId).maybeSingle();
    const now = nowInTimezone(owner?.timezone || DEFAULT_TIMEZONE);
    if (!range) return remember(opts, await writePlan(opts, [], now));
    const aside = [...(opts.setAside?.blocks ?? [])];
    const result = await writePlan(opts, aside, now);
    if (aside.length > 0) await placeRescheduled(opts.supabase, opts.userId, aside, range, now, result);
    return remember(opts, result);
}

/**
 * Writes the plan as if the rescheduled blocks were not there. The ones it comes
 * across go in `aside`, still on the calendar, to be given a place afterwards.
 */
async function writePlan(
    opts: WriteWeekOptions, aside: any[], clock: { date: string; time: string } | null
): Promise<WeekWriteResult> {
    const {
        userId,
        supabase,
        action,
        clearRange = null,
        notBefore = null,
        add = [],
        update = [],
        remove = [],
        filterCommitmentOverlaps = true,
        enforceGoalDailyLimits = true,
        snapshot = true,
        markCutoffDate = nowInTimezone(DEFAULT_TIMEZONE).date,
    } = opts;

    /** Set while a week or day that has begun is planned: the plan starts now, and what was before stays. */
    const fromNow = clock && !UNRESTRICTED_ACTIONS.has(action) && (!clearRange || clearRange.start <= clock.date || action === 'replan') ? clock : null;

    // §4: blocks on days before the generation day that carry a real completion
    // mark. These are preserved as-is and never re-created, so their marks
    // survive a regeneration while nothing new inherits one.
    const preservedMarked: Array<{ id: string; date: string; start_time: string; end_time: string; goal_id: string | null; status: string; title: string }> = [];
    if (clearRange) {
        const { data: marked } = await supabase
            .from('schedule_blocks')
            .select('id, date, start_time, end_time, goal_id, status, title')
            .eq('user_id', userId)
            .gte('date', clearRange.start)
            .lt('date', markCutoffDate)
            .in('status', [...COMPLETION_MARKS]);
        for (const m of marked || []) preservedMarked.push(m as any);
        if (preservedMarked.length > 0) {
            console.log(
                `[WeekWriter] §4: preserving ${preservedMarked.length} marked block(s) before ${markCutoffDate} ` +
                    `(${[...new Set(preservedMarked.map((m) => m.status))].join(', ')})`
            );
        }
    }

    const result: WeekWriteResult = {
        added: 0, updated: 0, removed: 0, skipped: [], failed: [], version_id: null,
    };

    // ── 1. Undo snapshot ─────────────────────────────────────────────
    if (snapshot) {
        try {
            // Every day this write can touch, and no others: undo restores all of them
            const days = [
                ...(clearRange ? [clearRange.start, clearRange.end] : []),
                ...add.map(b => b.date),
                ...update.map(u => u.changes?.date),
            ].filter(Boolean) as string[];
            const existing = [...update.map(u => u.id), ...remove];
            if (existing.length > 0) {
                const { data, error } = await supabase.from('schedule_blocks').select('date').eq('user_id', userId).in('id', existing);
                if (error) throw error;
                days.push(...(data || []).map((b: any) => b.date));
            }
            days.sort();
            const range = { start: days[0], end: days[days.length - 1] };

            if (range.start) {
                const { data: rows, error: readError } = await supabase
                    .from('schedule_blocks')
                    .select('*')
                    .eq('user_id', userId)
                    .gte('date', range.start)
                    .lte('date', range.end);
                // An empty snapshot saved after a failed read would make undo delete everything
                if (readError) throw readError;

                const { data: version, error } = await supabase
                    .from('schedule_versions')
                    .insert({
                        user_id: userId,
                        week_start: range.start,
                        source: action === 'manual' ? 'manual' : 'ai_optimize',
                        reason: action,
                        snapshot: rows || [],
                        snapshot_before: rows || [],
                        patch_json: { range },
                        created_at: new Date().toISOString(),
                    })
                    .select('id')
                    .single();
                if (error) throw error;
                result.version_id = version.id;
            }
        } catch (e) {
            console.warn('[WeekWriter] Snapshot failed, continuing:', e);
        }
    }

    // ── 2. Clear the window ──────────────────────────────────────────
    //
    // Selected then filtered in JS rather than expressed as a PostgREST `.or`
    // chain. The chain in apply-schedule reads as "keep anchors and completed
    // work" but `.or(...)` ORs across the whole clause, so its lock check was
    // easy to get subtly wrong — and `plan_next_week`'s hand-rolled version
    // filtered on `is_locked` without selecting it, so the check never fired.
    // Rows in the target window, and the ids the clear step removed — together
    // these give §1's overlap check the set of blocks still standing on each
    // day, which new rows must not collide with.
    let inRangeRows: any[] = [];
    const clearedIds = new Set<string>();

    if (clearRange) {
        const { data: inRange, error: selErr } = await supabase
            .from('schedule_blocks')
            // start/end/title are here for §1's overlap check, which needs the
            // blocks that SURVIVE this clear step, not just the ones removed.
            // All columns, so they can be put back if nothing can be written.
            .select('*')
            .eq('user_id', userId)
            .gte('date', clearRange.start)
            .lte('date', clearRange.end);

        if (selErr) throw new Error(`WeekWriter could not read the target window: ${selErr.message}`);

        inRangeRows = inRange || [];
        const clearing = (inRange || [])
            .filter((b: any) => {
                if (fromNow && keepsItsPlace(b, fromNow)) return false;
                // The plan covers today as well when today is not cleared, so what is
                // still to come today has to make way for it too
                if (clock && isStillWanted(b) && !b.is_locked && b.date === clock.date
                    && b.start_time.slice(0, 5) > clock.time) return true;
                if (notBefore && b.date <= notBefore) return false;
                if (b.is_locked) return false;
                // §4: a completion mark on a day BEFORE the generation day is a
                // record of what actually happened. Never delete it, whatever
                // the action — otherwise a regeneration silently erases the
                // user's history for the earlier part of the week.
                if (b.date < markCutoffDate && COMPLETION_MARKS.has(b.status)) return false;
                if (UNRESTRICTED_ACTIONS.has(action)) return true;
                // No planner-driven action may discard anchors.
                if (b.block_type === 'anchor') return false;
                // §4: finished work is spared ONLY in the past. This check used
                // to be unconditional, so a block marked done on a FUTURE date
                // survived every subsequent regeneration, permanently — which is
                // how Saturday and Sunday came to show ✓ DONE days before they
                // happened. A completion mark on a future day is meaningless;
                // the block is cleared and regenerated unmarked like any other.
                // (The past-day case is already handled above, before this.)
                if (b.date < markCutoffDate && (b.status === 'done' || b.status === 'in_progress')) return false;
                return true;
            });
        aside.push(...clearing.filter(isStillWanted));
        const ids = clearing.filter((b: any) => !isStillWanted(b)).map((b: any) => b.id);
        for (const id of ids) clearedIds.add(id);

        if (ids.length > 0) {
            const { error: delErr, count } = await supabase
                .from('schedule_blocks')
                .delete({ count: 'exact' })
                .eq('user_id', userId)
                .in('id', ids);
            if (delErr) throw new Error(`WeekWriter failed to clear the window: ${delErr.message}`);
            result.removed += count ?? ids.length;
        }
        console.log(
            `[WeekWriter] Cleared ${result.removed} of ${inRange?.length || 0} blocks in ` +
                `${clearRange.start}..${clearRange.end} (action=${action})`
        );
    }

    // ── 3. Explicit removals ─────────────────────────────────────────
    if (remove.length > 0) {
        const { error, count } = await supabase
            .from('schedule_blocks')
            .delete({ count: 'exact' })
            .eq('user_id', userId)
            .in('id', remove);
        if (error) throw new Error(`WeekWriter could not remove blocks: ${error.message}`);
        result.removed += count || 0;
    }

    // ── 4. Updates ───────────────────────────────────────────────────
    const moving = update.filter(u => u.changes.date || u.changes.start_time || u.changes.end_time).map(u => u.id);
    const [{ data: moved }, { data: owner }] = moving.length > 0
        ? await Promise.all([
            supabase.from('schedule_blocks').select('*').eq('user_id', userId).in('id', moving),
            supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
        ])
        : [{ data: [] }, { data: null }];
    const now = nowInTimezone(owner?.timezone || DEFAULT_TIMEZONE);
    for (const upd of update) {
        const was = moved?.find((b: any) => b.id === upd.id);
        const mark = was && upd.changes.status === undefined ? markAfterMove(was, { ...was, ...upd.changes }, now) : {};
        const { error } = await supabase
            .from('schedule_blocks')
            .update({ ...mark, ...upd.changes })
            .eq('id', upd.id)
            .eq('user_id', userId);
        if (!error) result.updated++;
        else result.failed.push({ title: upd.id, date: '', error: error.message });
    }

    if (add.length === 0) return result;

    /** The first day that is not over. */
    const today = clock?.date ?? markCutoffDate;
    /** Goals and meals that had no room where the plan put them. They get another place in 6d, if there is one. */
    const homeless = new Map<BlockDraft, SkippedBlock>();
    const skip = (b: BlockDraft, code: SkipCode, reason: string): false => {
        const isLoss = NO_ROOM_CODES.includes(code);
        const entry: SkippedBlock = {
            title: b.title, date: b.date, start_time: b.start_time, reason,
            code: !isLoss ? code : b.date < today ? 'over' : ['sleep', 'wind_down', 'routine'].includes(b.block_type) ? 'night' : code,
        };
        result.skipped.push(entry);
        if (entry.code === code && isLoss && (b.block_type === 'meal' || (b.goal_id && b.block_type === 'goal'))) homeless.set(b, entry);
        return false;
    };

    // ── 4b. The plan starts now ──────────────────────────────────────
    //
    // It was made a while ago: some of it can lie before now by the time it is applied.
    let candidates = !fromNow ? add : add.flatMap(b => {
        if (!b.date || !b.start_time || !b.end_time || !hasStarted({ ...b, status: null }, fromNow)) return [b];
        const from = nextQuarter(fromNow.time);
        const isNight = b.block_type === 'sleep' || b.block_type === 'wind_down';
        if (isNight && b.date === fromNow.date && timeToMin(b.end_time) - from >= 15) {
            return [{ ...b, start_time: `${String(Math.floor(from / 60)).padStart(2, '0')}:${String(from % 60).padStart(2, '0')}` }];
        }
        skip(b, 'no_room', 'its time is over');
        return [];
    });

    // ── 5. Commitment-overlap filter ─────────────────────────────────
    const targetDates = [...new Set(add.map((b) => b.date).filter(Boolean))];

    // What stays on these days. Also on days that are not cleared, or a block for one day would land on what is there
    const others = targetDates.filter(date => !clearRange || date < clearRange.start || date > clearRange.end);
    const { data: standing, error: standingErr } = others.length > 0
        ? await supabase.from('schedule_blocks').select('*').eq('user_id', userId).in('date', others)
        : { data: [], error: null };
    if (standingErr) console.error(`[WeekWriter] Could not read what is on these days: ${standingErr.message}`);
    /** Locked, but missed or cancelled: it is still there, and its time is free again. */
    const hasLetGo = (b: any) => (b.is_locked || fromNow) && b.date >= today && RELEASED_STATUSES.includes(b.status);
    /** Time its goal has. In a week that has begun, what nobody did is not. */
    const isTime = (b: any) => !fromNow || countsAsTime(b, fromNow);
    const survivors = [...inRangeRows, ...(standing || []).filter((b: any) => !RELEASED_STATUSES.includes(b.status))]
        .filter((b: any) => !clearedIds.has(b.id) && !remove.includes(b.id) && !aside.some(a => a.id === b.id) && !hasLetGo(b)
            && b.start_time && b.end_time);
    const lockedAt = (b: BlockDraft) => survivors.some((s: any) => isLocked(s) && s.date === b.date);
    let goals: PlannedGoal[] = [];

    if (filterCommitmentOverlaps && targetDates.length > 0) {
        const [{ data: cmts }, { data: profile }, { data: prefs }] = await Promise.all([
            supabase
                .from('commitments')
                .select('id, title, start_time, end_time, days_of_week, travel_time_before, travel_time_after')
                .eq('user_id', userId)
                .eq('is_active', true),
            supabase.from('profiles').select('sleep_start, sleep_end').eq('id', userId).maybeSingle(),
            supabase.from('profile_preferences').select('sleep_start, wake_time').eq('user_id', userId).maybeSingle(),
        ]);

        // Commitments with their travel, resolved per weekday against the same
        // wake and sleep edges the planner uses. Any other edges would drop
        // blocks the planner placed correctly.
        const { sleep_start, sleep_end } = resolveDaySettings(profile || {}, prefs || {});
        const occupiedByDow = Array.from({ length: 7 }, (_, dow) => {
            const day = (cmts || []).filter((c) => !c.days_of_week || c.days_of_week.includes(dow));
            const ranges = resolvedAnchorRanges(day, { wakeTime: sleep_end, sleepStart: sleep_start });
            return day.map((commitment, i) => ({ commitment, range: ranges[i] }));
        });

        candidates = candidates.filter((b) => {
            // An anchor IS the commitment; it must never be filtered as an
            // overlap with itself.
            if (b.block_type === 'anchor') return true;
            if (!b.start_time || !b.end_time || !b.date) return true;
            const bStart = timeToMin(b.start_time);
            const bEnd = timeToMin(b.end_time);
            const dow = new Date(`${b.date}T12:00:00`).getDay();
            for (const { commitment: c, range } of occupiedByDow[dow]) {
                if (bStart < range.end && bEnd > range.start) {
                    return skip(b, 'commitment',
                        `overlaps commitment "${c.title}" (${c.start_time}-${c.end_time}${range.before || range.after ? ', plus travel' : ''})`);
                }
            }
            return true;
        });
    }

    // ── 6. Per-goal daily minute limits ──────────────────────────────
    if (enforceGoalDailyLimits && targetDates.length > 0) {
        const [{ data: userGoals }, { data: settings }] = await Promise.all([
            supabase
                .from('goals')
                .select('id, title, minutes_per_day, days_per_week, pillar, importance, priority')
                .eq('user_id', userId)
                .eq('status', 'active'),
            supabase.from('profiles').select('bio_data').eq('id', userId).maybeSingle(),
        ]);
        const bodyLimit = bodyLimitOf(settings?.bio_data);

        goals = userGoals || [];
        const limits = new Map<string, number>();
        for (const g of goals) limits.set(g.id, g.minutes_per_day || 60);

        // A block that was locked after the plan was made is time for its goal too. Without
        // this the goal would be in the week twice: there, and where the plan has it.
        for (const goal of clearRange ? goals : []) {
            const mine = survivors.filter((b: any) => isForGoal(b, goal) && isTime(b));
            // The same when it was ticked after that
            const locked = mine.filter((b: any) => isLocked(b) || (fromNow && isDone(b) && b.date >= today));
            if (locked.length === 0) continue;
            const total = (blocks: any[]) => blocks.reduce((sum, b) => sum + Math.max(0, timeToMin(b.end_time) - timeToMin(b.start_time)), 0);
            const planned = candidates.filter(b => b.goal_id === goal.id && b.date >= today);
            const target = (goal.minutes_per_day || 60) * (goal.days_per_week || 5);
            let tooMuch = Math.min(total(locked), total(mine) + total(planned) - target);
            const onALockedDay = (b: BlockDraft) => locked.some((l: any) => l.date === b.date);
            const inOrder = planned.sort((a, b) => Number(onALockedDay(b)) - Number(onALockedDay(a)) || b.date.localeCompare(a.date));
            for (const b of inOrder) {
                if (total([b]) > tooMuch) continue;
                tooMuch -= total([b]);
                skip(b, 'there', 'a locked block has this time for the goal already');
                candidates = candidates.filter(c => c !== b);
            }
        }

        const alreadyByDateGoal = new Map<string, number>();
        const { data: existing } = await supabase
            .from('schedule_blocks')
            .select('id, date, goal_id, start_time, end_time, status, is_locked')
            .eq('user_id', userId)
            .in('date', targetDates)
            .not('goal_id', 'is', null);
        for (const eb of existing || []) {
            if (aside.some(b => b.id === eb.id) || hasLetGo(eb) || !isTime(eb)) continue;
            const key = `${eb.date}|${eb.goal_id}`;
            alreadyByDateGoal.set(
                key,
                (alreadyByDateGoal.get(key) || 0) + Math.max(0, timeToMin(eb.end_time) - timeToMin(eb.start_time))
            );
        }

        // Put on the calendar by hand and locked: tied to its goal by name only
        for (const b of survivors) {
            const goal = !b.goal_id && isLocked(b) && isTime(b) && goals.find(g => isForGoal(b, g));
            if (!goal) continue;
            const key = `${b.date}|${goal.id}`;
            alreadyByDateGoal.set(key, (alreadyByDateGoal.get(key) || 0) + Math.max(0, timeToMin(b.end_time) - timeToMin(b.start_time)));
        }

        const batchByDateGoal = new Map<string, number>();
        // What the user puts there is theirs, and a week that is copied stays as it was
        const isPlanned = !UNRESTRICTED_ACTIONS.has(action) && action !== 'weekly_review';
        const bodyInPlan: OnTheDay[] = [];
        const asBody = (b: OnTheDay): BodyOnDay => ({
            goal_id: goals.find(g => isForGoal(b, g))?.id, start: timeToMin(b.start_time), end: timeToMin(b.end_time),
        });
        candidates = candidates.filter((b) => {
            // The planner keeps to this itself, but not for what was locked since, or when the setting was changed
            if (b.date >= today && isBody(b, goals)) {
                const others: OnTheDay[] = UNRESTRICTED_ACTIONS.has(action) ? [] : [
                    ...survivors.filter((s: any) => (isLocked(s) || fromNow) && isBody(s, goals)), ...(isPlanned ? bodyInPlan : []),
                ].filter(o => o.date === b.date);
                const mine = asBody(b);
                if (others.length > 0 && !bodyFitsAt(mine, mine.goal_id, others.map(asBody), bodyLimit)) {
                    skip(b, 'body_day', `"${others[0].title}" stays on this day, and there is no place for another body block next to it`);
                    // With two sport goals, the setting would have made room
                    if (bodyLimit === 1 && goals.filter(g => g.pillar === 'body').length > 1 && !others.some(o => asBody(o).goal_id === mine.goal_id)) {
                        result.skipped[result.skipped.length - 1].body_limit = true;
                    }
                    return false;
                }
            }
            const accept = () => {
                if (isBody(b, goals)) bodyInPlan.push(b);
                return true;
            };
            if (!b.goal_id || !limits.has(b.goal_id)) return accept();
            const key = `${b.date}|${b.goal_id}`;
            const limit = limits.get(b.goal_id)!;
            const mins = Math.max(0, timeToMin(b.end_time) - timeToMin(b.start_time));
            const total = (alreadyByDateGoal.get(key) || 0) + (batchByDateGoal.get(key) || 0) + mins;
            if (total > limit) {
                // §4: the planner is supposed to respect `minutes_per_day`
                // itself. Anything reaching here is a PLANNER bug, not routine
                // filtering — it means the writer is silently deleting work the
                // planner deliberately placed, leaving a hole in the calendar
                // and a success message on the screen.
                if (!lockedAt(b)) console.error(
                    `[WeekWriter] PLANNER BUG — dropping ${tagOf(b)} on ${b.date} ${b.start_time}: ` +
                        `goal ${b.goal_id} would reach ${total}min today against its ${limit}min/day limit ` +
                        `(${alreadyByDateGoal.get(key) || 0}m already on the day, ` +
                        `${batchByDateGoal.get(key) || 0}m earlier in this batch, ${mins}m in this block)`
                );
                return skip(b, 'daily_limit', `would put ${total}min on this goal today (limit ${limit}min/day)`);
            }
            batchByDateGoal.set(key, (batchByDateGoal.get(key) || 0) + mins);
            return accept();
        });
    }

    // ── 6a. §4: don't re-create a block that was preserved for its mark ──
    //
    // Identity is (goal_id, date, overlapping time) — not row id, since a
    // regeneration produces entirely new rows. Without this the preserved
    // marked block and its freshly planned twin would both land on the day.
    if (preservedMarked.length > 0) {
        candidates = candidates.filter((b) => {
            const twin = preservedMarked.find(
                (m) =>
                    m.date === b.date &&
                    (m.goal_id || null) === (b.goal_id || null) &&
                    overlaps(b.start_time, b.end_time, m.start_time, m.end_time)
            );
            if (!twin) return true;
            return skip(b, 'there', `already exists and is marked "${twin.status}" — keeping the existing block`);
        });
    }

    // ── 6a-2. No meal twice ───────────────────────────────────────────
    //
    // A finished, locked or earlier meal stays. When its time was changed since, the
    // planned one no longer lies on top of it, and both would be on the day. On a day
    // that is not cleared, the meals it has are the meals it keeps.
    if (candidates.some(b => b.block_type === 'meal')) {
        const { data: meals, error } = await supabase
            .from('schedule_blocks')
            .select('id, date, title')
            .eq('user_id', userId)
            .eq('block_type', 'meal')
            .in('date', targetDates);
        if (error) console.error(`[WeekWriter] Could not read the meals that stay: ${error.message}`);
        const staying = (meals || []).filter((m: any) => !clearedIds.has(m.id) && !remove.includes(m.id));
        candidates = candidates.filter(b => b.block_type !== 'meal' || !staying.some((m: any) => m.date === b.date
            && (m.title === b.title || (notBefore && b.date <= notBefore))));
    }

    // ── 6b. Reject malformed rows outright ───────────────────────────
    //
    // This used to rewrite any block whose end was not after its start to
    // '23:59:59'. That converted a visible bug — a block rendering as
    // "15:30–" with no end — into a plausible-looking wrong answer: a block
    // silently running to midnight. A malformed block is a planner bug and
    // must be refused, not repaired.
    const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
    candidates = candidates.filter((b) => {
        const badStart = !b.start_time || !TIME_RE.test(b.start_time);
        const badEnd = !b.end_time || !TIME_RE.test(b.end_time);
        const notOrdered = !badStart && !badEnd && timeToMin(b.end_time) <= timeToMin(b.start_time);
        if (!badStart && !badEnd && !notOrdered) return true;

        const detail = badStart
            ? `invalid start_time ${JSON.stringify(b.start_time)}`
            : badEnd
                ? `invalid end_time ${JSON.stringify(b.end_time)}`
                : `end_time ${b.end_time} is not after start_time ${b.start_time}`;
        console.error(
            `[WeekWriter] PLANNER BUG — rejecting ${tagOf(b)} on ${b.date}: ${detail}. ` +
                `Refusing to write it (this used to be rewritten to 23:59:59).`
        );
        return skip(b, 'malformed', `malformed block: ${detail}`);
    });

    // ── 6c. §1: reject overlapping rows ──────────────────────────────
    //
    // Nothing on the write path ever asked whether two blocks occupied the same
    // time, so `Gym 09:30–11:30` and `PlannrAI 09:30–10:30` on one Monday was
    // not the planner making a mistake so much as nothing checking that it had
    // not. Candidates are checked against each other AND against the rows that
    // survived the clear step (anchors, past completions), since those are
    // still on the day.
    {
        const accepted: Array<OnTheDay & { is_locked?: boolean | null; status?: string | null }> = [...survivors];
        candidates = candidates.filter((b) => {
            const clash = accepted.find(
                (a) => a.date === b.date && overlaps(b.start_time, b.end_time, a.start_time, a.end_time)
            );
            if (clash) {
                if (!isLocked(clash)) console.error(
                    `[WeekWriter] PLANNER BUG — rejecting ${tagOf(b)} on ${b.date} ` +
                        `${b.start_time}–${b.end_time}: overlaps ${tagOf(clash)} ` +
                        `${clash.start_time}–${clash.end_time}. Refusing to write an overlapping row.`
                );
                return skip(b, 'overlap', `overlaps "${clash.title}" (${clash.start_time}–${clash.end_time})`);
            }
            accepted.push(b);
            return true;
        });

        // ── 6d. Another place for a goal or a meal ───────────────────
        //
        // The calendar can have changed since the plan was made: a block was locked, or a
        // commitment was added. Only what fits nowhere in the days of the plan is left out.
        const range = opts.setAside?.range ?? clearRange;
        if (homeless.size > 0 && range && clock && !UNRESTRICTED_ACTIONS.has(action)) {
            const days: string[] = [];
            for (let day = range.start; day <= range.end; day = addDaysIso(day, 1)) days.push(day);
            const weekends = add.some(b => b.block_type === 'goal' && [0, 6].includes(new Date(`${b.date}T12:00:00Z`).getUTCDay()));
            const found = await findOtherPlaces(supabase, userId, [...homeless.keys()], accepted, { goals, days, now: clock, weekends });
            for (const [block, placed] of found) {
                candidates.push(placed);
                result.skipped.splice(result.skipped.indexOf(homeless.get(block)!), 1);
            }
            if (found.size > 0) console.log(`[WeekWriter] Found another place for ${found.size} of ${homeless.size} block(s)`);
        }
    }

    // ── 7. Insert, in chunks, falling back to per-row ────────────────
    const rows = candidates.map((b) => {
        const end = b.end_time;
        return {
            user_id: userId,
            date: b.date,
            start_time: b.start_time,
            end_time: end,
            title: b.title,
            block_type: normalizeBlockType(b.block_type || 'flex'),
            pillar: normalizePillar(b.pillar),
            goal_id: b.goal_id || null,
            checklist: b.checklist ?? null,
            // §4: a newly created block never carries a completion mark —
            // not on an earlier day (it did not exist to be completed) and
            // never from the generation day onward, whatever it arrived with.
            status: COMPLETION_MARKS.has(b.status || '') ? 'planned' : (b.status || 'planned'),
            ...(b.is_locked !== undefined ? { is_locked: b.is_locked } : {}),
            ...(b.is_fixed !== undefined ? { is_fixed: b.is_fixed } : {}),
            ...(b.commitment_id ? { commitment_id: b.commitment_id } : {}),
            ...(b.source ? { source: b.source } : {}),
            ...(b.meta ? { meta: b.meta } : {}),
        };
    });

    let rejected = 0;
    for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
        const chunk = rows.slice(i, i + INSERT_CHUNK);
        const { data, error } = await supabase.from('schedule_blocks').insert(chunk).select('id');
        if (!error) {
            result.added += data?.length || 0;
            continue;
        }
        // One malformed row used to fail the entire week and return added: 0
        // with the error only in the log. Retry the chunk row by row so the
        // rest of the week still lands and the bad rows are named.
        console.error(`[WeekWriter] Chunk insert failed (${chunk.length} rows): ${error.message} — retrying individually`);
        for (const row of chunk) {
            const { error: rowErr } = await supabase.from('schedule_blocks').insert(row);
            if (rowErr) {
                rejected++;
                result.failed.push({ title: row.title, date: row.date, error: rowErr.message });
            }
            else result.added++;
        }
    }

    // Not one new block could be saved: an empty week is worse than the old one
    if (rows.length > 0 && rejected === rows.length) {
        const cleared = inRangeRows.filter((b: any) => clearedIds.has(b.id));
        const { error } = cleared.length > 0 ? await supabase.from('schedule_blocks').insert(cleared) : { error: null };
        if (error) console.error(`[WeekWriter] Could not put ${cleared.length} cleared block(s) back: ${error.message}`);
        throw new Error(`None of the new blocks could be saved (${result.failed[result.failed.length - 1].error})`);
    }

    if (result.skipped.length > 0) {
        console.warn(
            `[WeekWriter] Skipped ${result.skipped.length} block(s): ` +
                logText(result.skipped.slice(0, 10))
        );
    }
    if (result.failed.length > 0) {
        console.error(`[WeekWriter] ${result.failed.length} row(s) rejected: ${logText(result.failed.slice(0, 5))}`);
    }
    console.log(
        `[WeekWriter] ${action}: +${result.added} ~${result.updated} -${result.removed} ` +
            `(skipped ${result.skipped.length}, failed ${result.failed.length})`
    );

    return result;
}
