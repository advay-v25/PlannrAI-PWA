import { NextResponse } from 'next/server';
import { secureApiRoute, SecureApiContext } from '@/lib/security/api-protection';
import { z } from 'zod';
import { DEFAULT_TIMEZONE, nowInTimezone } from '@/lib/timezone';
import { getCoachDay, getOrCreateDayConversation } from '@/lib/coach/day-conversation';
import { saveCoachMessage, touchConversation } from '@/lib/coach/messages';
import { pendingOf, saveMetadata } from '@/lib/coach/pending';
import { withOfferState } from '@/lib/coach/offers';
import { canBeRescheduled, isOver, rescheduleMissed } from '@/lib/coach/reschedule-missed';
import { listNames, moveLine as describeMove, QUICK_ACTION_LABELS, shortenedNote } from '@/lib/coach/wording';
import { isLocked } from '@/lib/calendar/locked';
import { resolveDaySettings } from '@/lib/calendar/context-builder';
import { aroundBody, bodyLimitOf, mayAddBody } from '@/lib/calendar/body-limit';
import { getCommitmentTravel, mergeIntervals, occupiedRanges } from '@/lib/calendar/travel';

const BlockIds = z.array(z.string().uuid()).min(1).max(20);

export const maxDuration = 30; // Well within Vercel's limit — pure TS, no AI

function timeToMinutes(t: string): number {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
}

function minutesToTime(mins: number): string {
    const safe = ((mins % 1440) + 1440) % 1440;
    return `${Math.floor(safe / 60).toString().padStart(2, '0')}:${(safe % 60).toString().padStart(2, '0')}`;
}

