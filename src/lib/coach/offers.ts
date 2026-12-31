import type { SupabaseClient } from '@supabase/supabase-js';
import { loadCalendarDays, nearestFree, whatIsAt } from './free-time';
import { hhmm, lengthOf, minutesOf, timeAndDay, whenLabel } from './wording';
import { toHHMM } from '@/lib/calendar/travel';

/** A place this close to the time they asked for is taken at once. Further away it is offered. */
export const CLOSE_BY = 60;
/** Options are offered against the calendar as it was. This is long enough to decide, short enough to stay true. */
export const OFFER_LIFETIME_MS = 60 * 60 * 1000;

/** The calendar an option was made for, stored with it. */
interface OfferState {
    blocks: Array<{ id: string; title: string; date: string; start_time: string; end_time?: string; status?: string }>;
    /** Whether the time was empty. If it never was, finding something there later proves nothing. */
    free: boolean;
}

const opsOf = (option: any): any[] => option?.ledger?.ops || [];
const idOf = (op: any): string | undefined => op.block_id || op.event_id;
const targetOf = (op: any) => {
    const type = op.type || op.op || '';
    const d = op.data || op.payload || op.event || op;
    if (type.startsWith('move')) return { id: idOf(op), date: op.new_date || op.date, start: op.new_start || op.to_start, end: op.new_end || op.to_end };
    if (type.startsWith('create_block') || type === 'create' || type === 'create_event') return { id: undefined, date: d.date, start: d.start_time, end: d.end_time };
    return null;
};
export const targetsOf = (option: any) =>
    opsOf(option).map(targetOf).filter((t): t is NonNullable<typeof t> => !!(t?.date && t.start && t.end));
const minutesRange = (t: { start: string; end: string }) => {
    const start = minutesOf(t.start);
    return [start, start + lengthOf(t.start, t.end)] as const;
};

async function readBlocks(supabase: SupabaseClient, userId: string, ids: string[]) {
    if (ids.length === 0) return [];
    const { data, error } = await supabase
        .from('schedule_blocks').select('id, title, date, start_time, end_time, status').eq('user_id', userId).in('id', ids);
    if (error) throw new Error(`Could not read the calendar: ${error.message}`);
    return data || [];
}

/** Adds to each option the state of the calendar it relies on. */
export async function withOfferState(supabase: SupabaseClient, userId: string, options: any[]): Promise<any[]> {
    try {
        const ids = [...new Set(options.flatMap(opsOf).map(idOf).filter(Boolean))] as string[];
        const dates = [...new Set(options.flatMap(targetsOf).map(t => t.date))];
        const [blocks, calendar] = await Promise.all([
            readBlocks(supabase, userId, ids),
            loadCalendarDays(supabase, userId, dates),
        ]);
        return options.map(option => {
            const own = opsOf(option).map(idOf).filter(Boolean) as string[];
            const offered: OfferState = {
                blocks: blocks.filter(b => own.includes(b.id)).map(({ id, title, date, start_time, end_time, status }) => ({ id, title, date, start_time, end_time, status })),
                free: targetsOf(option).every(t => !whatIsAt(calendar, t.date, ...minutesRange(t), own)),
            };
            return { ...option, offered };
        });
    } catch (e: any) {
        // Without it the option still works, only without the "has it changed?" check
        console.error('[Coach] Could not record what the options rely on:', e.message);
        return options;
    }
}

export type OfferCheck =
    | { ok: true }
    | { ok: false; reason: 'used' | 'expired' | 'changed'; say: string }
    /** Someone else has the time now. `option` is the nearest one, when there is one. */
    | { ok: false; reason: 'taken'; say: string; option: any | null; /** It is within an hour: taken at once, with these words */ soPut?: string };

