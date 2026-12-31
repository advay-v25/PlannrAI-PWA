/** Prompt 109: the rule over random weeks, with AIs that ask back. The same weeks every time. */
import { askFor } from '@/test-utils/weeks';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { asksWhen } from '@/lib/coach/asks-when';
import { POST as message } from '../coach/message/route';

const AWAY = ['missing X today', 'no time for X today', "can't do X today", 'aaj X nahi hoga', 'X aint happening today'];
const MOVES = ['move X', 'find time for X', 'X needs to go somewhere else', 'missed X', 'move X to tomorrow', 'push X to tmrw'];
const TALK = ['should i skip X?', 'might skip X', 'idk if i can do X', 'X was tough', 'thinking of skipping X', 'X is killing me'];
const ASKS = ['When would you like to fit it in?', 'Which day works best, and how long do you need?', 'What time tomorrow works for you?', 'Do you want it at 20:00 or tomorrow morning?', 'Tell me when it suits you.', 'Which one do you mean?'];
const minutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const rows = (db: any) => db.tables.schedule_blocks.map((b: any) => ({ id: b.id, title: b.title, date: b.date, start: minutes(b.start_time), end: minutes(b.end_time), locked: b.is_locked, type: b.block_type }));

beforeEach(() => { callAI.mockReset(); for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it.each(Array.from({ length: 400 }, (_, i) => i + 1))('week %i', async seed => {
    const { db, now, random, block } = askFor(seed, ([undefined, 5, 10, 15] as const)[seed % 4]);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
    jest.useFakeTimers({ now: new Date(`${now.date}T${now.time}:00+05:30`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    const kind = pick(['away', 'moves', 'talk'] as const);
    const text = pick(kind === 'away' ? AWAY : kind === 'moves' ? MOVES : TALK).replace('X', block.title.toLowerCase());
    callAI.mockImplementation(async (r: any) => (seed % 5 === 0 || r.purpose !== 'read' ? { success: false } : { success: true, data: { kind: pick(['unclear', 'question', 'change', 'chat']), wants: [], say: pick(ASKS), answers: false } }));
    const before = rows(db);
    for (const line of [text, ...(kind === 'talk' ? [] : ['move it to tomorrow'])]) {
        const was = rows(db);
        const res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: line })).json();
        jest.setSystemTime(Date.now() + 5000);
        const said = res.response.dialogue_response as string, is = rows(db);
        const about = [seed, line, said];
        expect([...about, asksWhen(said)]).toEqual([...about, false]);
        const changed = is.filter((b: any) => { const w = was.find((x: any) => x.id === b.id); return !w || w.date !== b.date || w.start !== b.start || w.end !== b.end; });
        const gone = was.filter((b: any) => !is.some((x: any) => x.id === b.id));
        // Never another block (a locked one only when it is the one they name), and nothing comes off without a yes
        expect([...about, changed.map((b: any) => b.title).filter((t: string) => t !== block.title), gone]).toEqual([...about, [], []]);
        expect(changed.length).toBeLessThanOrEqual(1);
        for (const b of changed) {
            expect([...about, is.filter((o: any) => o.id !== b.id && o.date === b.date && o.start < b.end && o.end > b.start)]).toEqual([...about, []]);
            if (kind === 'away' && line === text && !said.includes("wasn't on your calendar")) expect([...about, b.date > now.date]).toEqual([...about, true]);
        }
        // Not done: which of several, something would come off, no room this week, or it isn't there on that day
        if (kind !== 'talk' && changed.length === 0) expect([seed, line, said]).toEqual([seed, line, expect.stringMatching(/^Which \w+, the one at |instead of \w+\? |is free, want that\?$|There's no room for |done already\.$|already at |there's none today\.$|^Moved |is locked/)]);
    }
    if (kind === 'talk') expect([text, rows(db)]).toEqual([text, before]);
});

/** Prompt 110: it should happen at another time, in the same message or in the next one. An AI that takes everything off. */
const LATER = ['skip X today, put it some other time', 'skipping X tonight and do it whenever', 'cancel X today, another day pls', 'drop X today but do it tomorrow'];
const NEXT = ['put it some other time', 'do it tomorrow instead', 'actually do it another day'];
it.each(Array.from({ length: 400 }, (_, i) => i + 1))('later is not deleting, week %i', async seed => {
    const { db, now, random, block } = askFor(seed, ([undefined, 5, 10, 15] as const)[seed % 4]);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
    jest.useFakeTimers({ now: new Date(`${now.date}T${now.time}:00+05:30`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    const of = (id: string) => rows(db).find((b: any) => b.id === id);
    const removes = async (r: any) => {
        const short = r.purpose === 'read' && r.systemPrompt.split('\n').find((l: string) => /^b\d+ /.test(l) && l.includes(` ${block.title}`))?.match(/^b\d+/)?.[0];
        return short && seed % 5 !== 0 ? { success: true, data: { kind: 'change', wants: [{ do: 'remove', id: short }], say: '' } } : { success: false };
    };
    callAI.mockImplementation(removes);
    const before = rows(db), two = seed % 2 === 0;
    const lines = two ? [`skip ${block.title.toLowerCase()} today`, pick(NEXT)] : [pick(LATER).replace('X', block.title.toLowerCase())];
    let said = '';
    for (const line of lines) {
        const res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: line })).json();
        said = `${line}: ${res.response.dialogue_response}`;
        jest.setSystemTime(Date.now() + 5000);
    }
    // Everything that was there is still there, and nobody else's block moved
    expect([seed, said, before.filter((b: any) => !of(b.id))]).toEqual([seed, said, []]);
    expect([seed, said, before.filter((b: any) => b.title !== block.title && JSON.stringify(of(b.id)) !== JSON.stringify(b))]).toEqual([seed, said, []]);
});