function addDays(dateStr: string, n: number): string {
    const d = new Date(dateStr + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return d.toISOString().split('T')[0];
}

function getDayName(dateStr: string): string {
    return new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' });
}

function fmt24(t: string): string { return t.substring(0, 5); }

interface Block {
    id: string;
    date: string;
    start_time: string;
    end_time: string;
    title: string;
    context?: string;
    block_type: string;
    status: string;
    goal_id?: string | null;
    commitment_id?: string | null;
    is_locked?: boolean | null;
    meta?: Record<string, any> | null;
}

interface Goal {
    id: string;
    title: string;
    pillar: string;
    importance?: string | null;
    priority?: number | string | null;
}

/**
 * Find a free slot on `date` that fits `durationMins` (minimum 30).
 * Respects wake, morning_routine, sleep, wind_down, and all occupied blocks
 * (anchors include their travel time, resolved across the day).
 */
function findFreeSlot(
    allBlocks: Block[],
    date: string,
    durationMins: number,
    wakeTime: string,
    sleepTime: string,
    windDownMins: number,
    morningRoutineMins: number,
    notBeforeTime?: string
): { start: string; end: string; actualDuration: number } | null {
    const wakeMins = timeToMinutes(wakeTime);
    const sleepMins = timeToMinutes(sleepTime) === 0 ? 1440 : timeToMinutes(sleepTime);

    const windDownStart = ((sleepMins - windDownMins) + 1440) % 1440;
    const scheduleStart = wakeMins + morningRoutineMins;
    // Sleep after midnight puts wind-down numerically before wake — cap the
    // schedulable day at midnight instead of producing an empty window.
    let scheduleEnd = windDownStart === 0 ? 1440 : windDownStart;
    if (scheduleEnd <= scheduleStart) scheduleEnd = 1440;

    let cursor = scheduleStart;
    if (notBeforeTime) {
        // Next quarter hour: a suggested start should not be the current minute
        cursor = Math.max(cursor, Math.ceil(timeToMinutes(notBeforeTime) / 15) * 15);
    }

    const dayBlocks = mergeIntervals(occupiedRanges(
        allBlocks.filter(b => b.date === date && b.status !== 'missed'),
        { wakeTime, sleepStart: sleepTime }
    ));

    for (const block of dayBlocks) {
        if (block.end <= cursor) continue;
        const gapStart = cursor;
        const gapEnd = Math.min(block.start, scheduleEnd);
        const gap = gapEnd - gapStart;
        if (gap >= 30) {
            const actual = Math.min(durationMins, gap);
            if (actual >= 30) {
                return {
                    start: minutesToTime(gapStart),
                    end: minutesToTime(gapStart + actual),
                    actualDuration: actual,
                };
            }
        }
        cursor = Math.max(cursor, block.end);
    }

    const finalGap = scheduleEnd - cursor;
    if (finalGap >= 30) {
        const actual = Math.min(durationMins, finalGap);
        return {
            start: minutesToTime(cursor),
            end: minutesToTime(cursor + actual),
            actualDuration: actual,
        };
    }

    return null;
}

function isHighPriority(goal: Goal): boolean {
    // `importance` is what the app writes; `priority` sits at its default
    const p = goal.importance ?? goal.priority;
    if (typeof p === 'number') return p >= 7;
    if (typeof p === 'string') return p === 'high';
    return false;
}

const isBodyBlock = (b: Block, goals: Goal[]) => b.block_type === 'goal' && goals.find(g => g.id === b.goal_id)?.pillar === 'body';

function bodyOnDay(allBlocks: Block[], goals: Goal[], date: string) {
    return allBlocks.filter(b => b.date === date && b.status !== 'missed' && isBodyBlock(b, goals))
        .map(b => ({ goal_id: b.goal_id, start: timeToMinutes(b.start_time), end: timeToMinutes(b.end_time) }));
}

export const POST = secureApiRoute(
    async (context: SecureApiContext, body: any) => {
        const { user, supabase } = context;
        const { action, block_ids, clientDate, clientTime, clientTimezone } = body as {
            action: string;
            block_ids?: unknown;     // only for reschedule_missed
            clientDate?: string;     // "YYYY-MM-DD" in user's local timezone — sent by browser
            clientTime?: string;     // "HH:MM" 24h in user's local timezone — sent by browser
            clientTimezone?: string; // IANA timezone string e.g. "Asia/Kolkata"
        };

        if (!action || !['reduce_today_load', 'fix_today_schedule', 'do_more_today', 'reschedule_missed'].includes(action)) {
            return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
        }

        const missed = action === 'reschedule_missed' ? BlockIds.safeParse(block_ids) : null;
        if (missed && !missed.success) {
            return NextResponse.json({ success: false, error: 'Invalid block_ids' }, { status: 400 });
        }

        let quickLabel = QUICK_ACTION_LABELS[action as keyof typeof QUICK_ACTION_LABELS];

        const coachDay = await getCoachDay(supabase, user.id, clientTimezone);

        // Saved in the day's chat like anything typed there. The browser shows exactly these rows.
        const persistQuickChat = async (summary: string, ops: any[], impact: string, customOptions?: any[]) => {
            const conversation = await getOrCreateDayConversation(supabase, user.id, coachDay.day);
            const userMessage = await saveCoachMessage(supabase, {
                conversation_id: conversation.id, user_id: user.id, role: 'user', content: quickLabel,
            });

            const offered = customOptions?.length ? customOptions : (ops.length === 0 ? null : [{
                id: 'opt_quick_1',
                title: 'Do it',
                impact,
                plan: true,
                recommended: true,
                ledger: { ops, reason: quickLabel },
            }]);
            const options = offered && await withOfferState(supabase, user.id, offered);
            const reply = await saveCoachMessage(supabase, {
                conversation_id: conversation.id, user_id: user.id, role: 'assistant', content: summary,
                mode: options ? 'propose' : 'acknowledge', options,
            });
            // So "yes" and "the second one" work here too
            if (options || pendingOf(conversation)) {
                await saveMetadata(supabase, user.id, conversation, {
                    pending: options && reply ? { request: null, asked: ['open'], message_id: reply.id } : null,
                });
            }
            await touchConversation(supabase, user.id, conversation.id);
            return { conversation_id: conversation.id, day: coachDay.day, messages: [userMessage, reply].filter(Boolean) };
        };

        // ── BRANCH: reschedule_missed ─────────────────────────────────────────
        if (missed) {
            const { date } = nowInTimezone(coachDay.timezone);
            const plan = await rescheduleMissed(supabase, user.id, [...new Set(missed.data)], { date, time: coachDay.time });
            quickLabel = plan.said;
            const options = plan.ops.length === 0 ? undefined : [{
                id: 'opt_quick_1', title: 'Do it', plan: true, recommended: true,
                impact: `${plan.ops.length} block${plan.ops.length === 1 ? '' : 's'} rescheduled`,
                // Asking again in words would lose which blocks they were
                again: 'Open your daily review again and pick them there.',
                ledger: { ops: plan.ops, reason: plan.said },
            }];
            const saved = await persistQuickChat(plan.reply, plan.ops, '', options);
            return NextResponse.json({ success: true, summary: plan.reply, ops: plan.ops, ...saved });
        }

        // ── Profile: timezone + sleep/routine settings ────────────────────────
        const [profileRes, prefsRes] = await Promise.all([
            supabase
                .from('profiles')
                .select('timezone, sleep_start, sleep_end, wind_down_mins, morning_routine_mins, bio_data')
                .eq('id', user.id)
                .single(),
            supabase
                .from('profile_preferences')
                .select('wake_time, sleep_start, wind_down_min, morning_routine_min')
                .eq('user_id', user.id)
                .maybeSingle(),
        ]);
        if (profileRes.error) console.error('[QuickAction] Profile query failed:', profileRes.error.message);
        if (prefsRes.error) console.error('[QuickAction] Preferences query failed:', prefsRes.error.message);
        const profile = profileRes.data;

        // Same precedence as the planner: settings edits land in profile_preferences
        const {
            sleep_end: wakeTime,
            sleep_start: sleepTime,
            wind_down_mins: windDownMins,
            morning_routine_mins: morningRoutineMins,
        } = resolveDaySettings(profile || {}, prefsRes.data || {});

        const now = new Date();

        // Prefer client-supplied values — the browser knows the user's local time exactly.
        // Fall back to server-side calculation only if the client didn't send them.
        const resolvedTimezone = clientTimezone || profile?.timezone || DEFAULT_TIMEZONE;
        const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: resolvedTimezone, year: 'numeric', month: '2-digit', day: '2-digit' });
        const timeFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: resolvedTimezone, hour: '2-digit', minute: '2-digit', hour12: false });
        const today = clientDate || dateFormatter.format(now);
        const currentTime = clientTime || timeFormatter.format(now);

        // Build remaining days this week (today through Sunday)
        const remainingDates: string[] = [];
        let d = today;
        for (let i = 0; i < 7; i++) {
            remainingDates.push(d);
            if (new Date(d + 'T12:00:00').getDay() === 0) break;
            d = addDays(d, 1);
        }
        const futureDates = remainingDates.slice(1);

        const weekStart = remainingDates[0];
        const weekEnd = remainingDates[remainingDates.length - 1];

        const [goalsRes, weekBlocksRes, commitmentsRes] = await Promise.all([
            supabase.from('goals')
                .select('id, title, pillar, importance, priority')
                .eq('user_id', user.id)
                .eq('status', 'active'),
            supabase.from('schedule_blocks')
                .select('id, date, start_time, end_time, title, context, block_type, status, goal_id, commitment_id, is_locked, meta')
                .eq('user_id', user.id)
                .gte('date', weekStart)
                .lte('date', weekEnd)
                .order('date').order('start_time'),
            supabase.from('commitments')
                .select('id, title, start_time, end_time, days_of_week, travel_time_before, travel_time_after')
                .eq('user_id', user.id)
                .eq('is_active', true),
        ]);

        const goals: Goal[] = goalsRes.data || [];
        // Commitments are projected as anchors for every day in range, carrying
        // their travel time, so no slot finder below can place a block inside
        // someone's commute — even where no materialized anchor block exists.
        const commitmentAnchors: Block[] = [];
        for (const date of remainingDates) {
            const dow = new Date(date + 'T12:00:00').getDay();
            for (const c of commitmentsRes.data || []) {
                if (!(c.days_of_week || []).includes(dow)) continue;
                const { before, after } = getCommitmentTravel(c);
                commitmentAnchors.push({
                    id: `virt-cmt-${c.id}-${date}`,
                    date,
                    start_time: c.start_time,
                    end_time: c.end_time,
                    title: c.title,
                    block_type: 'anchor',
                    status: 'planned',
                    commitment_id: c.id,
                    meta: { travel_before: before, travel_after: after },
                });
            }
        }
        const allBlocks: Block[] = [...(weekBlocksRes.data || []), ...commitmentAnchors];
        const todayBlocks = allBlocks.filter(b => b.date === today);
        const clock = { date: today, time: currentTime };

        const moveLine = (block: Block, date: string, start: string, end: string) => describeMove(block, date, start, end, today);

        const bodyLimit = bodyLimitOf(profile?.bio_data);
        /**
         * The days a block may go to, and the time on each that other sport keeps free.
         * A day that has sport already comes last. `onDays` is the calendar as it is by now.
         */
        const daysFor = (block: Block, dates: string[], onDays: Block[]) => {
            if (!isBodyBlock(block, goals)) return dates.map(date => ({ date, keepFree: [] as Block[] }));
            return dates
                .map(date => ({ date, body: bodyOnDay(onDays, goals, date) }))
                .filter(d => mayAddBody(block.goal_id, d.body, bodyLimit))
                .sort((a, b) => a.body.length - b.body.length)
                .map(({ date, body }) => ({
                    date,
                    keepFree: aroundBody(body).map((r): Block => ({
                        id: 'around-body', date, title: 'around body', block_type: 'goal', status: 'planned',
                        start_time: minutesToTime(Math.max(0, r.start)), end_time: minutesToTime(Math.min(1439, r.end)),
                    })),
                }));
        };

        // ── BRANCH: reduce_today_load ─────────────────────────────────────────
        if (action === 'reduce_today_load') {
            const actionableToday = todayBlocks.filter(b =>
                b.block_type === 'goal' && b.goal_id && canBeRescheduled(b) && !isOver(b, clock)
            );

            const highPriorityKept: Block[] = [];
            const candidates: Block[] = [];

            for (const block of actionableToday) {
                const goal = goals.find(g => g.id === block.goal_id);
                if (!goal) continue;
                // What is locked stays as well
                if (isHighPriority(goal) || isLocked(block)) {
                    highPriorityKept.push(block);
                } else {
                    candidates.push(block);
                }
            }

            const ops: any[] = [];
            const movedResults: Array<{ block: Block; toDate: string; toStart: string; toEnd: string; dayName: string }> = [];
            const droppedResults: Block[] = [];

            const tentativeByDate = new Map<string, Array<{ start: number; end: number }>>();
            for (const date of futureDates) tentativeByDate.set(date, []);

            for (const candidate of candidates) {
                const durationMins = timeToMinutes(candidate.end_time) - timeToMinutes(candidate.start_time);
                const effectiveDuration = Math.max(durationMins, 30);
                const byNow = [...allBlocks, ...movedResults.map(r => ({ ...r.block, date: r.toDate, start_time: r.toStart, end_time: r.toEnd }))];

                let placed = false;
                for (const { date: futureDate, keepFree } of daysFor(candidate, futureDates, byNow)) {
                    const tentative = tentativeByDate.get(futureDate) || [];
                    const combinedBlocks: Block[] = [
                        ...keepFree,
                        ...allBlocks.filter(b => b.date === futureDate),
                        ...tentative.map(t => ({
                            id: 'tentative',
                            date: futureDate,
                            start_time: minutesToTime(t.start),
                            end_time: minutesToTime(t.end),
                            title: 'tentative',
                            block_type: 'goal',
                            status: 'planned',
                        })),
                    ];

                    const slot = findFreeSlot(combinedBlocks, futureDate, effectiveDuration, wakeTime, sleepTime, windDownMins, morningRoutineMins);

                    if (slot) {
                        ops.push({
                            type: 'move_block',
                            block_id: candidate.id,
                            title: candidate.title || candidate.context,
                            new_start: slot.start,
                            new_end: slot.end,
                            new_date: futureDate,
                        });
                        movedResults.push({ block: candidate, toDate: futureDate, toStart: slot.start, toEnd: slot.end, dayName: getDayName(futureDate) });
                        const tent = tentativeByDate.get(futureDate) || [];
                        tent.push({ start: timeToMinutes(slot.start), end: timeToMinutes(slot.end) });
                        tentativeByDate.set(futureDate, tent);
                        placed = true;
                        break;
                    }
                }

                if (!placed) {
                    ops.push({ type: 'delete_block', block_id: candidate.id, title: candidate.title || candidate.context });
                    droppedResults.push(candidate);
                }
            }

            const keptNames = highPriorityKept.map(b => b.title || b.context || 'a block');
            const movedLines = movedResults.map(r => moveLine(r.block, r.toDate, r.toStart, r.toEnd));

            let summary: string;
            if (candidates.length === 0) {
                summary = keptNames.length > 0
                    ? (highPriorityKept.some(isLocked) ? "What's left today is important or locked, so I'd leave it as it is." : "Only the important things are on today, so I'd leave it as it is.")
                    : "There's nothing left today that I can move.";
            } else {
                summary = [
                    movedLines.length > 0 && `${keptNames.length ? `I'd keep ${listNames(keptNames)} and move the rest:` : 'I can move these:'}\n${movedLines.join('\n')}`,
                    droppedResults.length > 0 && `There's no room this week for ${listNames(droppedResults.map(b => b.title || b.context || 'a block'))}, so that would come off your calendar.`,
                ].filter(Boolean).join('\n');
            }

            const impact = `${movedResults.length} block${movedResults.length !== 1 ? 's' : ''} rescheduled${droppedResults.length ? `, ${droppedResults.length} dropped` : ''}`;
            const saved = await persistQuickChat(summary, ops, impact);

            return NextResponse.json({
                success: true,
                summary: summary,
                ops,
                ...saved,
                meta: { kept: highPriorityKept.length, moved: movedResults.length, dropped: droppedResults.length },
            });
        }

        // ── BRANCH: fix_today_schedule ────────────────────────────────────────
        if (action === 'fix_today_schedule') {
            const currentMins = timeToMinutes(currentTime);

            const overdue = todayBlocks.filter(b =>
                b.block_type === 'goal' && canBeRescheduled(b) && isOver(b, clock)
            );

            if (overdue.length === 0) {
                const noOpSummary = "You're not behind. Nothing's been missed today.";
                const saved = await persistQuickChat(noOpSummary, [], 'No changes needed');
                return NextResponse.json({
                    success: true,
                    summary: noOpSummary,
                    ops: [],
                    ...saved,
                    meta: { moved: 0, dropped: 0 },
                });
            }

            const ops: any[] = [];
            const movedResults: Array<{ block: Block; toDate: string; toStart: string; toEnd: string; dayName: string; sameDay: boolean }> = [];
            const droppedResults: Block[] = [];

            const tentativeByDate = new Map<string, Array<{ start: number; end: number }>>();
            for (const date of [today, ...futureDates]) tentativeByDate.set(date, []);

            for (const block of overdue) {
                const durationMins = timeToMinutes(block.end_time) - timeToMinutes(block.start_time);
                const effectiveDuration = Math.max(durationMins, 30);
                // Later today first, then later in the week. What is over and was not done is no sport for today
                const byNow = [
                    ...allBlocks.filter(b => !overdue.includes(b)),
                    ...movedResults.map(r => ({ ...r.block, date: r.toDate, start_time: r.toStart, end_time: r.toEnd })),
                ];
                let placed = false;
                for (const { date, keepFree } of daysFor(block, [today, ...futureDates], byNow)) {
                    const taken = tentativeByDate.get(date) || [];
                    const combined: Block[] = [
                        ...keepFree,
                        ...allBlocks.filter(b => b.date === date),
                        ...taken.map(t => ({ id: 'tentative', date, start_time: minutesToTime(t.start), end_time: minutesToTime(t.end), title: 'tentative', block_type: 'goal', status: 'planned' } as Block)),
                    ];
                    const sameDay = date === today;
                    const slot = findFreeSlot(combined, date, effectiveDuration, wakeTime, sleepTime, windDownMins, morningRoutineMins, sameDay ? currentTime : undefined);
                    if (!slot) continue;
                    ops.push({ type: 'move_block', block_id: block.id, title: block.title || block.context, new_start: slot.start, new_end: slot.end, new_date: date });
                    movedResults.push({ block, toDate: date, toStart: slot.start, toEnd: slot.end, dayName: sameDay ? 'today' : getDayName(date), sameDay });
                    taken.push({ start: timeToMinutes(slot.start), end: timeToMinutes(slot.end) });
                    tentativeByDate.set(date, taken);
                    placed = true;
                    break;
                }

                if (!placed) droppedResults.push(block);
            }

            const count = `${overdue.length} ${overdue.length === 1 ? 'thing' : 'things'}`;
            const when = overdue.every(b => b.start_time < '12:00') ? 'this morning' : 'today';
            const them = overdue.length === 1 ? 'it' : 'them';
            const left = droppedResults.map(b => b.title || b.context || 'a block');
            const movedLines = movedResults.map(r => moveLine(r.block, r.toDate, r.toStart, r.toEnd));
            const summary = movedLines.length > 0
                ? `You missed ${count} ${when}. I can move ${them}:\n${movedLines.join('\n')}`
                    + (left.length ? `\nThere's no room this week for ${listNames(left)}, so that stays where it is.` : '')
                : `You missed ${count} ${when}, but there's no room to move ${them} this week.`;

            const impact = `${movedResults.length} block${movedResults.length !== 1 ? 's' : ''} rescheduled${droppedResults.length ? `, ${droppedResults.length} dropped` : ''}`;
            const saved = await persistQuickChat(summary, ops, impact);

            return NextResponse.json({
                success: true,
                summary: summary,
                ops,
                ...saved,
                meta: { moved: movedResults.length, dropped: droppedResults.length },
            });
        }


        // ── BRANCH: do_more_today ────────────────────────────────────────
        if (action === 'do_more_today') {
            const todayStr = today;
            const currentT = currentTime;

            // 1. Filter candidates: from all blocks from tomorrow onwards, take the `type === 'goal'` blocks whose `status` is not done.
            let candidates = allBlocks.filter(b => b.date > todayStr && b.block_type === 'goal' && canBeRescheduled(b) && !isLocked(b));

            // 2. Never move Body-pillar blocks; if a candidate would result in two body blocks today, skip it.
            // (The prompt says: "skip any block with pillar === 'body'")
            candidates = candidates.filter(b => {
                const goal = goals.find(g => g.id === b.goal_id);
                return !(goal && goal.pillar === 'body');
            });

            // 3. Sort them chronologically. (already chronologically sorted by date/time since sortedBlocks is)
            
            // 4. Calculate free time today (`findFreeSlot(todayDate, ...)` without needing a specific duration, just see total free minutes).
            // Actually, we don't need to manually sum free time, we can just use tentative placement for Option 1, 2, and 3.

            const options: any[] = [];

            // One, two or three things, as far as they fit
            for (let numToMove = 1; numToMove <= Math.min(3, candidates.length); numToMove++) {
                const chosen = candidates.slice(0, numToMove);
                const placed: Block[] = [];
                for (const b of chosen) {
                    const minutes = Math.max(timeToMinutes(b.end_time) - timeToMinutes(b.start_time), 30);
                    const slot = findFreeSlot([...allBlocks, ...placed], todayStr, minutes, wakeTime, sleepTime, windDownMins, morningRoutineMins, currentT);
                    if (!slot) break;
                    placed.push({ ...b, date: todayStr, start_time: slot.start, end_time: slot.end });
                }
                if (placed.length < numToMove) break;

                const title = listNames(chosen.map(b => b.title || b.context || 'a block'));
                options.push({
                    id: `do_more_today_${numToMove}`,
                    title,
                    description: placed.map((p, i) => `${fmt24(p.start_time)}${shortenedNote(chosen[i], p.start_time, p.end_time)}`).join(', '),
                    impact: `${title} today`,
                    ledger: {
                        ops: placed.map(p => ({
                            type: 'move_block', block_id: p.id, title: p.title, new_date: todayStr, new_start: p.start_time, new_end: p.end_time,
                        })),
                    },
                });
            }

            const summary = options.length > 0 ? 'Nice. I can bring one of these forward to today:'
                : candidates.length > 0 ? "There isn't enough free time left today to bring anything forward."
                    : "There's nothing later this week to bring forward.";

            const saved = await persistQuickChat(summary, [], "Proposed options to do more today", options);

            return NextResponse.json({
                success: true,
                summary: summary,
                options: options,
                proposed_options: options, // some front-end versions look for proposed_options
                mode: 'PROPOSE_OPTIONS',
                execution_mode: 'PROPOSE_OPTIONS',
                ...saved,
                meta: { num_candidates: candidates.length },
            });
        }

        return NextResponse.json({ success: false, error: 'Unhandled action' }, { status: 400 });
    },
    { requireAuth: true, rateLimit: 'aiCoach' }
);
