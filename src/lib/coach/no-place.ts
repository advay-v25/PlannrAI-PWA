import { callAI } from '@/lib/ai/unified-client';
import { importanceLabel, importanceOf } from '@/lib/goals/importance';
import { toHHMM } from '@/lib/calendar/travel';
import type { CoachEnv } from './act';
import { normalizePatchForService } from './apply-patch';
import { shiftDate } from './block-resolver';
import { afterOps, brokenRule, findOpen, mayGiveWay, untilSunday, type Asked, type Range, type Week } from './core-rules';
import { weekdayOf } from './facts';
import { whatIsAt } from './free-time';
import type { CoachRequest } from './pending';
import { dayName, hhmm, howLong, lengthOf, listNames, minutesOf, timeAndDay, whenLabel } from './wording';

/**
 * The code found no place this week. Only then the AI may think of something: a shorter one,
 * two halves, or a day next week. What it says goes through the same gate as everything
 * else, and is always a question.
 */

const SHORTEST = 30;
const INSTRUCTIONS = `A student's week is full and one block needs a place. Choose the best way out. Answer with one JSON object and nothing else:
{"choice":"shorter","parts":[{"day":"2027-01-02","time":"17:00","minutes":45}]} one part, shorter than it was, this week
{"choice":"split","parts":[{...},{...}]} two parts, together as long as it was, this week
{"choice":"next_week","parts":[{...}]} its full length, next week
Every part is at least 30 minutes, starts on a quarter hour and lies inside one of the free gaps, or inside the time of one block of lower priority: then add "instead":"b1" next to choice. Prefer this week when at least two thirds of it fits, near its usual time. Otherwise next week.`;

interface Part { date: string; start: number; minutes: number }
/** Two parts with nothing in between are one. */
const apart = ([a, b]: Part[], buffer: number) => a.date !== b.date || a.start + a.minutes + buffer <= b.start || b.start + b.minutes + buffer <= a.start;

/** The free time on a day, in pieces of at least half an hour. */
export function gapsOn(week: Week, date: string, ignore: string[], not: Range[]): Range[] {
    const { calendar, now } = week;
    const from = Math.max(Math.ceil(calendar.dayStart / 15) * 15, date < now.date ? 1440 : date === now.date ? Math.floor(minutesOf(now.time) / 15) * 15 + 15 : 0);
    const gaps: Range[] = [];
    for (let at = from; at + 15 <= calendar.windDownStart; at += 15) {
        if (whatIsAt(calendar, date, at, at + 15, ignore) || not.some(r => r.date === date && r.start < at + 15 && r.end > at)) continue;
        const last = gaps.at(-1);
        if (last && last.end === at) last.end = at + 15;
        else gaps.push({ date, start: at, end: at + 15 });
    }
    return gaps.filter(g => g.end - g.start >= SHORTEST);
}

