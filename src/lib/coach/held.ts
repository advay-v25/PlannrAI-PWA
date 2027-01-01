import { isDestinationAt } from './block-resolver';
import type { CoachEnv } from './act';
import type { Where } from './ask-ai';
import { untilSunday } from './core-rules';
import { statedLength } from './busy-window';
import { splitClauses } from './clauses';
import { findTimes, isClose, parseDestination, type DayPart, type Destination } from './destination';
import { isLimit, isPutOff, withoutNotThen } from './not-then';
import { names } from './second-one';
import { lengthSaid } from './understand';
import { daysSaid, partsSaid, withoutItsOwnDays, type Goes } from './which';
import { hhmm, lengthOf, minutesOf } from './wording';

/** Where it goes and how long it takes, as far as they said so. What the AI read is held to what they wrote. */

export const CORRECTS = /^\W*(?:(?:actually|oh|oops|ah|hm+)\W+)*(?:no|nope|wait|sorry|not that)\b|\bi mean?t?\b/i;
const LONGER = /\b(?:longer|extend\w*|extra|more|add)\b/i;
const SHORTER = /\b(?:shorter|shorten|less|cut|reduce|trim|remove|off)\b/i;
const LESS = /\b(?:shorter|shorten|less|cut|reduce|trim)\b/i;
/** "Extend it by 30 minutes": how much longer, and not how much later */
const RESIZES = /\b(?:extend\w*|lengthen\w*|shorten\w*)\b/i;
/** "Onto the weekend", but not the one after it */
const WEEKEND = /\b(?:to|on|onto|for|over|this|at)\s+(?:the\s+|this\s+)?weekend\b/i;
const VAGUE = /\b(?:bit|little|lil|slightly|thod[aie])\b/i;
/** "The last half hour of gym", "I did 30 minutes of it": a part, not the whole of it. */
export const isPart = (text: string) => statedLength(text) !== null || /\b(?:half|part|some|most) of\b/i.test(text);

/** Only the parts of a message about this one, when several things are asked. */
export function partFor(text: string, title: string, others: string[]): string {
    if (others.length === 0) return text;
    const parts = splitClauses(text).map(c => c.text);
    const own = parts.findIndex(p => names(title, p));
    if (own < 0) return text;
    // "move gym to 6 and to friday": what follows without a name of its own belongs to it
    const until = parts.findIndex((p, i) => i > own && others.some(other => names(other, p)));
    return parts.slice(own, until < 0 ? undefined : until).join(', ');
}

/** What they said about how long it takes, in minutes. */
function lengthFrom(text: string, to: Where | null, block: any | null, start: string | null): number | undefined {
    const own = block ? lengthOf(block.start_time, block.end_time) : 0;
    const amount = statedLength(RESIZES.test(text) ? text.replace(/\bby\s+(?=\d|an?\b|half\b)/gi, '') : text);
    if (to?.until && findTimes(text).some(t => t.readings.includes(to.until!))) {
        const from = minutesOf(start ?? block?.start_time ?? '');
        const minutes = minutesOf(to.until) - from;
        if (minutes > 0) return minutes;
    }
    // "Get it off today" says nothing about how long it is, "take 10 minutes off" does
    if (block && (LONGER.test(text) || (amount ? SHORTER : LESS).test(text)) && (amount || to?.length)) {
        if (!amount) return LONGER.test(text) ? own + 30 : own > 45 ? own - 30 : Math.max(15, Math.round(own / 2 / 5) * 5);
        if (!/\bto\s+(?:just |only |about )?(?:half|an?|\d)/i.test(text)) return LONGER.test(text) ? own + amount : own > amount ? own - amount : undefined;
    }
    if (block && !to?.length && !to?.until) return undefined;
    // "half of gym"
    if (block && !amount && /\bhalf\b/i.test(text)) return Math.max(15, Math.round(own / 2 / 5) * 5);
    return lengthSaid(text) ?? amount ?? undefined;
}

