import { resolveDaySettings, type Meal } from '@/lib/calendar/day-settings';
import { toHHMM } from '@/lib/calendar/travel';
import { act, say, type CoachEnv, type Outcome } from './act';
import { normalizePatchForService } from './apply-patch';
import { hasEnded, isDestinationAt, isImmutableTarget, shiftDate, toWords } from './block-resolver';
import { getBusyWindows } from './busy-window';
import { splitClauses } from './clauses';
import {
    afterOps, brokenRule, daysFor, findInstead, findOpen, findPlace, loadWeek, untilSunday, type Asked, type Range, type Search, type Spot, type Week,
    minutesIn,
} from './core-rules';
import { DAY_PARTS, partOf, type Destination } from './destination';
import { EARLIER, LATER, turnedDown, type Elsewhere } from './elsewhere';
import { roomyFirst, whatIsAt, type Room } from './free-time';
import { importanceLabel, importanceOf } from '@/lib/goals/importance';
import { decideNextStep, type Question } from './next-step';
import { proposeOtherwise } from './no-place';
import { CLOSE_BY } from './offers';
import { blocksIn } from './facts';
import { held } from './held';
import { notThen, skipsItsDay, wantsLater } from './not-then';
import type { CoachRequest } from './pending';
import { describeImmutableBlock, describeWhichBlock } from './response-generator';
import { mayMeanNew, names, secondOne } from './second-one';
import { suggestImprovement } from './suggestions';
import { undoCoachChange } from './undo';
import { asksForLater } from './understand';
import { capital, dayName, describeApplied, hhmm, howLong, lengthOf, minutesOf, nameIs, timeAndDay, whenLabel } from './wording';
import { daysSaid, namedIn, partsSaid, sameTitle, saidThatDay } from './which';

/**
 * Does what was asked, one thing after the other, each on the calendar as the one before left it.
 * Everything is worked out first and then written together, so there is one Undo.
 */

type Step =
    | {
        kind: 'do'; ops: any[]; asked: Asked; block?: any; /** The words could also mean a new one */ orNew?: boolean; another?: Another;
        /** Said instead of "Moved Gym to 18:45.": "Dinner's at 18:00, so I put Gym at 18:45." */
        words?: string;
        /** Only the reason, for when several things are done at once */
        why?: string;
        /** A new block at a place she found: "Another time" goes on from there */
        found?: Spot;
    }
    | { kind: 'ask'; content: string; question: Question; options?: any[]; request: CoachRequest | null }
    | { kind: 'say'; content: string }
    /** Nothing to do: it is there already. "Another time" is under it. */
    | { kind: 'there'; content: string; block: any; another: Another };

/** What "Another time" needs to go on where it was. Kept with its button. */
export interface Another {
    request: CoachRequest;
    /** Where it was and what was offered */
    not: Range[];
    /** The place it is moved from. Not set when nothing was done yet. */
    was?: { date: string; start_time: string; end_time: string; status: string };
    spot: { date: string; start: number };
    /** Undoes what was done, when the button is on another message than the change */
    token?: string;
}

const LOOK_AHEAD = 14;
const nameOf = (b: any): string => (b?.title || b?.context || 'that').trim();
const at = (date: string, start: number, minutes: number) => ({ new_date: date, new_start: toHHMM(start), new_end: toHHMM(Math.min(start + minutes, 1439)) });
const moveOp = (block: any, date: string, start: number, minutes: number) => ({ type: 'move_block', block_id: block.id, title: nameOf(block), ...at(date, start, minutes) });
const removeOp = (block: any) => ({ type: 'delete_block', block_id: block.id, title: nameOf(block) });
const rangeOf = (b: any): Range => ({ date: b.date, start: minutesOf(b.start_time), end: minutesOf(b.start_time) + minutesIn(b) });
/** "today", "on Friday" */
const onDay = (env: CoachEnv, date: string) => dayName(date, env.today).replace(/^(?=[A-Z])/, 'on ');
const doIt = (ops: any[], asked: Asked, title = 'Do it') => ({ id: 'opt_1', title, impact: '', plan: true, recommended: true, ledger: { ops, asked } });
const anotherButton = (another: Another) => ({ id: 'another', title: 'Another time', impact: '', another, ledger: { ops: [] } });
/** Under "I've left Gym where it is.": the same as "Another time", with nothing done yet. */
export const moveIt = (block: any, /** They said that it can't be on its day */ notThatDay: boolean) => ({
    id: 'move', title: 'Move it', impact: '', move: true, ledger: { ops: [] },
    another: { request: { kind: 'move', text: '', block_id: block.id, may_mean_new: false }, not: [notThatDay ? { date: block.date, start: 0, end: 1440 } : rangeOf(block)], spot: { date: block.date, start: minutesOf(block.start_time) } } as Another,
});
const timeButton = (env: CoachEnv, spot: { date: string; start: number }, ops: any[], asked: Asked) => {
    const title = whenLabel(spot.date, toHHMM(spot.start), env.today);
    return { id: 'opt_1', title, impact: title, recommended: true, ledger: { ops, asked } };
};

async function loadFor(env: CoachEnv, requests: CoachRequest[], blocks: any[]): Promise<Week> {
    const dates = [
        ...Array.from({ length: LOOK_AHEAD + 2 }, (_, i) => shiftDate(env.today, i - 1)), env.calendarDate,
        ...blocks.map(b => b.date), ...requests.flatMap(r => r.destination?.date ?? []),
    ];
    return loadWeek(env.supabase, env.userId, dates, { date: env.calendarDate, time: env.time });
}

/** The blocks these requests are about, as they are now. */
async function blocksOf(env: CoachEnv, requests: CoachRequest[]): Promise<any[]> {
    const ids = [...new Set(requests.flatMap(r => [r.block_id, r.with_id, ...(r.candidates || [])]).filter(Boolean))] as string[];
    if (ids.length === 0) return [];
    const { data, error } = await env.supabase.from('schedule_blocks').select('*').eq('user_id', env.userId).in('id', ids);
    if (error) throw new Error(`Could not read the calendar: ${error.message}`);
    return data || [];
}

const lost = (requests: CoachRequest[], blocks: any[]) => requests.some(r => r.block_id && !blocks.some(b => b.id === r.block_id));

/** One request, as far as it can go: does it, or asks the one thing that is missing. */
export async function advance(env: CoachEnv, request: CoachRequest, asked: Question[]): Promise<Outcome> {
    return carryOut(env, [request], asked);
}

