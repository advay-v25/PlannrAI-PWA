import { NextResponse } from 'next/server';
import { secureApiRoute, SecureApiContext } from '@/lib/security/api-protection';
import { z } from 'zod';
import { nowInTimezone } from '@/lib/timezone';
import { getCoachDay, getOrCreateDayConversation } from '@/lib/coach/day-conversation';
import { saveCoachMessage, touchConversation } from '@/lib/coach/messages';
import { pendingOf, type CoachRequest } from '@/lib/coach/pending';
import { saveTopic } from '@/lib/coach/topic';
import { withOfferState } from '@/lib/coach/offers';
import { hasEnded } from '@/lib/coach/block-resolver';
import { findOpen, isFixed, loadWeek, rankOf, untilSunday, type Asked } from '@/lib/coach/core-rules';
import { askedOf, canBeRescheduled, moveOps, mostImportantFirst, nameOf, rescheduleMissed, spread, type Move } from '@/lib/coach/reschedule-missed';
import { dayName, lengthOf, listNames, nameIs, QUICK_ACTION_LABELS, timeAndDay } from '@/lib/coach/wording';
import { importanceLabel, importanceOf, importanceRank } from '@/lib/goals/importance';
import { toHHMM } from '@/lib/calendar/travel';

const BlockIds = z.array(z.string().uuid()).min(1).max(20);

export const maxDuration = 30; // Well within Vercel's limit: no AI

/** One proposal is about at most this many. More does not fit in a sentence, nor in the rest of a week. */
const AT_ONCE = 3;
const HIGH = importanceRank({ importance: 'high' });