/** The numbers in a text that can be a time. */
const NUMBERS = /(?<![\d:.])(\d{1,2})(?:[:.](\d\d))?(?![\d:])(?!\s*(?:min|h(?:ou)?rs?\b|days?\b|weeks?\b|times?\b|%|x\b|k\b))/gi;
/** "Friday, 6 or so" is 18:00 or 06:00. */
function isWritten(text: string, time: string): boolean {
    const [h, m] = time.split(':').map(Number);
    return [...text.matchAll(NUMBERS)].some(([, hour, minute]) => +hour % 12 === h % 12 && +hour <= 24 && Number(minute ?? 0) === m);
}
/** The one hour they wrote, when the AI made something else of it. */
function hourSaid(text: string): string[] | null {
    const all = [...text.matchAll(NUMBERS)].filter(([, h]) => +h >= 1 && +h <= 12);
    if (all.length !== 1) return null;
    const [, h, m = '00'] = all[0];
    return [+h % 12, (+h % 12) + 12].map(x => `${String(x).padStart(2, '0')}:${m}`);
}
/** "2 to 4", "2-4pm": how long that is. */
function spanSaid(text: string, start: string): number | null {
    const span = text.match(/(?<![\d:])(\d{1,2}(?::\d\d)?)\s*(?:am|pm)?\s*(?:to|till|until|-|–)\s*(\d{1,2}(?::\d\d)?)(?![\d:])/i);
    if (!span) return null;
    const [from, to] = [span[1], span[2]].map(t => minutesOf(t.includes(':') ? t : `${t}:00`) % 720);
    return from === minutesOf(start) % 720 ? (to - from + 720) % 720 || null : null;
}

export interface Held { destination: Destination | null; minutes?: number; goes: Goes }