const namesOther = (part: string, block: any, all: any[]) => namedIn(part, all).some(b => !sameTitle(b, block));

interface Besides {
    /** Goals, tasks and the like, done together with it */
    more?: any[];
    /** They did not quite ask for it: says what she would do, and asks */
    check?: (ops: any[]) => string;
}

export async function carryOut(env: CoachEnv, wanted: CoachRequest[], asked: Question[] = [], { more = [], check }: Besides = {}): Promise<Outcome> {
    const off = await blocksOf(env, wanted.filter(r => r.kind === 'cancel' && wantsLater(r.text)));
    const others = off.length > 0 ? [...blocksIn(await env.context()), ...((await env.context()).goals || [])] : [];
    // Whoever read it as taking it off: nothing comes off that they want at another time
    const meant = wanted.map((r): CoachRequest => {
        const block = r.kind === 'cancel' && off.find(b => b.id === r.block_id || r.candidates?.includes(b.id));
        return block && wantsLater(r.text, part => namesOther(part, block, others)) ? { ...r, kind: 'move', destination: held(null, block, r.text, env).destination, may_mean_new: false } : r;
    });
    const requests = await Promise.all(meant.map(async r => (r.kind === 'move' && r.block_id
        ? { ...r, not: [...(r.not || []), ...await turnedDown(env, r.block_id, r.destination?.date)] } : r)));
    const blocks = await blocksOf(env, requests);
    if (lost(requests, blocks) && requests.length === 1) return say("I can't find that on your calendar any more.");
    const week = await loadFor(env, requests, blocks);
    const first = (content: string, ops: any[], may: Asked): Outcome =>
        ({ content, mode: 'propose', options: [doIt(ops, may)], pending: { request: null, asked: [...asked, 'confirm'] } });
    if (requests.length === 1 && more.length === 0) {
        const step = await work(env, week, requests[0], blocks, asked);
        return check && step.kind === 'do' ? first(check(step.ops), step.ops, step.asked) : finish(env, step, asked);
    }

    // "Gym to 8 and reading to 5", when each is where the other one goes
    const told = requests.filter(r => r.block_id && (r.kind === 'cancel' || (r.kind === 'move' && r.destination?.times))).map(r => r.block_id!);
    let tried = await inTurn(env, week, requests, blocks, asked, told);
    if (tried.left.length > 0) tried = await inTurn(env, week, requests, blocks, asked, []);
    const { may, left, whys } = tried;
    const ops = [...tried.ops, ...more];
    const open = left.find((s): s is Extract<Step, { kind: 'ask' }> => s.kind === 'ask');
    const rest = left.map(s => s.content).join(' ');
    if (ops.length === 0) {
        return open ? { content: rest, mode: open.options?.length ? 'propose' : 'ask', options: open.options, pending: { request: open.request, asked: [...asked, open.question] } } : say(rest);
    }
    if (check) return first(`${left.length ? `${rest} ` : ''}${check(ops)}`, ops, may);
    const outcome = await act(env, ops, { asked: may });
    if (outcome.mode !== 'executed') return outcome;
    if (whys.length > 0) outcome.content = `${outcome.content} ${whys.join(' ')}`;
    if (left.length === 0) return outcome;
    return {
        ...outcome, content: `${outcome.content} ${rest}`, options: open?.options ?? null,
        pending: open ? { request: open.request, asked: [...asked, open.question] } : null,
    };
}

async function inTurn(env: CoachEnv, week: Week, requests: CoachRequest[], blocks: any[], asked: Question[], lifted: string[]) {
    let rows = week.calendar.blocks;
    const waiting = new Set(lifted);
    const ops: any[] = [], left: Array<Exclude<Step, { kind: 'do' }>> = [], whys: string[] = [];
    const may: Required<Pick<Asked, 'blocks' | 'dates'>> & Asked = { blocks: [], dates: [] };
    for (const request of requests) {
        const now: Week = { ...week, calendar: { ...week.calendar, blocks: rows.filter(b => b.id === request.block_id || !waiting.has(b.id)) } };
        const step = await work(env, now, request, blocks.map(b => rows.find(r => r.id === b.id) ?? b), asked);
        if (request.block_id) waiting.delete(request.block_id);
        if (step.kind !== 'do') { left.push(step); continue; }
        ops.push(...step.ops);
        if (step.why) whys.push(step.why);
        rows = afterOps(rows, normalizePatchForService({ operations: step.ops }).ops);
        may.blocks.push(...(step.asked.blocks || []));
        may.dates.push(...(step.asked.dates || []));
        may.time ||= step.asked.time;
        may.length ||= step.asked.length;
    }
    return { ops, may, left, whys };
}

async function finish(env: CoachEnv, step: Step, asked: Question[], quiet = false): Promise<Outcome> {
    if (step.kind === 'say') return say(step.content);
    if (step.kind === 'ask') {
        return { content: step.content, options: step.options, mode: step.options?.length ? 'propose' : 'ask', pending: { request: step.request, asked: [...asked, step.question] } };
    }
    if (step.kind === 'there') return { ...say(step.content), options: [anotherButton(step.another)] };
    const outcome = await act(env, step.ops, { asked: step.asked });
    if (outcome.mode !== 'executed') return outcome;
    if (step.words) outcome.content = outcome.content.replace(describeApplied(outcome.applied!.changes, env.today), step.words);
    const made = step.found && outcome.applied!.changes.find(c => c.kind === 'added')?.block_id;
    if (made) {
        const { date, start } = step.found!;
        return { ...outcome, options: [anotherButton({ request: { kind: 'move', text: '', block_id: made, may_mean_new: false }, not: [rangeOfSpot(step.found!)], spot: { date, start } })] };
    }
    if (!step.block) return outcome;
    const buttons = [...(step.another ? [anotherButton(step.another)] : []), ...((step.orNew && secondOne(step.block, outcome.applied!.changes)) || [])];
    const options = buttons.length > 0 ? buttons : null;
    const suggestion = quiet ? null : await suggestImprovement(env, step.block, outcome.applied!.changes);
    return {
        ...outcome, options,
        ...(suggestion ? { content: `${outcome.content} ${suggestion.say}`, options: null, pending: { request: null, asked: [], suggestion: suggestion.offer } } : {}),
    };
}

// ── One thing ───────────────────────────────────────────────────────────────