/** Is what Donna offered still true? */
export async function checkOffer(
    supabase: SupabaseClient, userId: string,
    message: { created_at: string; selected_option_id?: string | null }, option: any,
    /** `today` is the coach's day, for the wording. `date` and `time` are the clock's: until 06:00 those differ. */
    now: { today: string; date: string; time: string }
): Promise<OfferCheck> {
    const again: string = option.again || "Ask me again and I'll check.";
    if (message.selected_option_id) {
        return { ok: false, reason: 'used', say: "You've already picked one of those." };
    }
    if (Date.now() - new Date(message.created_at).getTime() > OFFER_LIFETIME_MS) {
        return { ok: false, reason: 'expired', say: `Those times are over an hour old. ${again}` };
    }
    const offered: OfferState | undefined = option.offered;
    if (!offered) return { ok: true };

    const current = await readBlocks(supabase, userId, offered.blocks.map(b => b.id));
    for (const was of offered.blocks) {
        const is = current.find(b => b.id === was.id);
        if (!is) return { ok: false, reason: 'changed', say: `${was.title} isn't on your calendar any more.${option.again ? ` ${again}` : ''}` };
        if (is.date !== was.date || hhmm(is.start_time) !== hhmm(was.start_time)) {
            return { ok: false, reason: 'changed', say: `${was.title} has moved since I offered that. ${again}` };
        }
        // Moving something that is finished or called off by now would put it on the calendar again
        if (was.status && is.status !== was.status && ['done', 'partial', 'skipped', 'cancelled'].includes(is.status)) {
            const how = is.status === 'done' ? 'done' : is.status === 'partial' ? 'partly done' : is.status;
            return { ok: false, reason: 'changed', say: `${was.title} has been marked as ${how} since I offered that. ${again}` };
        }
        if (was.end_time && hhmm(is.end_time) !== hhmm(was.end_time)) {
            return { ok: false, reason: 'changed', say: `${was.title} has a different length now. ${again}` };
        }
    }

    const { back } = option;
    if (back) {
        const own = opsOf(option).map(idOf).filter(Boolean) as string[];
        const clash = whatIsAt(await loadCalendarDays(supabase, userId, [back.date]), back.date, ...minutesRange(back), own);
        if (clash) return { ok: false, reason: 'changed', say: `${clash.title || 'Something'} is at ${hhmm(clash.start_time)} now, so ${back.title} can't go back there.` };
    }

    const targets = targetsOf(option);
    const gone = targets.find(t => t.date < now.date || (t.date === now.date && hhmm(t.start) < now.time));
    if (gone) return { ok: false, reason: 'expired', say: `${hhmm(gone.start)} has already gone. ${again}` };
    if (!offered.free || targets.length === 0) return { ok: true };
    const calendar = await loadCalendarDays(supabase, userId, [...new Set(targets.map(t => t.date))]);
    const own = opsOf(option).map(idOf).filter(Boolean) as string[];
    const clash = targets.map(t => ({ t, block: whatIsAt(calendar, t.date, ...minutesRange(t), own) })).find(c => c.block);
    if (!clash) return { ok: true };

    const { t, block } = clash;
    const taken = `${block.title || 'Something'} is at ${hhmm(block.start_time)} now`;
    if (targets.length > 1) return { ok: false, reason: 'taken', say: `${taken}, so that no longer fits. ${again}`, option: null };

    const [start, end] = minutesRange(t);
    const free = nearestFree(calendar, t.date, end - start, start,
        { ignore: own, notBefore: t.date === now.date ? minutesOf(now.time) : 0 });
    if (free === null) return { ok: false, reason: 'taken', say: `${taken}, and nothing else is free that day.`, option: null };

    const newStart = toHHMM(free);
    const newEnd = toHHMM(free + end - start);
    const moved = opsOf(option).map(op => (targetOf(op) ? retime(op, newStart, newEnd) : op));
    const title = whenLabel(t.date, newStart, now.today);
    const [op] = opsOf(option), name = offered.blocks.find(b => b.id === t.id)?.title ?? op.title ?? op.data?.title;
    const isWhereItIs = offered.blocks.some(b => b.id === t.id && b.date === t.date && hhmm(b.start_time) === newStart);
    const near = opsOf(option).length === 1 && name && !isWhereItIs && Math.abs(free - start) <= CLOSE_BY;
    return {
        ...(near ? { soPut: `${taken}, so I put ${name.trim()} at ${t.date === now.today ? newStart : timeAndDay(t.date, newStart, now.today)}.` } : {}),
        ok: false, reason: 'taken',
        say: `${taken}. ${newStart} is free, want that?`,
        option: { ...option, id: 'opt_1', title, description: undefined, recommended: true, ledger: { ...option.ledger, ops: moved } },
    };
}

function retime(op: any, start: string, end: string) {
    const type = op.type || op.op || '';
    if (type.startsWith('move')) {
        return 'new_start' in op ? { ...op, new_start: start, new_end: end } : { ...op, to_start: start, to_end: end };
    }
    const key = ['data', 'payload', 'event'].find(k => op[k]);
    const times = { start_time: start, end_time: end };
    return key ? { ...op, [key]: { ...op[key], ...times } } : { ...op, ...times };
}