/** What the AI read about the new place, without what they did not say. */
export function held(to: Where | null, block: any | null, text: string, env: Pick<CoachEnv, 'today' | 'calendarDate' | 'time'>, corrects = false): Held {
    // "I'll miss studying tomorrow morning, reschedule it": tomorrow morning is where it does not go
    const rest = block ? withoutNotThen(text) : text;
    // All there is says when it can not be: then only "before friday" or "until 6" is a place
    const onlyNot = !!block && !rest, open = block ? withoutItsOwnDays(onlyNot ? text : rest, block, env) : rest;
    const isPlace = (index: number) => !onlyNot || isLimit(open, index);
    const dest: Destination = {};
    const parsed = parseDestination(open, env, !block), own = onlyNot ? null : parsed;
    const days = daysSaid(open, env).filter(d => isPlace(d.index));
    const lengthOnly = !!block && (LONGER.test(open) || SHORTER.test(open)) && statedLength(open) !== null;

    const said = days.find(d => to?.day && d.dates.includes(to.day)) ?? (to?.day && days.length === 1 ? days[0] : undefined);
    if (said) {
        // "To Thursday", for one of today that is a Thursday, is the next one
        const isItsDay = !!block && said.dates.length > 2 && [env.today, env.calendarDate].includes(block.date);
        const day = !isItsDay && said.dates.includes(to!.day!) && to!.day! >= env.today ? to!.day! : said.dates[0];
        const date = day === env.today ? env.calendarDate : day;
        if (!block || date !== block.date || isDestinationAt(open, said.index)) dest.date = date;
    } else if (own?.date && days.some(d => isDestinationAt(open, d.index) && d.dates.includes(own.date!))) dest.date = own.date;
    // "Gym ko kal shift kar do"
    else if (block && !own?.date) {
        const there = days.find(d => /\bko\s+$/i.test(open.slice(0, d.index)))?.dates.find(d => d >= env.today);
        if (there) dest.date = there === env.today ? env.calendarDate : there;
    }

    // "Can't do gym today, tomorrow instead", "kal karunga"
    if (block && !dest.date && rest && rest !== text && days.length === 1 && (isPutOff(text) || /\b(?:instead|\w+(?:unga|ungi|enge)|works|(?:is|would be) (?:better|fine|good|free))\b/i.test(open))) {
        const day = days[0].dates.find(d => d >= env.today);
        if (day) dest.date = day === env.today ? env.calendarDate : day;
    }
    if (block && !dest.date && WEEKEND.test(open)) {
        const days = untilSunday(env.today).slice(-2);
        dest.date = days.find(d => d === to?.day) ?? days[0];
    }

    const times = findTimes(open).filter(t => isPlace(t.index));
    const time = times.find(t => to?.time && t.readings.includes(to.time)) ?? (to?.time && times.length === 1 ? times[0] : undefined)
        ?? (own?.times && !to?.until && !lengthOnly ? times.find(t => own.times!.every(r => t.readings.includes(r))) : undefined);
    const span = to?.time ? spanSaid(open, to.time) : null;
    if (to?.time && !onlyNot && (span || (!time && isWritten(open, to.time)))) {
        dest.times = [to.time];
        dest.bound = 'at';
    } else if (to?.time && !onlyNot && !time && hourSaid(open)) {
        dest.times = hourSaid(open)!;
        dest.bound = 'at';
    } else if (time) {
        const isWhereItIs = !!block && !dest.date && time.readings.includes(hhmm(block.start_time))
            && (corrects || (!isDestinationAt(open, time.index) && !/\b(?:put|set|make|keep)\b/i.test(open)));
        if (!isWhereItIs) {
            dest.times = to?.time && time.readings.includes(to.time) ? [to.time, ...time.readings.filter(r => r !== to.time)] : time.readings;
            const lead = open.slice(0, time.index).match(/\b(after|before|by)\s+(?:about\s+|around\s+)?$/i)?.[1].toLowerCase();
            dest.bound = lead === 'after' ? 'after' : lead ? 'before' : 'at';
        }
    }
    // "To Saturday morning", and the AI only gave Saturday. "The evening one to Friday" says which one it is
    const goal = open.match(/\b(?:mov\w*|put|shift\w*|push\w*|re-?schedul\w*|chang\w*|postpon\w*|bring)\b[^]*\b(?:to|into|for|on|in)\b([^]*)$/i)?.[1] ?? '';
    const part = (partsSaid(open).find(p => p === (to?.part === 'night' || to?.part === 'tonight' ? 'evening' : to?.part))
        ?? (partsSaid(goal).length === 1 && !to?.part ? partsSaid(goal)[0] : undefined)) as DayPart | undefined;
    if (part && !dest.times && !onlyNot) dest.part = part;
    const side = to?.after ? 'after' : to?.before ? 'before' : null;
    let besideId: string | undefined;
    if (side && !dest.times && /\b(?:after|before|once|baad|pehle|pahle)\b/i.test(open) || (side && !dest.times && names((side === 'after' ? to!.after : to!.before)!, open))) {
        besideId = side === 'after' ? to!.afterId : to!.beforeId;
        dest.near = { side, name: (side === 'after' ? to!.after : to!.before)!.toLowerCase(), ...(besideId ? { id: besideId } : {}), ...(isClose(open) ? { close: true } : {}) };
    } else if (own?.near && !dest.times) dest.near = own.near;
    if (block && !dest.times && !dest.near && !lengthOnly) {
        if (own?.shift !== undefined && !RESIZES.test(open)) dest.shift = own.shift;
        else if (VAGUE.test(open) && /\b(?:earlier|sooner|later)\b/i.test(open)) dest.shift = /\blater\b/i.test(open) ? 30 : -30;
        // "Push it a bit"
        else if (VAGUE.test(open) && to?.later) dest.shift = to.later > 0 ? 30 : -30;
        // Later on its own is for the search in carry-out.ts, which may take another day
        else if (/\b(?:earlier|sooner)\b/i.test(open) && !/\bearlier (?:today|this|on)\b/i.test(open) && !dest.date && !dest.part) Object.assign(dest, { times: [hhmm(block.start_time)], bound: 'before', date: block.date });
    }
    const minutes = span ?? lengthFrom(open, to, block, dest.times?.[0] ?? null);
    return {
        destination: Object.keys(dest).length > 0 ? dest : null, minutes: minutes && minutes > 0 ? minutes : undefined,
        goes: { date: dest.date, time: dest.times?.[0], part: dest.part, besideId },
    };
}
