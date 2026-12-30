/**
 * How Donna says what she did, and when things are. The one place both the
 * server and the browser build these sentences.
 */

export interface BlockTime { date: string; start: string; end: string }

export interface ChangeRecord {
    kind: 'moved' | 'added' | 'removed' | 'updated' | 'finished'
        /** The to-do list, not the calendar */
        | 'listed' | 'ticked' | 'unlisted';
    /** Missing for things that are not calendar blocks (a goal, a setting). */
    block_id?: string;
    title: string;
    from?: BlockTime;
    to?: BlockTime;
}

/** The chips above the input. What a chip says is what the user is seen to say. */
export const QUICK_ACTION_LABELS = {
    reduce_today_load: 'Too much today',
    fix_today_schedule: "I'm behind",
    do_more_today: "I've got time",
};

/** Asked from the daily review, never a chip. The server's own wording, with the names, replaces it. */
export const RESCHEDULE_MISSED = 'Reschedule what I missed';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const utcNoon = (date: string) => new Date(`${date}T12:00:00Z`);
const daysBetween = (from: string, to: string) => Math.round((+utcNoon(to) - +utcNoon(from)) / 86400000);

export const hhmm = (time: string) => (time || '').slice(0, 5);
export const minutesOf = (time: string) => {
    const [h, m] = (time || '0:0').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
};
/** Length of a block; one that ends "before" it starts runs past midnight. */
export const lengthOf = (start: string, end: string) => (minutesOf(end) - minutesOf(start) + 1440) % 1440;

/** "Mon 14 Dec" */
export function shortDate(date: string): string {
    const d = utcNoon(date);
    return `${WEEKDAYS[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "today", "tomorrow", "yesterday", "Sunday", or "Mon 14 Dec" once a weekday would be ambiguous. */
export function dayName(date: string, today: string): string {
    const days = daysBetween(today, date);
    if (days === 0) return 'today';
    if (days === 1) return 'tomorrow';
    if (days === -1) return 'yesterday';
    return days > 1 && days < 7 ? WEEKDAYS[utcNoon(date).getUTCDay()] : shortDate(date);
}

/** A chat's name in the list: "Today", "Yesterday", "Monday", then "Mon 14 Dec" beyond a week. */
export function chatDay(date: string, today: string): string {
    const ago = daysBetween(date, today);
    return ago > 1 && ago < 7 ? WEEKDAYS[utcNoon(date).getUTCDay()] : capital(dayName(date, today));
}

/** The chats' names. Chats without a day can share a name with another one; those get their time as well. */
export function chatNames(chats: { day: string | null; last_message_at: string }[], today: string): string[] {
    const names = chats.map(c => chatDay(c.day || new Date(c.last_message_at).toLocaleDateString('en-CA'), today));
    return chats.map((c, i) => {
        if (c.day || names.filter(n => n === names[i]).length < 2) return names[i];
        return `${names[i]} ${new Date(c.last_message_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
    });
}

/** "45 minutes", "an hour", "an hour and a half", "5 hours", "2 hours and 15 minutes" */
export function howLong(minutes: number): string {
    const hours = Math.floor(minutes / 60), rest = minutes % 60;
    if (hours === 0) return `${rest} ${rest === 1 ? 'minute' : 'minutes'}`;
    if (rest === 30) return hours === 1 ? 'an hour and a half' : `${hours} and a half hours`;
    return `${hours === 1 ? 'an hour' : `${hours} hours`}${rest ? ` and ${rest} ${rest === 1 ? 'minute' : 'minutes'}` : ''}`;
}

/** " (43 minutes instead of 2 hours)" when a move shortens the block, otherwise nothing. */
export function shortenedNote(block: { start_time: string; end_time: string }, start: string, end: string): string {
    const before = lengthOf(block.start_time, block.end_time);
    const after = lengthOf(start, end);
    return after < before ? ` (${howLong(after)} instead of ${howLong(before)})` : '';
}