async function work(env: CoachEnv, week: Week, request: CoachRequest, blocks: any[], asked: Question[]): Promise<Step> {
    if (request.kind === 'add') return add(env, week, request);
    const block = blocks.find(b => b.id === request.block_id);
    if (!block) {
        if (request.block_id) return { kind: 'say', content: "I can't find that on your calendar any more." };
        const candidates = (request.candidates || []).flatMap(id => blocks.find(b => b.id === id) ?? []);
        const next = decideNextStep({
            target: 'unclear', destination: request.destination ? 'given' : 'missing', slot: 'not_needed',
            unasked: false, destructive: true,
        }, asked);
        if (next.step === 'ask') return { kind: 'ask', content: describeWhichBlock(candidates, env.today), question: next.question, request };
        // Asked once already: the likeliest one, and she says which. There is Undo, and taking off is asked first.
        const [likely] = [...candidates].sort((a, b) => Number(hasEnded(a, env)) - Number(hasEnded(b, env)) || `${a.date} ${a.start_time}`.localeCompare(`${b.date} ${b.start_time}`));
        if (likely && request.kind === 'move' && !isImmutableTarget(likely)) return work(env, week, { ...request, block_id: likely.id, candidates: undefined }, blocks, asked);
        if (likely && request.kind === 'cancel' && !isImmutableTarget(likely)) {
            return { kind: 'ask', content: `Take ${nameOf(likely)} at ${timeAndDay(likely.date, likely.start_time, env.today)} off?`, question: 'confirm', options: [doIt([removeOp(likely)], { blocks: [likely.id] })], request: { ...request, block_id: likely.id, candidates: undefined } };
        }
        return { kind: 'say', content: "I still can't tell which one you mean, so I haven't changed anything." };
    }
    if (isImmutableTarget(block)) return { kind: 'say', content: describeImmutableBlock(block, undefined, request.kind) };
    const named: Asked = { blocks: [block.id] };
    switch (request.kind) {
        case 'move': return move(env, week, request, block);
        case 'done': return { kind: 'do', ops: [{ type: 'update_block', block_id: block.id, title: nameOf(block), changes: { status: 'done' } }], asked: named };
        case 'cancel': {
            const ops = [removeOp(block)];
            if (!hasEnded(block, env) && block.status !== 'done') return { kind: 'do', ops, asked: named };
            // What is over is a record of the day
            return {
                kind: 'ask', content: `${nameOf(block)} ${dayName(block.date, env.today)} at ${hhmm(block.start_time)} is ${block.status === 'done' ? 'done' : 'over'} already. Take it off anyway?`,
                question: 'confirm', options: [doIt(ops, named)], request: null,
            };
        }
        case 'replace': return replace(env, week, request, block, blocks.find(b => b.id === request.with_id));
        case 'swap': return swap(env, week, block, blocks.find(b => b.id === request.with_id));
    }
}

/** Where the user said it goes. `exact`: at that very time. Otherwise somewhere between two times on a day. */
type Aim =
    | { exact: true; date: string; start: number }
    | { exact: false; date: string; from: number; until: number; around: number; room?: Room }
    | { missing: string };

const past = (env: CoachEnv, date: string) => (date < env.calendarDate ? 1441 : date === env.calendarDate ? minutesOf(env.time) : 0);

async function aimOf(env: CoachEnv, week: Week, wanted: Destination, minutes: number, block: any | null): Promise<Aim> {
    const { calendar } = week;
    let date = wanted.date ?? (block?.date && block.date >= env.calendarDate ? block.date : env.calendarDate);
    if (wanted.near) {
        const beside = await findNear(env, week, date, wanted.near);
        if (!beside) return { missing: `${wanted.near.side} ${wanted.near.name}` };
        const room = wanted.near.close ? { room: 'none' as const } : {};
        return wanted.near.side === 'after'
            ? { exact: false, date, from: beside.end, until: 1440, around: beside.end, ...room }
            : { exact: false, date, from: 0, until: beside.start, around: beside.start - minutes, ...room };
    }
    if (wanted.shift !== undefined && block) {
        date = wanted.date ?? block.date;
        const start = minutesOf(block.start_time) + wanted.shift;
        if (start < 0 || start >= 1440) return { exact: true, date: shiftDate(date, start < 0 ? -1 : 1), start: (start + 1440) % 1440 };
        return { exact: true, date, start };
    }
    if (wanted.times) {
        const readings = wanted.times.map(minutesOf);
        const choose = () => {
            const ahead = readings.filter(t => t >= past(env, date));
            // A bare "6" is the evening one unless the user is up by then
            return ahead.find(t => t >= calendar.dayStart && t < calendar.dayEnd) ?? ahead[0];
        };
        let time = choose();
        // With no day given, a time that has gone by means tomorrow
        if (time === undefined && !wanted.date) { date = shiftDate(date, 1); time = choose(); }
        const start = time ?? readings.at(-1)!;
        if (wanted.bound === 'after') return { exact: false, date, from: start, until: 1440, around: start };
        if (wanted.bound === 'before') return { exact: false, date, from: 0, until: start, around: start - minutes };
        return { exact: true, date, start };
    }
    if (wanted.part) {
        const [from, until] = DAY_PARTS[wanted.part];
        if (!wanted.date && past(env, date) + minutes > until) date = shiftDate(date, 1);
        const usual = block ? minutesOf(block.start_time) : -1;
        return { exact: false, date, from, until, around: usual >= from && usual < until ? usual : { morning: 540, afternoon: 840, evening: 1080 }[wanted.part] };
    }
    return { exact: false, date, from: 0, until: 1440, around: block ? minutesOf(block.start_time) : Math.max(600, past(env, date)) };
}

