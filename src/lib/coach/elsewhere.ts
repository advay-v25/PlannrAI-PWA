import type { CoachEnv } from './act';
import { DAY_WORDS, toWords } from './block-resolver';
import type { Range } from './core-rules';
import { findDates, findTimes, parseDestination, type DayPart } from './destination';
import { targetsOf } from './offers';
import { ruledOut } from './topic';
import { asksAdvice } from './understand';
import { minutesOf } from './wording';
import { daysSaid, inFull, partsSaid, sameWord, type Clock } from './which';

/**
 * "Moved PlannrAI to 15:00 on Saturday." "No, later on Saturday": what that says about the place,
 * counted from where the block is now, and which places were turned down before.
 */

export interface Elsewhere {
    way?: 'later' | 'earlier';
    /** "a bit": about half an hour */
    gentle?: boolean;
    /** "an hour later", in minutes */
    shift?: number;
    /** The day they named. Without one it stays on the day it is on. */
    date?: string;
    part?: DayPart;
    /** "not Saturday" */
    notOn?: string[];
}

export const LATER = /\blater\b/i;
export const EARLIER = /\b(?:earlier|sooner)\b/i;
const GENTLE = /\b(?:bit|little|slightly|somewhat)\b/i;
const NO = /^\W*(?:no|nah|nope|not that)\b/i;
/** Words that change nothing about it. With any other word there is more to understand than this. */
const PLAIN = new Set(`no nah nope hm hmm um oh ok okay actually wait sorry but and please pls thanks then instead just can could would you we i it its it's that this is be make move put push bring shift do have
    want wanted need meant mean rather prefer maybe perhaps what about how to for on in at the a an by of same day time somewhere something still much even go let let's lets
    bit little slightly somewhat later earlier sooner half hour hours hr hrs h minute minutes min mins m one two three though tho
    morning afternoon evening night`.split(/\s+/));

const DAY = `(?:(?:${DAY_WORDS})|\\d{1,2}(?:st|nd|rd|th)?(?: of)? [a-z]{3,9})`;
const LEAD = String.raw`^\W*(?:(?:no|nah|nope|hm+|ok|okay|actually|wait|sorry|but|please|and)[\s,.!]+)*`;
const END = String.raw`(?:[\s,]+(?:please|pls|though|tho|then|either))*[\s.!]*$`;
const NOT_THEN = [
    new RegExp(`${LEAD}(?:not|(?:any(?:thing| ?time| day)|every day) (?:but|except)|except|(?:i |we )?(?:can['’]?t|cannot|won['’]?t)(?: (?:do|make))?(?: it)?)(?: on)? (${DAY}(?:(?: or | and |, )${DAY})*)${END}`, 'i'),
    new RegExp(`${LEAD}(${DAY}) (?:does ?n['’]?t work|won['’]?t work|is no good|is ?n['’]?t (?:good|possible)|is (?:bad|full|out))(?: for me)?${END}`, 'i'),
];

/** Null when it says anything else, or when "later" on its own may be about something else. */
export function readElsewhere(typed: string, title: string, clock: Clock): Elsewhere | null {
    const text = inFull(typed).trim();
    if (asksAdvice(text) || findDates(text, clock.today).some(d => !d.date)) return null;
    const ahead = (part: string) => daysSaid(part, clock).flatMap(d => {
        const date = d.dates.find(x => x >= clock.today);
        return date ? [date === clock.today ? clock.calendarDate : date] : [];
    });

    const refused = NOT_THEN.map(pattern => text.match(pattern)?.[1]).find(Boolean);
    if (refused) return partsSaid(refused).length === 0 && ahead(refused).length > 0 ? { notOn: ahead(refused) } : null;

    const later = LATER.test(text);
    if (later === EARLIER.test(text) || findTimes(text).length > 0) return null;
    const blank = findDates(text, clock.today).reduceRight((rest, d) => `${rest.slice(0, d.index)} ${rest.slice(d.index + d.length)}`, text)
        .replace(new RegExp(`\\b(?:day after tomorrow|${DAY_WORDS})\\b`, 'gi'), ' ');
    const names = toWords(title);
    if (toWords(blank).some(w => !/^\d+$/.test(w) && !PLAIN.has(w.replace(/’/g, "'")) && !names.some(n => sameWord(w, n)))) return null;
    // "a day later" is another day, "the one later" another block
    if (/\b(?:an?|one|two|three|\d+) days?\b|\bthe one\b/i.test(blank)) return null;

    const days = ahead(text), parts = partsSaid(text);
    if (days.length > 1 || parts.length > 1) return null;
    const how: Elsewhere = { way: later ? 'later' : 'earlier', ...(days[0] ? { date: days[0] } : {}), ...(parts[0] ? { part: parts[0] } : {}) };
    const shift = parseDestination(text, clock, true)?.shift;
    if (shift !== undefined) return { ...how, shift: later ? Math.abs(shift) : -Math.abs(shift) };
    if (/\d|\b(?:hours?|hrs?|minutes?|mins?)\b/i.test(blank)) return null;
    if (GENTLE.test(text)) return { ...how, gentle: true };
    // "Later", or "maybe later", can mean the question itself
    return !later || how.date || how.part || NO.test(text) || /\b(?:that|same) day\b/i.test(text) ? how : null;
}

/** Longer than this is a day or a part of it that they ruled out, and not a place. */
const WIDE = 300;

/**
 * Where this block went or could have gone in this conversation: none of it is offered again.
 * A day they ruled out counts until they name that day themselves.
 */
export async function turnedDown(env: CoachEnv, blockId: string, named?: string): Promise<Range[]> {
    const { data, error } = await env.supabase.from('coach_messages').select('options, patch_applied')
        .eq('conversation_id', env.conversation.id).eq('user_id', env.userId).eq('role', 'assistant');
    if (error) {
        console.error('[Coach] Could not read what was turned down:', error.message);
        return [];
    }
    const range = (date: string, start: string, end: string): Range => ({ date, start: minutesOf(start), end: minutesOf(end) > minutesOf(start) ? minutesOf(end) : 1440 });
    const all = (data || []).flatMap(({ options, patch_applied }: any): Range[] => {
        const went = (patch_applied?.changes || []).filter((c: any) => c.block_id === blockId && c.kind === 'moved' && c.to)
            .map((c: any) => range(c.to.date, c.to.start, c.to.end));
        const button = (options || []).find((o: any) => o.another)?.another;
        const offers = (options || []).filter((o: any) => o.ledger?.ops?.length);
        const offered = offers.length === 1 ? targetsOf(offers[0]).filter(t => t.id === blockId).map(t => range(t.date, t.start, t.end)) : [];
        return [...went, ...offered, ...(button?.request?.block_id === blockId ? button.not || [] : [])];
    });
    const once = new Map([...all, ...ruledOut(env.conversation, blockId)].map(r => [`${r.date} ${r.start} ${r.end}`, r]));
    return [...once.values()].filter(r => r.date !== named || r.end - r.start < WIDE);
}