/** "Reading: tomorrow at 10:00 (43 minutes instead of 2 hours)" */
export const moveLine = (
    block: { title?: string | null; context?: string | null; start_time: string; end_time: string },
    date: string, start: string, end: string, today: string
) => `${(block.title || block.context || 'A block').trim()}: ${dayName(date, today)} at ${hhmm(start)}${shortenedNote(block, start, end)}`;

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Today at 18:30" */
export const whenLabel = (date: string, start: string, today: string) =>
    `${capital(dayName(date, today))} at ${hhmm(start)}`;

/** "18:30 today", "11:00 on Sunday" */
export function timeAndDay(date: string, start: string, today: string): string {
    const day = dayName(date, today);
    return `${hhmm(start)} ${['today', 'tomorrow', 'yesterday'].includes(day) ? day : `on ${day}`}`;
}

/** "Gym's", but "Groceries is" */
export const nameIs = (title: string) => (/s$/i.test(title) ? `${title} is` : `${title}'s`);

export const listNames = (names: string[]) =>
    names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** "Gym to 18:30", "Studying to 16:00 tomorrow". Today is only said when it was on another day. */
const movedTo = ({ title, from, to }: ChangeRecord, today: string) =>
    `${title} to ${to!.date === today && (!from || from.date === today) ? hhmm(to!.start) : timeAndDay(to!.date, to!.start, today)}`;

export function othersDone(ops: any[], goals: Array<{ id: string; title: string }>): string[] {
    const goal = (op: any) => goals.find(g => g.id === op.goal_id)?.title;
    const said = (op: any, verb: string) => `${verb} your ${goal(op) ? `${goal(op)} ` : ''}goal`;
    return [...new Set(ops.flatMap(op => {
        const title = op.data?.title || op.payload?.title || op.title;
        switch (op.type || op.op) {
            case 'create_goal': return [`made ${title || 'that'} a goal`];
            case 'update_goal': {
                const status = (op.fields || op.changes || op.payload || {}).status;
                return [said(op, status === 'paused' ? 'paused' : status === 'active' ? 'restarted' : 'changed')];
            }
            case 'delete_goal': return [said(op, 'deleted')];
            case 'create_anchor': return [`blocked out ${title || 'a commitment'}`];
            case 'delete_anchor': return ['removed a commitment'];
            case 'update_settings': return ['changed your settings'];
            default: return [];
        }
    }))];
}