/** What they cannot do: "I'll miss studying tomorrow morning" keeps the morning free of it, "missing it today" the day. */
function offLimits(text: string, block: any, env: CoachEnv): Range[] {
    const refused = notThen(text);
    const isItsDay = (part: string) => daysSaid(part, env).some(d => d.dates.includes(block.date) && !isDestinationAt(part, d.index));
    if (skipsItsDay(text, isItsDay)) return [{ date: block.date, start: 0, end: 1440 }];
    if (/\b(?:another|(?:a |some )(?:different|other)) day\b/i.test(text)
        || (block.date === env.today && /\bnot (?:today|tonight)\b/i.test(text))) return [{ date: block.date, start: 0, end: 1440 }];
    return (refused.length > 0 ? refused : splitClauses(text).map(c => c.text).filter(part => /\b(?:not|busy|(?:be|am|i['’]?m) (?:out|away|gone))\b/i.test(part))).flatMap(part => {
        const [of] = partsSaid(part), theDay = daysSaid(part, env).some(d => d.dates.includes(block.date));
        // "Not happening tonight": this afternoon is not what they mean either
        if (of && !(theDay && /\b(?:tonight|today|aaj)\b/i.test(part))) return [{ date: block.date, start: DAY_PARTS[of][0], end: DAY_PARTS[of][1] }];
        return theDay ? [{ date: block.date, start: 0, end: 1440 }] : [];
    });
}

async function move(env: CoachEnv, week: Week, request: CoachRequest, block: any): Promise<Step> {
    const name = nameOf(block), own = minutesIn(block), minutes = request.minutes ?? own;
    const { text } = request;
    let { destination } = request;
    const ahead = !hasEnded(block, env) && (block.status || 'planned') === 'planned';
    const orNew = request.may_mean_new ?? mayMeanNew(text, name);
    // A time they gave for the block itself is not a meeting
    const busy = getBusyWindows(text, block, env.today).filter(w => !destination?.times?.includes(w.start_time))
        .map(w => ({ date: w.date, start: minutesOf(w.start_time), end: minutesOf(w.end_time), holds: true }));
    const not = [...(ahead ? [rangeOf(block)] : []), ...busy, ...offLimits(text, block, env), ...(request.not || [])];
    const named: Asked = { blocks: [block.id], ...(request.minutes ? { length: true } : {}) };
    // "Some other evening": not this one
    if (destination && Object.keys(destination).join() === 'part' && not.some(r => r.date === block.date && r.start === 0 && r.end === 1440)) destination = null;

    // A day of another week that they did not write is no place, wherever it was read
    const thisWeek = daysFor(block, week.now).at(-1)!, isSaid = (date: string) => date <= thisWeek || !text || saidThatDay(text, date, block, env);
    if (destination?.date && !isSaid(destination.date)) {
        const { date: _, ...rest } = destination;
        destination = Object.keys(rest).length > 0 ? rest : null;
    }

    if (!destination && request.minutes) return resize(env, week, block, request.minutes, named);
    let search: Search = { days: daysFor(block, week.now), not };
    if (!destination && asksForLater(text) && ahead) search = { ...search, after: { date: block.date, start: minutesOf(block.start_time) } };

    let why = '';
    if (destination) {
        const aim = await aimOf(env, week, destination, minutes, block);
        if ('missing' in aim) why = `I can't find ${aim.missing.replace(/^(?:after|before) /, '')} that day.`;
        else if (aim.exact) {
            const { date, start } = aim;
            if (ahead && minutes === own && date === block.date && start === minutesOf(block.start_time)) return isThere(env, request, block, not);
            const said: Asked = { ...named, time: true, dates: [date] };
            const inTheWay = whatIsAt(week.calendar, date, start, start + minutes, [block.id]);
            const gone = start < past(env, date);
            if (!inTheWay && !gone && start + minutes <= 1440) return { kind: 'do', ops: [moveOp(block, date, start, minutes)], asked: said, block, orNew };
            why = gone ? `${toHHMM(start)} has already gone.` : inTheWay ? `${nameIs(nameOf(inTheWay))} at ${date === env.today ? hhmm(inTheWay.start_time) : timeAndDay(date, inTheWay.start_time, env.today)}.`
                : `${toHHMM(start)} is too late for ${howLong(minutes)}.`;
            const near = findOpen(week, block, minutes, { days: [date], around: start, not: request.not });
            if (near && Math.abs(near.start - start) <= CLOSE_BY && !(ahead && near.date === block.date && near.start === minutesOf(block.start_time))) {
                return { ...moved(env, request, block, near, { ...named, dates: [date] }, not, orNew), why, words: soPut(env, why, name, near, date) };
            }
            if (near) {
                return {
                    kind: 'ask', content: `${why} ${toHHMM(near.start)} is free, want that?`, question: 'taken', request: { ...request, block_id: block.id, may_mean_new: orNew },
                    options: [{ ...timeButton(env, near, [moveOp(block, date, near.start, minutes)], { ...named, dates: [date] }), ...(orNew ? { first: block } : {}) }],
                };
            }
            search.days = [...new Set([...untilSunday(date), ...search.days])];
        } else {
            // "Move it to tomorrow", and that is where it is
            if (ahead && !request.not?.length && !request.minutes && aim.date === block.date && Object.keys(destination).every(k => k === 'date' || k === 'part')
                && (!destination.part || partOf(block.start_time) === destination.part) && !LATER.test(text) && !EARLIER.test(text) && !offLimits(text, block, env).length) return isThere(env, request, block, not);
            // "Later on Saturday", with it on Saturday already
            const way = ahead && aim.date === block.date && Object.keys(destination).join() === 'date' ? (LATER.test(text) ? 'later' : EARLIER.test(text) ? 'earlier' : null) : null;
            const now = minutesOf(block.start_time);
            if (way === 'later') search = { ...search, after: { date: aim.date, start: now } };
            const spot = findOpen(week, block, minutes, { ...search, days: [aim.date], from: aim.from, until: way === 'earlier' ? now : aim.until, around: aim.around, room: aim.room });
            if (spot) return moved(env, request, block, spot, { ...named, dates: [aim.date] }, not, orNew);
            const part = destination.part ? ` ${destination.part === 'evening' && aim.date === env.today ? 'tonight' : `${onDay(env, aim.date) === 'today' ? 'this' : onDay(env, aim.date)} ${destination.part}`}` : ` ${onDay(env, aim.date)}`;
            why = `There's no room for ${name}${destination.near ? ` ${destination.near.side} ${destination.near.name}` : ''}${part}.`;
            if (way) why = `Nothing's free ${way} ${onDay(env, aim.date)}.`;
            search.days = [...new Set([...untilSunday(aim.date), ...search.days])];
        }
    }

    const spot = findPlace(week, block, minutes, search);
    if (!spot) return proposeOtherwise(env, week, request, block, minutes, not, why);
    if (!spot.instead && !why) return moved(env, request, block, spot, named, not, orNew);

    const place = timeAndDay(spot.date, toHHMM(spot.start), env.today);
    const ops = [...(spot.instead ? [removeOp(spot.instead)] : []), moveOp(block, spot.date, spot.start, minutes)];
    const may: Asked = { ...named, dates: [spot.date], ...(spot.instead ? { instead: spot.instead.id } : {}) };
    const another = anotherButton({ request: plain(request, block), not: [...not, rangeOfSpot(spot)], spot: { date: spot.date, start: spot.start } });
    if (!spot.instead) {
        return {
            kind: 'ask', content: `${why} ${toHHMM(spot.start)} ${onDay(env, spot.date)} is free, want that?`, question: 'when', request: plain(request, block),
            options: [timeButton(env, spot, ops, may), another],
        };
    }
    return {
        kind: 'ask', question: 'confirm', request: plain(request, block), options: [doIt(ops, may), another],
        content: `${why || 'No free time left this week.'} Put ${name} at ${place} instead of ${nameOf(spot.instead)}? ${comesOff(week, spot.instead)}`,
    };
}

const comesOff = (week: Week, block: any) => {
    const goal = week.goals.find(g => g.id === block.goal_id)!;
    return `${nameOf(block)} is ${importanceLabel(importanceOf(goal)).toLowerCase()} and comes off.`;
};
/** Said instead of moving it to where it is. */
const isThere = (env: CoachEnv, request: CoachRequest, block: any, not: Range[]): Step => ({
    kind: 'there', block, content: `${nameIs(nameOf(block))} already at ${timeAndDay(block.date, block.start_time, env.today)}.`,
    another: { request: plain(request, block), not: [...not.filter(r => r.date !== block.date || r.start !== minutesOf(block.start_time)), rangeOf(block)], spot: { date: block.date, start: minutesOf(block.start_time) } },
});
/** The same, with "Another time" as it was under the change that put it there. */
export async function alreadyThere(env: CoachEnv, blockId: string, option?: any, token: string | null = null): Promise<Outcome> {
    const [block] = await blocksOf(env, [{ kind: 'move', text: '', block_id: blockId }]);
    if (!block) return say("I can't find that on your calendar any more.");
    const outcome = await finish(env, isThere(env, { kind: 'move', text: '', block_id: blockId, may_mean_new: false }, block, []), []);
    return option?.another ? { ...outcome, options: [{ ...option, offered: undefined, another: { ...option.another, ...(token ? { token } : {}) } }] } : outcome;
}
/** "Dinner's at 18:00, so I put Gym at 18:45." */
const soPut = (env: CoachEnv, why: string, name: string, spot: Spot, date: string) =>
    `${why.replace(/\.$/, '')}, so I put ${name} at ${date === env.today ? toHHMM(spot.start) : timeAndDay(spot.date, toHHMM(spot.start), env.today)}.`;
const rangeOfSpot = (spot: Spot): Range => ({ date: spot.date, start: spot.start, end: spot.start + spot.minutes });
/** The request without the place, which had no room. */
const plain = (request: CoachRequest, block: any): CoachRequest => ({ ...request, block_id: block.id, candidates: undefined, destination: null });

function moved(env: CoachEnv, request: CoachRequest, block: any, spot: Spot, asked: Asked, not: Range[], orNew: boolean): Extract<Step, { kind: 'do' }> {
    const { date, start_time, end_time, status } = block;
    return {
        // Without a place of their own there was nothing a second one could be for
        kind: 'do', ops: [moveOp(block, spot.date, spot.start, spot.minutes)], asked, block, orNew: orNew && !!request.destination,
        another: {
            request: { ...request, block_id: block.id, candidates: undefined }, not: [...not, rangeOfSpot(spot)],
            was: { date, start_time, end_time, status: status || 'planned' }, spot: { date: spot.date, start: spot.start },
        },
    };
}

/** Longer or shorter, where it is. */
function resize(env: CoachEnv, week: Week, block: any, minutes: number, asked: Asked): Step {
    const start = minutesOf(block.start_time), name = nameOf(block);
    const to = (length: number) => [moveOp(block, block.date, start, length)];
    if (minutes === minutesIn(block)) return { kind: 'say', content: `${nameIs(name)} already ${howLong(minutes)} long.` };
    const next = whatIsAt(week.calendar, block.date, start, start + minutes, [block.id]);
    if (!next && start + minutes <= 1440) return { kind: 'do', ops: to(minutes), asked, block };
    const until = next ? minutesOf(next.start_time) - start : 1440 - start;
    const why = next ? `${nameIs(nameOf(next))} at ${hhmm(next.start_time)}.` : 'That runs past midnight.';
    if (until > minutesIn(block) && !whatIsAt(week.calendar, block.date, start, start + until, [block.id])) {
        return {
            kind: 'ask', content: `${why} ${name} can run until ${toHHMM(Math.min(start + until, 1439))}, want that?`, question: 'taken', request: null,
            options: [{ id: 'opt_1', title: `Until ${toHHMM(Math.min(start + until, 1439))}`, impact: '', recommended: true, ledger: { ops: to(until), asked } }],
        };
    }
    const spot = findOpen(week, block, minutes, { days: daysFor(block, week.now) });
    if (!spot) return { kind: 'say', content: `${why} There's no room for ${howLong(minutes)} of ${name} this week.` };
    if (spot.date === block.date && Math.abs(spot.start - start) <= CLOSE_BY) {
        return { ...moved(env, { kind: 'move', text: '', block_id: block.id, minutes, may_mean_new: false }, block, spot, asked, [rangeOf(block)], false), why, words: soPut(env, why, name, spot, block.date) };
    }
    return {
        kind: 'ask', content: `${why} ${capital(howLong(minutes))} ${minutes >= 60 && minutes < 120 ? 'fits' : 'fit'} at ${timeAndDay(spot.date, toHHMM(spot.start), env.today)}, want that?`, question: 'taken', request: null,
        options: [timeButton(env, spot, [moveOp(block, spot.date, spot.start, minutes)], asked)],
    };
}

const PEOPLE = /^(?:(?:my|your)\s+)?(friends?|cousins?|mom|mum|dad|parents|family|brother|sister|uncle|aunt|grandma|grandpa|grandparents)(?:['’]s)?(?:\s+(?:is\s+)?(?:visit\w*|com(?:es|ing)(?:\s+over)?|over|arriv\w*|here))?$/i;
/** "Friend visiting", as the AI calls it, is "Your friend's visit". Anything else has its own name. */
function visitOf(title: string): string {
    const who = title.trim().match(PEOPLE)?.[1].toLowerCase();
    return who ? `Your ${who}${who.endsWith('s') ? "'" : "'s"} visit` : title.trim();
}

async function add(env: CoachEnv, week: Week, request: CoachRequest): Promise<Step> {
    const title = request.title!, { destination } = request;
    const timed = destination && (destination.times || destination.part || destination.near);
    if (!timed && !request.leftToDonna) {
        return { kind: 'do', ops: [{ type: 'create_todo', data: { title, due_date: destination?.date } }], asked: {} };
    }
    const minutes = request.minutes ?? 60;
    const fresh = { title, goal_id: request.details?.goal_id as string | undefined };
    const create = (date: string, start: number) => [{
        type: 'create_block',
        data: { block_type: 'flex', ...request.details, title, date, start_time: toHHMM(start), end_time: toHHMM(Math.min(start + minutes, 1439)) },
    }];
    const there = (date: string, start: number) => week.calendar.blocks.find(b => b.date === date && minutesOf(b.start_time) === start
        && toWords(nameOf(b)).join(' ') === toWords(title).join(' ') && !['missed', 'skipped', 'cancelled'].includes(b.status));
    const isSame = (b: any) => toWords(nameOf(b)).join(' ') === toWords(title).join(' ') || (!!fresh.goal_id && b.goal_id === fresh.goal_id);
    /** At a place she found, with "Another time" under it. */
    const placed = (spot: Spot, asked: Asked): Step => ({
        kind: 'do', ops: create(spot.date, spot.start), asked, found: spot,
        ...(request.absent ? { words: `${title} wasn't on ${request.absent}, so I put it in at ${timeAndDay(spot.date, toHHMM(spot.start), env.today)}.` } : {}),
    });
    // "My friend is coming over tonight", "around 8": that message alone does not say what gets a place
    const what = names(title, request.text.split('\n').at(-1)!) ? null : visitOf(title);
    const free = (at: string) => (what ? `${what} fits at ${at}, want that?` : `${at} is free, want that?`);
    let days = untilSunday(env.calendarDate), why = '', around = Math.max(600, past(env, env.calendarDate));
    if (destination) {
        const aim = await aimOf(env, week, destination, minutes, null);
        if ('missing' in aim) why = `I can't find ${aim.missing.replace(/^(?:after|before) /, '')} that day.`;
        else if (aim.exact) {
            const { date, start } = aim;
            const same = there(date, start);
            if (same) return { kind: 'say', content: `${nameIs(nameOf(same))} already at ${timeAndDay(date, same.start_time, env.today)}.` };
            const inTheWay = whatIsAt(week.calendar, date, start, start + minutes);
            const gone = start < past(env, date);
            if (!inTheWay && !gone && start + minutes <= 1440) return { kind: 'do', ops: create(date, start), asked: { time: true, dates: [date] } };
            why = gone ? `${toHHMM(start)} has already gone.` : inTheWay ? `${nameIs(nameOf(inTheWay))} at ${date === env.today ? hhmm(inTheWay.start_time) : timeAndDay(date, inTheWay.start_time, env.today)}.`
                : `${toHHMM(start)} is too late for ${howLong(minutes)}.`;
            around = start;
            const near = findOpen(week, fresh, minutes, { days: [date], around });
            if (near && Math.abs(near.start - start) <= CLOSE_BY) {
                return { kind: 'do', ops: create(date, near.start), asked: { dates: [date] }, why, words: soPut(env, why, title, near, date), found: near };
            }
            if (near) {
                return {
                    kind: 'ask', content: `${why} ${free(toHHMM(near.start))}`, question: 'taken', request,
                    options: [timeButton(env, near, create(date, near.start), { dates: [date] })],
                };
            }
            days = untilSunday(date);
        } else {
            const spot = findOpen(week, fresh, minutes, { days: [aim.date], from: aim.from, until: aim.until, around: aim.around, room: aim.room });
            if (spot) return placed(spot, { dates: [aim.date] });
            why = `There's no room for ${title} ${destination.near ? `${destination.near.side} ${destination.near.name}` : onDay(env, aim.date)}.`;
            days = untilSunday(aim.date);
            around = Math.max(aim.around, 0);
        }
    }
    // A day that has one already comes after the days that have none
    const has = (date: string) => week.calendar.blocks.some(b => b.date === date && isSame(b) && !['missed', 'skipped', 'cancelled'].includes(b.status));
    const spot = findOpen(week, fresh, minutes, { days: request.absent ? days.filter(d => !has(d)) : days, around, not: request.not });
    if (!spot) return { kind: 'say', content: `${why || `There's no room for ${title} this week.`} ${why ? 'The rest of that week is full too, so I' : 'I'} haven't added it.` };
    if (!why || request.absent) return placed(spot, {});
    return {
        kind: 'ask', content: `${why} ${free(`${toHHMM(spot.start)} ${onDay(env, spot.date)}`)}`, question: 'when', request,
        options: [timeButton(env, spot, create(spot.date, spot.start), { dates: [spot.date] })],
    };
}

/** "Replace Reading with Gym" */
function replace(env: CoachEnv, week: Week, request: CoachRequest, out: any, given: any | undefined): Step {
    const others = week.calendar.blocks.filter(b => b.id !== out.id && !isImmutableTarget(b) && !hasEnded(b, env) && (b.status || 'planned') === 'planned');
    const words = toWords(request.title || '').join(' ');
    // The one of that name on the same day, or the first one ahead
    const same = given ? [given] : others.filter(b => words && toWords(nameOf(b)).join(' ') === words)
        .sort((a, b) => Number(b.date === out.date) - Number(a.date === out.date) || a.date.localeCompare(b.date));
    const into = same[0];
    if (into && isImmutableTarget(into)) return { kind: 'say', content: describeImmutableBlock(into, undefined, 'move') };
    const title = into ? nameOf(into) : request.title!;
    const start = minutesOf(out.start_time), room = minutesIn(out), full = into ? minutesIn(into) : room;
    const ignore = [out.id, into?.id].filter(Boolean) as string[];
    const put = (from: number, minutes: number) => [removeOp(out), into ? moveOp(into, out.date, from, minutes)
        : { type: 'create_block', data: { title, block_type: 'flex', date: out.date, start_time: toHHMM(from), end_time: toHHMM(Math.min(from + minutes, 1439)) } }];
    const asked: Asked = { blocks: ignore, time: true, dates: [out.date] };
    const inTheWay = whatIsAt(week.calendar, out.date, start, start + full, ignore);
    if (!inTheWay && start + full <= 1440) return { kind: 'do', ops: put(start, full), asked };

    // They asked for the swap, not for a shorter block
    const cost = `${howLong(room)} instead of ${howLong(full)}`;
    return {
        kind: 'ask', content: `${title} would only get ${cost} there${inTheWay ? `, because ${nameIs(nameOf(inTheWay))} at ${hhmm(inTheWay.start_time)}` : ''}. Still want it?`,
        question: 'confirm', request: null, options: [doIt(put(start, room), { ...asked, length: true })],
    };
}

/** Two that trade places, each as long as it was. */
function swap(env: CoachEnv, week: Week, a: any, b: any | undefined): Step {
    if (!b) return { kind: 'say', content: `What should ${nameOf(a)} trade places with?` };
    if (isImmutableTarget(b)) return { kind: 'say', content: describeImmutableBlock(b, undefined, 'move') };
    let [toA, toB] = [{ date: b.date, start: minutesOf(b.start_time) }, { date: a.date, start: minutesOf(a.start_time) }];
    // Right after each other: the second one follows on the first, whatever their lengths
    const [first, second] = [a, b].sort((x, y) => `${x.date} ${x.start_time}`.localeCompare(`${y.date} ${y.start_time}`));
    if (first.date === second.date && rangeOf(first).end === minutesOf(second.start_time)) {
        const start = minutesOf(first.start_time);
        const places = new Map([[second.id, start], [first.id, start + minutesIn(second)]]);
        [toA, toB] = [{ date: a.date, start: places.get(a.id)! }, { date: b.date, start: places.get(b.id)! }];
    }
    const ops = [moveOp(a, toA.date, toA.start, minutesIn(a)), moveOp(b, toB.date, toB.start, minutesIn(b))];
    const asked: Asked = { blocks: [a.id, b.id], time: true, dates: [a.date, b.date] };
    const broken = brokenRule(week, afterOps(week.calendar.blocks, normalizePatchForService({ operations: ops }).ops), asked);
    if (!broken) return { kind: 'do', ops, asked };
    if (broken.rule === 'gone by') return { kind: 'say', content: `${nameOf(hasEnded(a, env) ? a : b)} is over already, so I can't swap them.` };
    const other = broken.other && broken.other.id !== a.id && broken.other.id !== b.id ? `${nameIs(nameOf(broken.other))} at ${hhmm(broken.other.start_time)}, so ${nameOf(broken.block)} doesn't fit there` : "They don't fit in each other's place";
    return { kind: 'say', content: `${other}. I've left both where they are.` };
}

/** "after dinner": the block of that name that day, or the one closest to it in the user's meal times. */
async function findNear(env: CoachEnv, week: Week, date: string, near: NonNullable<Destination['near']>): Promise<{ start: number; end: number } | null> {
    const words = toWords(near.name);
    const onDate = week.calendar.blocks.filter(b => b.date === date);
    const block = onDate.find(b => b.id === near.id) ?? onDate.find(b => toWords(nameOf(b)).some(w => words.includes(w)));
    if (block) return rangeOf(block);
    const [{ data: profile }, { data: prefs }] = await Promise.all([
        env.supabase.from('profiles').select('sleep_end, meal_windows, bio_data').eq('id', env.userId).maybeSingle(),
        env.supabase.from('profile_preferences').select('wake_time, meal_windows').eq('user_id', env.userId).maybeSingle(),
    ]);
    const meal = resolveDaySettings(profile, prefs).meal_windows[near.name as Meal];
    return meal ? { start: minutesOf(meal.start), end: minutesOf(meal.end) } : null;
}

// ── Another time ────────────────────────────────────────────────────────────

export const ANOTHER_TIME = /^(?:(?:no|nah|nope|hm+|ok|okay|actually|wait)[\s,.!]+)*(?:(?:can (?:we|you|i) |could (?:we|you|i) |let['’]?s )?(?:do |find |try |pick |give me |how about |what about )?(?:me )?(?:some )?(?:an?other|different|a different) (?:time|one|slot|place|day)|(?:some|any)thing (?:else|later)|(?:some|any)where else|(?:some|any) ?time else|not (?:then|that (?:time|one))|(?<=^\W*(?:no|nah|nope)[\s,.!]+)later)(?: (?:please|pls|then|instead))*[\s.!?]*$/i;

/** The closest free place on one side of where it is now, on that day or on the one they named. */
function placeBeside(week: Week, block: any, minutes: number, { way, gentle, date: named, part }: Elsewhere, spot: Another['spot'], not: Range[]): Spot | null {
    const date = named ?? spot.date, here = date === spot.date, later = way === 'later';
    const [from, until] = part ? DAY_PARTS[part] : [0, 1440];
    const between = later ? { from: Math.max(from, spot.start + (here ? 1 : 0)), until } : { from, until: Math.min(until, spot.start) };
    const near = { days: [date], around: later ? spot.start : spot.start - minutes, not };
    // Closer than its own length: 15:30 instead of 15:00
    const aim = spot.start + (gentle ? (later ? 30 : -30) : 0);
    const places = not.filter(r => r.date === date && r.end - r.start === minutes).map(r => r.start);
    const others = not.filter(r => r.end - r.start !== minutes);
    const starts = Array.from({ length: 96 }, (_, i) => i * 15)
        .filter(s => (later ? s > spot.start || (!here && s === spot.start) : s < spot.start) && s >= from && s + minutes <= until && !places.includes(s))
        .sort((a, b) => Math.abs(a - aim) - Math.abs(b - aim) || Math.abs(b - spot.start) - Math.abs(a - spot.start));
    const found = roomyFirst(room => {
        const clear = gentle ? null : findOpen(week, block, minutes, { ...near, ...between, room });
        if (clear) return clear;
        for (const start of starts) {
            const next = findOpen(week, block, minutes, { days: [date], from: start, until: start + minutes, around: start, not: others, room });
            if (next) return next;
        }
        return null;
    });
    return found ?? (here ? null : findOpen(week, block, minutes, { days: [date], from, until, around: spot.start, not }));
}

/**
 * The next place by the same rules, or the one they describe. What was just done is taken back first,
 * so its Undo goes back to where it all began.
 */
export async function anotherTime(env: CoachEnv, state: Another, words: string, token: string | null, how?: Elsewhere): Promise<Outcome> {
    const [row] = await blocksOf(env, [state.request]);
    if (!row) return say("I can't find that on your calendar any more.");
    const block = state.was ? { ...row, ...state.was } : row;
    const week = await loadFor(env, [state.request, ...(how?.date ? [{ ...state.request, destination: { date: how.date } }] : [])], [row]);
    week.calendar.blocks = week.calendar.blocks.map(b => (b.id === block.id ? { ...b, ...state.was } : b));
    if (!week.calendar.blocks.some(b => b.id === block.id)) week.calendar.blocks.push(block);

    const known = await turnedDown(env, block.id, how?.date);
    state = { ...state, not: [...state.not.filter(r => r.date !== how?.date || r.end - r.start < 300), ...known] };
    const { spot } = state;
    if (how) return placeAs(env, week, state, block, row, how, token);
    const after = /\bday\b/i.test(words) ? { date: spot.date, start: 1440 } : /\blater\b/i.test(words) ? spot : undefined;
    const minutes = state.request.minutes ?? minutesIn(block);
    const { destination } = state.request;
    const aim = destination && !after ? await aimOf(env, week, destination, minutes, block) : null;
    const window = aim && !('missing' in aim) && !aim.exact ? aim : null;
    const search: Search = { days: daysFor(block, week.now), not: state.not, after };
    const name = nameOf(block);
    const next = (window && findOpen(week, block, minutes, { ...search, days: [window.date], from: window.from, until: window.until, around: window.around }))
        ?? findPlace(week, block, minutes, window ? { ...search, days: [...new Set([...untilSunday(window.date), ...search.days])] } : search);
    if (!next) {
        return say(state.was ? `That's all the room there is this week, so ${nameIs(name)} still at ${timeAndDay(row.date, row.start_time, env.today)}.`
            : `That's all the room there is this week, so I've left ${name} where it is.`);
    }
    const not = [...state.not, rangeOfSpot(next)];
    if (next.instead) {
        const ops = [removeOp(next.instead), moveOp(block, next.date, next.start, minutes)];
        return finish(env, {
            kind: 'ask', question: 'confirm', request: plain(state.request, block),
            content: `No ${state.was || state.not.length > 1 ? 'other ' : ''}free time ${after ? 'after that ' : ''}this week. Put ${name} at ${timeAndDay(next.date, toHHMM(next.start), env.today)} instead of ${nameOf(next.instead)}? ${comesOff(week, next.instead)}`,
            options: [
                doIt(ops, { blocks: [block.id], dates: [next.date], instead: next.instead.id, ...(state.request.minutes ? { length: true } : {}) }),
                anotherButton({ ...state, not, spot: { date: next.date, start: next.start }, ...(token ? { token } : {}) }),
            ],
        }, []);
    }
    return put(env, state, block, row, next, minutes, token);
}

async function put(env: CoachEnv, state: Another, block: any, row: any, spot: Spot, minutes: number, token: string | null): Promise<Outcome> {
    const undone = token ? await undoCoachChange(env.supabase, env.userId, token, env.today, false) : null;
    const step = moved(env, state.request, undone?.ok ? block : row, spot, { blocks: [block.id], dates: [spot.date], ...(state.request.minutes ? { length: true } : {}) }, state.not, false);
    const outcome = await finish(env, step, [], true);
    return undone?.ok ? { ...outcome, undoneToken: token! } : outcome;
}

/** "No, later on Saturday", "a bit earlier", "not Saturday". Somewhere else than they said is only offered. */
async function placeAs(env: CoachEnv, week: Week, before: Another, block: any, row: any, how: Elsewhere, token: string | null): Promise<Outcome> {
    const { spot } = before, minutes = before.request.minutes ?? minutesIn(block), name = nameOf(block);
    const asked: Asked = { blocks: [block.id], ...(before.request.minutes ? { length: true } : {}) };
    const all = daysFor(block, week.now);
    if (how.notOn) {
        if (!how.notOn.includes(spot.date)) {
            return finish(env, isThere(env, { ...before.request, not: before.not }, row, before.not), []);
        }
        const not = [...before.not, ...how.notOn.map(date => ({ date, start: 0, end: 1440 }))];
        const state: Another = { ...before, not, request: { ...before.request, destination: null } };
        const days = [...untilSunday(spot.date).slice(1), ...all];
        const next = findOpen(week, block, minutes, { days, not });
        if (next) return put(env, state, block, row, next, minutes, token);
        const instead = findInstead(week, block, minutes, { days: all, not });
        const why = `There's no other free time this week.`;
        if (!instead) return finish(env, await proposeOtherwise(env, week, state.request, block, minutes, not, why), []);
        return finish(env, {
            kind: 'ask', question: 'confirm', request: plain({ ...state.request, not }, block),
            content: `${why} Put ${name} at ${timeAndDay(instead.date, toHHMM(instead.start), env.today)} instead of ${nameOf(instead.instead)}? ${comesOff(week, instead.instead)}`,
            options: [doIt([removeOp(instead.instead), moveOp(block, instead.date, instead.start, minutes)], { ...asked, dates: [instead.date], instead: instead.instead.id })],
        }, []);
    }

    const date = how.date ?? spot.date;
    const next = placeBeside(week, block, minutes, how, spot, before.not);
    const state: Another = { ...before, request: { ...before.request, destination: { date, ...(how.part ? { part: how.part } : {}) } } };
    if (next) return put(env, state, block, row, next, minutes, token);

    const isToday = date === env.today || date === env.calendarDate;
    const why = `Nothing's free ${how.way} ${how.part ? (isToday ? `this ${how.part}` : `${onDay(env, date)} ${how.part}`) : isToday ? 'today' : onDay(env, date)}.`;
    const days = [...(how.way === 'later' ? untilSunday(date).slice(1) : []), ...all].filter(d => d !== date);
    const other = days.length > 0 ? findOpen(week, block, minutes, { days, not: before.not }) : null;
    if (!other) return finish(env, await proposeOtherwise(env, week, { ...before.request, not: before.not }, block, minutes, before.not, why), []);
    // Nothing was done yet, and they want it later: the next place, and she says that it is another day
    if (!before.was && !how.date && !how.part) {
        const outcome = await put(env, { ...before, request: plain(before.request, block) }, block, row, other, minutes, token);
        return outcome.mode === 'executed' ? { ...outcome, content: `${why} ${outcome.content}` } : outcome;
    }
    const not = [...before.not, rangeOfSpot(other)], place = { date: other.date, start: other.start };
    return finish(env, {
        kind: 'ask', question: 'when', request: plain({ ...before.request, not }, block), content: `${why} ${whenLabel(other.date, toHHMM(other.start), env.today)} is free, want that?`,
        options: [
            timeButton(env, place, [moveOp(block, other.date, other.start, minutes)], { ...asked, dates: [other.date] }),
            anotherButton({ ...before, not, spot: place, request: plain(before.request, block), ...(token ? { token } : {}) }),
        ],
    }, []);
}