export async function proposeOtherwise(env: CoachEnv, week: Week, request: CoachRequest, block: any, minutes: number, not: Range[], why: string) {
    const name = (block.title || block.context || 'that').trim();
    const start = block.date > week.now.date ? block.date : week.now.date;
    const sunday = untilSunday(start).at(-1)!;
    const thisWeek = untilSunday(start), nextWeek = [1, 2, 3, 4, 5, 6, 7].map(n => shiftDate(sunday, n));
    // A Sunday, or a day they ruled out, does not make the week full
    const isFull = thisWeek.length > 1 && thisWeek.every(d => gapsOn(week, d, [], []).every(g => g.end - g.start < minutes));
    const full = why || (isFull ? "Your week's full." : "There's no other room this week.");

    const move = (parts: Part[], instead?: any) => [
        ...(instead ? [{ type: 'delete_block', block_id: instead.id, title: instead.title }] : []),
        ...parts.map((p, i) => {
            const times = { from: toHHMM(p.start), to: toHHMM(Math.min(p.start + p.minutes, 1439)) };
            return i === 0
                ? { type: 'move_block', block_id: block.id, title: name, new_date: p.date, new_start: times.from, new_end: times.to }
                : { type: 'create_block', data: { title: name, date: p.date, start_time: times.from, end_time: times.to, block_type: block.block_type || 'flex', goal_id: block.goal_id ?? null, pillar: block.pillar ?? null } };
        }),
    ];
    const ask = (content: string, parts: Part[], asked: Asked, instead?: any) => ({
        kind: 'ask' as const, content, question: 'confirm' as const, request: { ...request, block_id: block.id, candidates: undefined, destination: null },
        options: [{ id: 'opt_1', title: 'Do it', impact: '', plan: true, recommended: true, ledger: { ops: move(parts, instead), asked } }],
    });
    /** "Monday at 09:15 is free, want that?" */
    const free = (p: { date: string; start: number }) => `${whenLabel(p.date, toHHMM(p.start), env.today)} is free, want that?`;
    const place = (p: Part) => timeAndDay(p.date, toHHMM(p.start), env.today);

    const idea = await thinkOfOne(env, week, block, name, minutes, [...thisWeek, ...nextWeek], not);
    if (idea) {
        const { choice, parts, instead } = idea;
        const total = parts.reduce((sum, p) => sum + p.minutes, 0);
        const later = parts.some(p => p.date > sunday);
        const fits = choice === 'shorter' ? parts.length === 1 && total < minutes && !later
            : choice === 'split' ? parts.length === 2 && total === minutes && !later && apart(parts, week.calendar.buffer ?? 0)
                : parts.length === 1 && total === minutes && later;
        const asked: Asked = { blocks: [block.id], dates: parts.map(p => p.date), length: choice !== 'next_week', ...(instead ? { instead: instead.id } : {}) };
        const inTheWay = parts.some(p => not.some(r => r.date === p.date && r.start < p.start + p.minutes && r.end > p.start));
        const ops = normalizePatchForService({ operations: move(parts, instead) }).ops;
        if (fits && !inTheWay && parts.every(p => p.minutes >= SHORTEST) && !brokenRule(week, afterOps(week.calendar.blocks, ops), asked)) {
            const off = instead ? ` ${instead.title} is lower priority and comes off.` : '';
            const said = choice === 'shorter' ? `Want ${howLong(total)} of ${name} at ${place(parts[0])} instead of ${howLong(minutes)}?`
                : choice === 'split' ? `Want ${name} in two parts, ${listNames(parts.map(p => `${howLong(p.minutes)} at ${place(p)}`))}?`
                    : free(parts[0]);
            return ask(`${full} ${said}${off}`, parts, asked, instead);
        }
    }

    const spot = findOpen(week, block, minutes, { days: nextWeek, not });
    if (spot) {
        return ask(`${full} ${free(spot)}`, [spot], { blocks: [block.id], dates: [spot.date], ...(request.minutes ? { length: true } : {}) });
    }
    return { kind: 'say' as const, content: `${full} There's no room for ${name} next week either, so I've left it where it is.` };
}

async function thinkOfOne(env: CoachEnv, week: Week, block: any, name: string, minutes: number, days: string[], not: Range[]): Promise<{ choice: string; parts: Part[]; instead?: any } | null> {
    const left = (env.deadline ?? Infinity) - Date.now();
    if (minutes <= SHORTEST && left < 3000) return null;
    const gaps = days.flatMap(d => gapsOn(week, d, [block.id], not));
    const lower = week.calendar.blocks.filter(b => days.includes(b.date) && mayGiveWay(week, b, block)).slice(0, 12);
    if (gaps.length === 0 && lower.length === 0) return null;
    const goal = week.goals.find(g => g.id === block.goal_id);
    const answer = await callAI({
        purpose: 'move', temperature: 0, maxTokens: 300, requireJSON: true, timeout: 9000, deadline: env.deadline,
        systemPrompt: INSTRUCTIONS,
        prompt: [
            `Now: ${weekdayOf(week.now.date)} ${week.now.date}, ${week.now.time}. The block: ${name}, ${minutes} minutes, usually at ${hhmm(block.start_time)}${goal ? `, ${importanceLabel(importanceOf(goal)).toLowerCase()}` : ''}.`,
            ...(week.calendar.buffer ? [`Where there is room, leave ${week.calendar.buffer} minutes free before and after every part.`] : []),
            `Free gaps:\n${gaps.slice(0, 30).map(g => `${weekdayOf(g.date)} ${g.date} ${toHHMM(g.start)}-${toHHMM(Math.min(g.end, 1439))}`).join('\n') || 'none'}`,
            ...(lower.length ? [`Blocks of lower priority:\n${lower.map((b, i) => `b${i + 1} ${b.date} ${hhmm(b.start_time)}-${hhmm(b.end_time)} (${lengthOf(b.start_time, b.end_time)} minutes) ${b.title}`).join('\n')}`] : []),
        ].join('\n\n'),
    });
    const data: any = answer?.success ? answer.data : null;
    if (!data || !Array.isArray(data.parts) || data.parts.length === 0) return null;
    const parts = data.parts.flatMap((p: any) => (/^\d{4}-\d\d-\d\d$/.test(p?.day) && /^\d\d:\d\d$/.test(p?.time) && Number(p.minutes) > 0
        ? [{ date: p.day, start: minutesOf(p.time), minutes: Number(p.minutes) }] : []));
    if (parts.length !== data.parts.length || parts.some((p: Part) => !days.includes(p.date))) return null;
    const instead = lower[Number(String(data.instead ?? '').replace(/^b/i, '')) - 1];
    if (data.instead && !instead) return null;
    return { choice: String(data.choice), parts, instead };
}