/** "Moved Gym to 18:30." */
export function describeApplied(all: ChangeRecord[], today: string): string {
    const changes = all.map(c => ({ ...c, title: c.title.trim() }));
    const moved = changes.filter(c => c.kind === 'moved' && c.to);
    const added = changes.filter(c => c.kind === 'added' && c.to);
    const removed = changes.filter(c => c.kind === 'removed');

    if (moved.length === 1 && !added.length && removed.length < 2) {
        const [{ title, from, to }] = moved;
        const length = lengthOf(to!.start, to!.end);
        const before = from ? lengthOf(from.start, from.end) : length;
        const stayed = !from || (from.date === to!.date && hhmm(from.start) === hhmm(to!.start));
        if (stayed && length > before && !removed.length) {
            return `Done. ${title} now runs from ${hhmm(to!.start)} to ${hhmm(to!.end)}${dayName(to!.date, today) === 'today' ? '' : ` ${/^[A-Z]/.test(dayName(to!.date, today)) ? 'on ' : ''}${dayName(to!.date, today)}`}.`;
        }
        return (stayed ? `Done. ${nameIs(title)} at ${timeAndDay(to!.date, to!.start, today)}` : `Moved ${movedTo(moved[0], today)}`)
            + (length < before ? `, ${howLong(length)} instead of ${howLong(before)}` : '')
            + (removed.length ? `, and ${removed[0].title} is off` : '')
            + '.';
    }
    if (moved.length > 1 && moved.length === changes.length) {
        // One day for all of them is said once: "Moved Studying to 11:30 and Essay to 09:30 tomorrow."
        const { date } = moved[0].to!;
        const [, ...day] = timeAndDay(date, '00:00', today).split(' ');
        if (date !== today && moved.every(c => c.to!.date === date)) return `Moved ${listNames(moved.map(c => `${c.title} to ${hhmm(c.to!.start)}`))} ${day.join(' ')}.`;
        return `Moved ${listNames(moved.map(c => movedTo(c, today)))}.`;
    }
    if (moved.length === 1 && added.length === 1 && changes.length === 2 && moved[0].title === added[0].title) {
        return `Done. ${nameIs(moved[0].title)} at ${timeAndDay(moved[0].to!.date, moved[0].to!.start, today)}, and there's a second one at ${timeAndDay(added[0].to!.date, added[0].to!.start, today)}.`;
    }
    if (added.length === 1 && !moved.length && !removed.length) {
        const [{ title, to }] = added;
        const day = dayName(to!.date, today);
        const when = day === 'today' ? '' : ['tomorrow', 'yesterday'].includes(day) ? ` ${day}` : ` on ${day}`;
        return `Added ${title}, ${hhmm(to!.start)} to ${hhmm(to!.end)}${when}.`;
    }
    if (changes.length === 1) {
        const [{ kind, title }] = changes;
        if (kind === 'finished') return `Nice. ${nameIs(title)} done.`;
        if (kind === 'listed') return `Added ${title} to your list.`;
        if (kind === 'ticked') return `Done. ${nameIs(title)} ticked off.`;
        if (kind === 'unlisted') return `Done. ${nameIs(title)} off your list.`;
        if (kind === 'removed') return `Done. ${nameIs(title)} off your calendar.`;
    }
    const named = (kind: ChangeRecord['kind']) => changes.filter(c => c.kind === kind).map(c => c.title);
    const parts = [
        named('finished').length && `marked ${listNames(named('finished'))} as done`,
        named('listed').length && `added ${listNames(named('listed'))} to your list`,
        named('ticked').length && `ticked off ${listNames(named('ticked'))}`,
        named('unlisted').length && `took ${listNames(named('unlisted'))} off your list`,
        moved.length && `moved ${listNames(moved.map(c => movedTo(c, today)))}`,
        added.length && `added ${listNames(added.map(c => c.title))}`,
        removed.length && `took ${listNames(removed.map(c => c.title))} off your calendar`,
    ].filter(Boolean) as string[];
    return parts.length ? `Done. I ${listNames(parts)}.` : 'Done.';
}

/** "Undone. Gym's back at 14:00." */
export function describeUndone(all: ChangeRecord[], today: string): string {
    const changes = all.map(c => ({ ...c, title: c.title.trim() }));
    if (changes.length === 1) {
        const [{ kind, title }] = changes;
        if (kind === 'finished') return `Undone. ${nameIs(title)} not marked done any more.`;
        if (kind === 'listed') return `Undone. ${nameIs(title)} off your list.`;
        if (kind === 'ticked' || kind === 'unlisted') return `Undone. ${nameIs(title)} back on your list.`;
    }
    const back = changes.filter(c => c.from && c.kind !== 'added');
    const gone = changes.filter(c => c.kind === 'added');
    const place = ({ date, start }: BlockTime) =>
        dayName(date, today) === 'today' ? hhmm(start) : timeAndDay(date, start, today);

    if (back.length === 1 && !gone.length) return `Undone. ${nameIs(back[0].title)} back at ${place(back[0].from!)}.`;
    if (gone.length === 1 && !back.length) return `Undone. ${nameIs(gone[0].title)} off your calendar.`;
    if (back.length === 1 && gone.length === 1) {
        const [{ title, from }] = back;
        return `Undone. ${nameIs(title)} back at ${place(from!)}, and ${gone[0].title === title ? 'the second one' : gone[0].title} is off your calendar.`;
    }
    if (back.length) return `Undone. ${listNames(back.map(c => c.title))} are back where they were.`;
    return 'Undone.';
}