export const POST = secureApiRoute(
    async (context: SecureApiContext, body: any) => {
        const { user, supabase } = context;
        const { action, block_ids, clientTimezone } = body as {
            action: string;
            block_ids?: unknown;     // only for reschedule_missed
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
        const answer = async (content: string, ops: any[] = [], asked: Asked = {}, extra: any = {}) => {
            const conversation = await getOrCreateDayConversation(supabase, user.id, coachDay.day);
            const userMessage = await saveCoachMessage(supabase, {
                conversation_id: conversation.id, user_id: user.id, role: 'user', content: quickLabel,
            });
            const offered = ops.length === 0 ? null
                : [{ id: 'opt_quick_1', title: 'Do it', impact: '', plan: true, recommended: true, ledger: { ops, asked, reason: quickLabel }, ...extra }];
            const options = offered && await withOfferState(supabase, user.id, offered);
            const reply = await saveCoachMessage(supabase, {
                conversation_id: conversation.id, user_id: user.id, role: 'assistant', content,
                mode: options ? 'propose' : 'acknowledge', options,
            });
            // So "yes" and "the second one" work here too
            const about: string[] = ops.map(op => op.block_id).filter(Boolean);
            const request: CoachRequest | null = about.length === 1
                ? { kind: ops[0].type === 'delete_block' ? 'cancel' : 'move', text: '', block_id: about[0], may_mean_new: false } : null;
            await saveTopic(supabase, user.id, conversation, { content, mode: options ? 'propose' : 'acknowledge', options, pending: null }, reply?.id ?? null,
                options || pendingOf(conversation) ? { pending: options && reply ? { request, asked: ['open'], message_id: reply.id } : null } : {});
            await touchConversation(supabase, user.id, conversation.id);
            return NextResponse.json({
                success: true, summary: content, ops, conversation_id: conversation.id, day: coachDay.day, messages: [userMessage, reply].filter(Boolean),
            });
        };

        const now = { date: nowInTimezone(coachDay.timezone).date, time: coachDay.time };
        if (missed) {
            const plan = await rescheduleMissed(supabase, user.id, [...new Set(missed.data)], now);
            quickLabel = plan.said;
            // Asking again in words would lose which blocks they were
            return answer(plan.reply, plan.ops, plan.asked, { again: 'Open your daily review again and pick them there.' });
        }

        // After midnight "today" is still the day that is ending
        const today = coachDay.day;
        const days = untilSunday(now.date);
        const week = await loadWeek(supabase, user.id, [today, ...days], now);
        const { blocks } = week.calendar;
        const isToday = (b: any) => b.date === today;
        const goalOf = (b: any) => week.goals.find(g => g.id === b.goal_id);
        const movable = (b: any) => b.block_type === 'goal' && canBeRescheduled(b);
        /** "Gym to 15:00 and Essay to 09:00 tomorrow" */
        const places = (moves: Move[]) => listNames(moves.map(m => `${nameOf(m.block)} to ${timeAndDay(m.date, m.start, today)}`));

        if (action === 'reduce_today_load') {
            const left = blocks.filter(b => isToday(b) && movable(b) && !hasEnded(b, { calendarDate: now.date, time: now.time }) && !isFixed(b, now));
            const rest = left.filter(b => goalOf(b) && rankOf(week, b) > HIGH);
            if (rest.length === 0) {
                return answer(left.length > 0 ? "Only what matters most is left today, so I'd leave it as it is." : "There's nothing left today that I can move.");
            }
            // The least important ones go, and only as many as fit in one proposal
            const go = mostImportantFirst(rest, week.goals).reverse().slice(0, AT_ONCE);
            const { moves } = spread(week, go, days.filter(d => d > today));
            const kept = left.filter(b => !moves.some(m => m.block.id === b.id)).map(nameOf);
            if (moves.length > 0) {
                return answer(`I'd move ${places(moves)}.${kept.length > 0 && kept.length <= AT_ONCE ? ` ${listNames(kept)} ${kept.length === 1 ? 'stays' : 'stay'}.` : ''} Shall I?`, moveOps(moves), askedOf(moves));
            }
            const [least] = go;
            return answer(`There's no free time left this week to move anything to. Want me to take ${nameOf(least)} off today? It's ${importanceLabel(importanceOf(goalOf(least)!)).toLowerCase()}.`,
                [{ type: 'delete_block', block_id: least.id, title: nameOf(least) }], { blocks: [least.id] });
        }

        if (action === 'fix_today_schedule') {
            const over = blocks.filter(b => isToday(b) && movable(b) && hasEnded(b, { calendarDate: now.date, time: now.time }));
            if (over.length === 0) return answer("You're not behind. Nothing's been missed today.");
            const { moves, left } = spread(week, mostImportantFirst(over, week.goals).slice(0, AT_ONCE), days);
            const names = over.length > AT_ONCE ? `${over.length} things` : listNames(mostImportantFirst(over, week.goals).map(nameOf));
            if (moves.length === 0) return answer(`You missed ${names} today, and there's no free time left this week. I'd let ${over.length === 1 ? 'it' : 'them'} go.`);
            const first = over.length > AT_ONCE ? "I'd start with what matters most: " : "I'd move ";
            const none = left.length > 0 ? ` There's no room this week for ${listNames(left.map(nameOf))}.` : '';
            return answer(`You missed ${names} today. ${first}${places(moves)}.${none}`, moveOps(moves), askedOf(moves));
        }

        // "I've got time": the most important thing of the days to come that fits in what is left of today
        const later = blocks.filter(b => b.date > today && movable(b) && !isFixed(b, now) && !['body'].includes(String(goalOf(b)?.category || goalOf(b)?.pillar)));
        if (later.length === 0) return answer("There's nothing later this week to bring forward.");
        const past = now.date > today; // after midnight the day is over
        for (const block of past ? [] : mostImportantFirst(later, week.goals)) {
            const spot = findOpen(week, block, lengthOf(block.start_time, block.end_time) || 30, { days: [today], around: 0 });
            if (!spot) continue;
            const move: Move = { block, date: today, start: toHHMM(spot.start), end: toHHMM(spot.start + spot.minutes) };
            const from = dayName(block.date, today);
            return answer(`Nice. ${nameIs(nameOf(block))} planned for ${from}, and there's room for it at ${move.start} today. Want to do it then?`, moveOps([move]), askedOf([move]));
        }
        return answer("There isn't enough free time left today to bring anything forward.");
    },
    { requireAuth: true, rateLimit: 'aiCoach' }
);
