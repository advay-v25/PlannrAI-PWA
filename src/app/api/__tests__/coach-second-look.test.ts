/** Prompt 104: what a second look at Donna found. Right and wrong answers of the AI, and none at all. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler, apiSuccess: (d: any) => d, apiError: (error: any) => ({ error }) }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { POST as message } from '../coach/message/route';
import { POST as apply } from '../coach/apply/route';
import { POST as undo } from '../coach/undo/route';
import { howLong } from '@/lib/coach/wording';

const TUE = '2026-12-29', WED = '2026-12-30', THU = '2026-12-31', FRI = '2027-01-01', SAT = '2027-01-02', SUN = '2027-01-03', MON = '2027-01-04';
const block = (id: string, title: string, date: string, at: string, extra: any = {}) => ({
    id, user_id: 'u1', title, context: title, date, start_time: `${at.slice(0, 5)}:00`, end_time: `${at.slice(6)}:00`,
    block_type: 'goal', status: 'planned', goal_id: title.trim().toLowerCase(), checklist: null, is_locked: false, ...extra,
});
const fixed = (id: string, title: string, date: string, at: string, block_type: string) => block(id, title, date, at, { block_type, goal_id: null });
const TWO = [
    block('thu', 'Studying ', THU, '08:00-09:00'), block('fri', 'Studying ', FRI, '08:00-09:00'),
    block('work', 'Assignments ', THU, '09:00-09:30'), block('plan', 'PlannrAI', WED, '17:00-18:00', { status: 'missed' }),
];
const setup = (blocks: any[] = TWO, extra: any = {}) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Sam Example', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: ['Studying', 'Assignments', 'PlannrAI', 'Gym', 'Reading'].map(title => ({ id: title.toLowerCase(), user_id: 'u1', status: 'active', title, importance: 'medium', category: 'mind' })),
    schedule_blocks: structuredClone(blocks), coach_messages: [], coach_conversations: [], todos: [], commitments: [], ...extra,
});
const later = () => jest.setSystemTime(Date.now() + 5000);
async function say(db: any, text: string) {
    const res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: text })).json();
    later();
    return { text: res.response.dialogue_response as string, options: (res.response.proposed_options || []) as any[], id: res.message_id, undo: res.undo_token, unreachable: res.unreachable };
}
async function tap(db: any, of: { id: string; options: any[] }, title: string) {
    const option_id = of.options.find(o => o.title === title).id;
    const res = await (await (apply as any)({ supabase: db, user: { id: 'u1' } }, { message_id: of.id, option_id })).json();
    later();
    return { text: res.reply.content as string, options: res.reply.options || [], id: res.reply.id, undo: res.undo_token };
}
const at = (db: any, id: string) => { const b = db.tables.schedule_blocks.find((x: any) => x.id === id); return b && `${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`; };
const all = (db: any) => structuredClone(db.tables.schedule_blocks);

/** Answers with these wants, turn by turn, the last one again and again. Ids are those of the tests. */
function answers(db: any, ...turns: any[][]) {
    let n = 0;
    callAI.mockImplementation(async (request: any) => {
        const short = (id: string) => {
            const b = db.tables.schedule_blocks.find((x: any) => x.id === id);
            if (!b) return id;
            const days = request.systemPrompt.split(/(?=(?:^|\n)(?:Today, |Tomorrow, )?(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day 2)/);
            const line = `${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)} ${b.title}`;
            for (const day of days.filter((d: string) => d.includes(b.date))) {
                const hit = day.split('\n').find((l: string) => l.includes(line))?.match(/(b\d+) /);
                if (hit) return hit[1];
            }
            throw new Error(`${id} is not in the facts`);
        };
        const wants = turns[Math.min(n++, turns.length - 1)].map(w => ({ ...w, ...(w.id ? { id: short(w.id) } : {}), ...(w.with ? { with: short(w.with) } : {}) }));
        return { success: true, data: { kind: 'change', wants, say: '' } };
    });
}
const nobody = () => callAI.mockResolvedValue({ success: false });

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(`${WED}T19:19:00Z`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] }); // 00:49 on Thursday in Kolkata
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });
const noon = () => jest.setSystemTime(new Date(`${WED}T06:30:00Z`));

describe('1. "No, studying at 8", with Studying at 8 on Friday as well', () => {
    const SECOND: Array<[string, any[] | null]> = [
        ['no AI', null], ['the AI says Thursday', [{ do: 'move', id: 'thu', to: { time: '08:00' } }]], ['the AI says Friday', [{ do: 'move', id: 'fri', to: null }]],
        ['the AI says Assignments', [{ do: 'move', id: 'work', to: null }]],
    ];
    const start = async (second: any[] | null) => {
        const db = setup();
        if (second) answers(db, [{ do: 'move', id: 'thu', to: null }], second); else nobody();
        const first = await say(db, "I'll miss studying tomorrow morning, reschedule it");
        expect(first.text).toMatch(/^Moved Studying to \d\d:\d\d/);
        return { db, first };
    };
    const others = (db: any) => [at(db, 'fri'), at(db, 'work'), at(db, 'plan')];
    const UNTOUCHED = [`${FRI} 08:00-09:00`, `${THU} 09:00-09:30`, `${WED} 17:00-18:00`];

    describe.each(SECOND)('%s', (_, second) => {
        it.each(['no, studying at 8', 'No studying at 8', 'no, studying at 8 tomorrow', 'no i meant studying at 8am'])('%s', async text => {
            const { db } = await start(second);
            const res = await say(db, text);
            expect(res.text).toBe("OK, Studying's back at 08:00 tomorrow.");
            expect([at(db, 'thu'), ...others(db)]).toEqual([`${THU} 08:00-09:00`, ...UNTOUCHED]);
        });
        it('with "Another time" tapped once in between', async () => {
            const { db, first } = await start(second);
            const next = await tap(db, first, 'Another time');
            expect(next.text).toMatch(/^Moved Studying to /);
            expect((await say(db, 'no, studying at 8')).text).toBe("OK, Studying's back at 08:00 tomorrow.");
            expect([at(db, 'thu'), ...others(db)]).toEqual([`${THU} 08:00-09:00`, ...UNTOUCHED]);
        });
        it('another time than before is where it goes, and one Undo goes all the way back', async () => {
            const { db } = await start(second);
            const res = await say(db, 'no, studying at 11');
            expect(res.text).toMatch(/^Moved Studying to 11:00 tomorrow\./);
            expect([at(db, 'thu'), ...others(db)]).toEqual([`${THU} 11:00-12:00`, ...UNTOUCHED]);
            await (undo as any)({ supabase: db, user: { id: 'u1' } }, { undo_token: res.undo });
            expect(at(db, 'thu')).toBe(`${THU} 08:00-09:00`);
        });
    });
    it('one that was missed does not go back into the past', async () => {
        const db = setup();
        await say(db, 'I missed plannrai earlier today, reschedule it');
        // It is at 17:00 tomorrow already, and going there again would be no answer
        expect((await say(db, 'no, plannrai at 5')).text).toBe("PlannrAI's already at 17:00 tomorrow. When should it be?");
        expect(at(db, 'plan')).toBe(`${THU} 17:00-18:00`);
    });
    it('"after 5" is not "at 5", and the length they gave stays', async () => {
        const db = setup();
        await say(db, 'move studying tomorrow to 4pm');
        await say(db, 'no, studying after 5pm');
        expect(at(db, 'thu')! >= `${THU} 17:00`).toBe(true);
        const short = setup([block('gym', 'Gym', THU, '18:00-19:00')]);
        answers(short, [{ do: 'move', id: 'gym', to: { time: '16:00', length: 30 } }]);
        await say(short, 'move gym tomorrow to 4pm for 30 minutes');
        expect(at(short, 'gym')).toBe(`${THU} 16:00-16:30`);
        await say(short, 'no, gym at 5pm');
        expect(at(short, 'gym')).toBe(`${THU} 17:00-17:30`);
    });
    it('a bare 9 is the one that is free', async () => {
        const { db } = await start(null);
        expect((await say(db, 'no, studying at 9')).text).toMatch(/^Moved Studying to 21:00 tomorrow/);
    });
    it('Friday\'s is only meant when they say Friday', async () => {
        for (const second of [[{ do: 'move', id: 'fri', to: null }], null]) {
            const { db } = await start(second);
            await say(db, "no, friday's studying at 8");
            expect(at(db, 'thu')).toBe(`${THU} 08:00-09:00`);
            expect(at(db, 'fri')).not.toBe(`${FRI} 08:00-09:00`);
        }
    });
    it('after a block of another name it is still a correction of which one', async () => {
        const db = setup();
        answers(db, [{ do: 'move', id: 'work', to: null }]);
        await say(db, 'reschedule assignments');
        expect(at(db, 'work')).not.toBe(`${THU} 09:00-09:30`);
        answers(db, [{ do: 'move', id: 'thu', to: null }]);
        await say(db, 'no, studying at 8 tomorrow');
        expect(at(db, 'work')).toBe(`${THU} 09:00-09:30`);
        expect(at(db, 'thu')).not.toBe(`${THU} 08:00-09:00`);
        expect(at(db, 'fri')).toBe(`${FRI} 08:00-09:00`);
    });
});

describe('2. one clear name needs no question', () => {
    it.each([['twice the wrong block', 2], ['nobody answers the second time', 1]])('%s', async (_, times) => {
        const db = setup();
        answers(db, [{ do: 'move', id: 'work', to: null }]);
        if (times === 1) { const wrong = callAI.getMockImplementation()!; let n = 0; callAI.mockImplementation(async (r: any) => (n++ ? { success: false } : wrong(r))); }
        const res = await say(db, 'reschedule studying tomorrow');
        expect(res.text).toMatch(/^Moved Studying to /);
        expect(res.undo).toBeTruthy();
        expect(at(db, 'thu')).not.toBe(`${THU} 08:00-09:00`);
        expect([at(db, 'fri'), at(db, 'work')]).toEqual([`${FRI} 08:00-09:00`, `${THU} 09:00-09:30`]);
    });
    it('"cancel both gyms" is both', async () => {
        const db = setup([block('a', 'Gym', THU, '10:00-11:00'), block('b', 'Gym', FRI, '18:00-19:00')]);
        answers(db, [{ do: 'remove', id: 'a' }, { do: 'remove', id: 'b' }]);
        const res = await say(db, 'cancel both gym blocks');
        if (!res.undo) await say(db, 'yes');
        expect(db.tables.schedule_blocks).toEqual([]);
    });
    it('only when two fit she asks', async () => {
        const db = setup([block('a', 'Gym', THU, '10:00-11:00'), block('b', 'Gym', THU, '18:00-19:00'), block('work', 'Assignments', THU, '13:00-14:00')]);
        answers(db, [{ do: 'move', id: 'work', to: null }]);
        const before = all(db);
        expect((await say(db, 'reschedule gym tomorrow')).text).toBe('Which Gym, the one at 10:00 or 18:00?');
        expect(db.tables.schedule_blocks).toEqual(before);
    });
    it('a name that is not there then is still asked about', async () => {
        const db = setup();
        answers(db, [{ do: 'move', id: 'work', to: null }]);
        const before = all(db);
        await say(db, 'reschedule studying on saturday');
        expect(db.tables.schedule_blocks).toEqual(before);
    });
    it.each([['of another day', { do: 'move', id: 'fri', to: null }], ['of another name', { do: 'move', id: 'work', to: null }], ['as a new block', { do: 'add', title: 'Studying', to: null }], ['that does not exist', { do: 'move', id: null, name: 'Chess' }]])('a second one nobody asked for, %s, is dropped', async (_, extra) => {
        const db = setup();
        answers(db, [{ do: 'move', id: 'thu', to: null }, extra]);
        const res = await say(db, 'reschedule studying tomorrow');
        expect(res.text).toMatch(/^Moved Studying to \d\d:\d\d(?: tomorrow| on \w+)?\.$/);
        expect(db.tables.schedule_blocks).toHaveLength(4);
        expect([at(db, 'fri'), at(db, 'work')]).toEqual([`${FRI} 08:00-09:00`, `${THU} 09:00-09:30`]);
    });
});

describe('3. what is fixed stays, and she says so', () => {
    const DAY = [
        block('gym', 'Gym', WED, '16:00-17:00'), fixed('lunch', 'Lunch', WED, '13:30-14:15', 'meal'), fixed('lunch2', 'Lunch', THU, '13:30-14:15', 'meal'), fixed('sleep', 'Sleep', WED, '23:00-23:59', 'sleep'),
        fixed('routine', 'Morning Routine', THU, '07:00-07:30', 'routine'), fixed('college', 'College', THU, '09:00-12:00', 'anchor'),
    ];
    const COLLEGE = [{ id: 'com', user_id: 'u1', title: 'College', start_time: '09:00', end_time: '12:00', days_of_week: [4], is_active: true }];
    const LUNCH = "That's your Lunch, 13:30 to 14:15. I can't move that one. You can change meal times in Settings.";
    beforeEach(noon);
    it.each<[string, string, any, string]>([
        ['move lunch to 3', 'by its id', { do: 'move', id: 'lunch', to: { time: '15:00' } }, LUNCH],
        ['move lunch to 3', 'by its name', { do: 'move', id: null, name: 'lunch' }, LUNCH],
        ['move lunch to 3', 'as the wrong block', { do: 'move', id: 'gym', to: { time: '15:00' } }, LUNCH],
        ['move lunch to 3', 'not at all', null, LUNCH],
        ['cancel lunch', 'by its id', { do: 'remove', id: 'lunch' }, LUNCH.replace('move', 'cancel')],
        ['reschedule my sleep', 'by its id', { do: 'move', id: 'sleep', to: null }, "That's your Sleep, 23:00 to 23:59. I can't move that one. You can change your sleep times in Settings."],
        ['move my morning routine to 9', 'by its id', { do: 'move', id: 'routine', to: { time: '09:00' } }, "That's your Morning Routine, 07:00 to 07:30. I can't move that one."],
        ['move college tomorrow to 3', 'by its id', { do: 'move', id: 'college', to: { time: '15:00' } }, "College, 09:00 to 12:00, is a fixed commitment, so I can't move it."],
        ['move college tomorrow to 3', 'as a commitment', { do: 'move', id: 'c1', to: { time: '15:00' } }, "College, 09:00 to 12:00, is a fixed commitment, so I can't move it."],
        ['cancel college tomorrow', 'as a commitment', { do: 'remove', id: 'c1' }, "College, 09:00 to 12:00, is a fixed commitment, so I can't cancel it."],
        ['swap gym and lunch', 'by id', { do: 'swap', id: 'gym', with: 'lunch' }, LUNCH],
    ])('%s, given %s', async (text, _, want, expected) => {
        const db = setup(DAY, { commitments: COLLEGE });
        if (want) answers(db, [want]);
        const before = all(db);
        expect((await say(db, text)).text).toBe(expected);
        expect(db.tables.schedule_blocks).toEqual(before);
        expect(db.tables.commitments).toEqual(COLLEGE);
    });
    it('a commitment without a block of its own that day', async () => {
        const db = setup([block('gym', 'Gym', WED, '16:00-17:00')], { commitments: COLLEGE });
        answers(db, [{ do: 'move', id: 'c1', to: { time: '15:00' } }]);
        expect((await say(db, 'move college to 3')).text).toBe("College, 09:00 to 12:00, is a fixed commitment, so I can't move it.");
    });
    it('"move gym after lunch" is about gym', async () => {
        for (const want of [{ do: 'move', id: 'gym', to: { after: 'Lunch' } }, null]) {
            const db = setup(DAY);
            if (want) answers(db, [want]); else nobody();
            await say(db, 'move gym after lunch');
            expect(at(db, 'gym')).toBe(`${WED} 14:30-15:30`);
        }
    });
});

describe('4. small ones', () => {
    it.each([['no AI', null], ['the right one', 'plan'], ['the wrong one', 'plan2']])('"I missed plannrai yesterday" after midnight: %s', async (_, id) => {
        const db = setup([...TWO, block('old', 'PlannrAI', TUE, '17:00-18:00', { status: 'done' }), block('plan2', 'PlannrAI', THU, '17:00-18:00')]);
        if (id) answers(db, [{ do: 'move', id, to: null }]);
        const res = await say(db, 'I missed plannrai yesterday, reschedule it');
        expect(res.text).toMatch(/^Moved PlannrAI to /);
        expect(at(db, 'plan')).not.toBe(`${WED} 17:00-18:00`);
        expect([at(db, 'old'), at(db, 'plan2')]).toEqual([`${TUE} 17:00-18:00`, `${THU} 17:00-18:00`]);
    });
    it.each([['with an AI', true], ['without', false]])('"I want to study for 5 hours tomorrow" wants more of it, %s', async (_, ai) => {
        const db = setup([block('thu', 'Studying ', THU, '08:00-09:00')]);
        if (ai) answers(db, [{ do: 'add', title: 'Studying', to: { day: THU, length: 300 } }]);
        expect((await say(db, 'I want to study for 5 hours tomorrow')).text).toBe('Done. Studying now runs from 08:00 to 13:00 tomorrow.');
        expect(db.tables.schedule_blocks).toHaveLength(1);
        const busy = setup([block('thu', 'Studying ', THU, '08:00-09:00'), block('work', 'Assignments', THU, '10:00-11:00')]);
        if (ai) answers(busy, [{ do: 'add', title: 'Studying', to: { day: THU, length: 300 } }]);
        expect((await say(busy, 'I want to study for 5 hours tomorrow')).text).toBe("Assignments is at 10:00. Studying can run until 10:00, want that?");
    });
    it('a Sunday does not make the week full, and neither does a day they ruled out', async () => {
        jest.setSystemTime(new Date(`${SUN}T14:00:00Z`)); // 19:30
        const db = setup([block('gym', 'Gym', SUN, '20:00-21:00'), fixed('film', 'Film', SUN, '21:00-23:00', 'anchor')]);
        const res = await say(db, 'reschedule gym');
        expect(res.text).toMatch(/^There's no other room this week\. Tomorrow at \d\d:\d\d is free, want that\?$/);
        await say(db, 'yes');
        expect(at(db, 'gym')).toMatch(MON);
    });
    it('titles have no spaces around them', async () => {
        const db = setup();
        expect((await say(db, "what's tomorrow like")).text).toBe('Studying at 08:00 and Assignments at 09:00.');
    });
    it.each(['yes', 'no', 'Yes please', 'another time', 'Nope.'])('"%s" when nothing is open', async text => {
        const db = setup();
        const res = await say(db, text);
        expect(res.text).toBe("Nothing's open right now. What should I change?");
        expect(callAI).not.toHaveBeenCalled();
    });
});

describe('6. talk', () => {
    const DAY = [block('gym', 'Gym', WED, '16:00-17:00'), ...['2026-12-28', TUE].map((d, i) => block(`read${i}`, 'Reading', d, '20:00-21:00', { status: 'done' }))];
    beforeEach(() => jest.setSystemTime(new Date(`${THU}T06:30:00Z`)));
    const facts = async (text: string, data: any = { kind: 'chat', say: 'Hm.' }) => {
        const db = setup(DAY);
        callAI.mockResolvedValue({ success: true, data });
        const res = await say(db, text);
        return { sent: callAI.mock.calls[0][0].systemPrompt as string, res };
    };
    it('a question about the week gets all of the week', async () => {
        expect((await facts('how much did i read this week')).sent).toContain('Monday 2026-12-28');
        callAI.mockClear();
        expect((await facts('how was gym')).sent).not.toContain('Monday 2026-12-28');
    });
    it('"put a movie there at 8" is on the day they talked about', async () => {
        for (const day of [FRI, undefined]) {
            const db = setup(DAY);
            callAI.mockResolvedValue({ success: true, data: { kind: 'question', say: "You're free from 17:30." } });
            await say(db, 'am i free tomorrow evening');
            callAI.mockResolvedValue({ success: true, data: { kind: 'change', wants: [{ do: 'add', title: 'Movie', to: { ...(day ? { day } : {}), time: '20:00' } }] } });
            expect((await say(db, 'ok put a movie there at 8')).text).toBe('Added Movie, 20:00 to 21:00 tomorrow.');
        }
    });
    it('"my day got messed up, fix it" is asked first, and a goal nobody asked for is left out', async () => {
        const db = setup([block('gym', 'Gym', THU, '16:00-17:00')]);
        const before = all(db);
        callAI.mockResolvedValue({ success: true, data: { kind: 'change', wants: [{ do: 'replan', scope: 'day' }] } });
        expect((await say(db, 'my whole day got messed up can you fix it')).text).toBe("I'd redo the rest of today. Should I?");
        expect(db.tables.schedule_blocks).toEqual(before);
        callAI.mockResolvedValue({ success: true, data: { kind: 'change', wants: [{ do: 'add_goal', title: 'Chemistry' }, { do: 'add', title: 'Chemistry', to: { day: THU, time: '20:00' } }] } });
        expect((await say(db, 'add chemistry today at 8pm')).text).toBe('Added Chemistry, 20:00 to 21:00.');
        expect(db.tables.goals).toHaveLength(5);
    });
    it('no dashes between two halves', async () => {
        expect((await facts('who won', { kind: 'question', say: "I can't see scores — only your calendar. Rough day? — what happened? 16:00 – 17:00" })).res.text)
            .toBe("I can't see scores, only your calendar. Rough day? what happened? 16:00 – 17:00");
    });
    it('says what it did, also when that is not on the calendar', async () => {
        const goal = { kind: 'change', wants: [{ do: 'change', id: 'g4', status: 'paused' }] };
        expect((await facts('pause my gym goal', goal)).res.text).toBe('Done. I paused your Gym goal.');
        expect((await facts('remember that my bus takes 30 min', { kind: 'change', wants: [{ do: 'remember', key: 'bus', value: '30 minutes' }] })).res.text).toBe("Got it, I'll remember that.");
    });
});

describe('5. the reserve understands a little more', () => {
    const DAY = [block('gym', 'Gym', THU, '18:00-19:00'), block('study', 'Studying ', THU, '10:00-11:00'), block('read', 'Reading', WED, '20:00-21:00')];
    beforeEach(noon);
    const did = async (text: string, blocks = DAY) => { const db = setup(blocks); const res = await say(db, text); return { db, res }; };

    it.each([['reschedule studing tmrw', 'study', 'Studying'], ['i cant do gym tomorrow', 'gym', 'Gym'], ['kal ka gym shift kar do', 'gym', 'Gym']])('%s', async (text, id, title) => {
        const { db, res } = await did(text);
        expect(res.text).toMatch(new RegExp(`^Moved ${title} to `));
        expect(res.undo).toBeTruthy();
        for (const b of DAY) if (b.id === id) expect(at(db, b.id)).not.toBe(at({ tables: { schedule_blocks: DAY } }, id)); else expect(at(db, b.id)).toBe(at({ tables: { schedule_blocks: DAY } }, b.id));
    });
    it('make gym 90 min', async () => {
        const { db, res } = await did('make gym 90 min');
        expect(res.text).toBe('Done. Gym now runs from 18:00 to 19:30 tomorrow.');
        expect(at(db, 'gym')).toBe(`${THU} 18:00-19:30`);
    });
    it('swap gym and studying tomorrow, also with a gym today', async () => {
        for (const blocks of [DAY, [...DAY, block('gym0', 'Gym', WED, '18:00-19:00')]]) {
            const { db } = await did('swap gym and studying tomorrow', blocks);
            expect([at(db, 'gym'), at(db, 'study')]).toEqual([`${THU} 10:00-11:00`, `${THU} 18:00-19:00`]);
            if (blocks.length > 3) expect(at(db, 'gym0')).toBe(`${WED} 18:00-19:00`);
        }
    });
    it.each(['i cant do gym and studying tomorrow', "don't reschedule gym", 'should i make gym 90 min', 'reschedule pottery', 'gym was tough today', 'maybe shift gym', 'cancel gym or studying', 'i cant do gym tomorrow because my cousin comes', 'make gym nicer', 'reschedule gym on friday'])('leaves "%s" alone', async text => {
        const { db, res } = await did(text);
        expect(db.tables.schedule_blocks).toEqual(DAY);
        expect(res.text).not.toMatch(/^(?:Moved|Done)/);
    });
});

describe('Prompt 105', () => {
    beforeEach(noon);
    const reads = (data: any) => callAI.mockResolvedValue({ success: true, data });
    const READING = [block('read', 'Reading', WED, '20:00-21:00')];

    it.each(['Friend visiting', "Friend's visit", 'Friend coming over', 'Friend', 'My friend'])('"around 8" says that it is about the friend, called "%s"', async title => {
        const db = setup(READING);
        reads({ kind: 'chat', say: 'Nice! What time?' });
        await say(db, 'my friend is coming over tonight');
        reads({ kind: 'change', answers: true, wants: [{ do: 'add', title, to: { day: WED, time: '20:00' } }] });
        expect((await say(db, 'around 8')).text).toBe("Reading's at 20:00. Your friend's visit fits at 21:15, want that?");
    });
    it('what they name themselves is not said again', async () => {
        const db = setup(READING);
        reads({ kind: 'change', wants: [{ do: 'add', title: 'History', to: { day: WED, time: '20:00' } }] });
        expect((await say(db, 'add history at 8 tonight')).text).toBe("Reading's at 20:00. 21:15 is free, want that?");
    });
    it.each([[1, '1 minute'], [45, '45 minutes'], [60, 'an hour'], [75, 'an hour and 15 minutes'], [90, 'an hour and a half'], [120, '2 hours'], [135, '2 hours and 15 minutes'], [150, '2 and a half hours'], [300, '5 hours']])('%i minutes is "%s"', (minutes, said) => expect(howLong(minutes)).toBe(said));
    it('a length of hours is told in hours', async () => {
        const db = setup([block('thu', 'Studying', THU, '08:00-09:00'), block('gym', 'Gym', THU, '09:00-10:00')]);
        expect((await say(db, 'I want to study for 5 hours tomorrow')).text).toMatch(/^Gym's at 09:00\. 5 hours fit at \d\d:\d\d .*want that\?$/);
    });
    it.each([["I can't do gym tomorrow", true], ["I can't do gym tomorrow", false], ['i cant do gym tomorrow', false], ["won't make gym tomorrow", true]])('"%s" offers another time, not a second one (AI: %s)', async (text, ai) => {
        const db = setup([block('gym', 'Gym', THU, '18:00-19:00')]);
        if (ai) answers(db, [{ do: 'move', id: 'gym', to: null }]); else nobody();
        const res = await say(db, text);
        expect(res.text).toMatch(/^Moved Gym to /);
        expect(res.options.map(o => o.title)).toEqual(['Another time']);
    });
    it.each([
        ['as a goal', { do: 'add_goal', title: 'Chemistry' }], ['as a task', { do: 'add_task', title: 'Study chemistry' }], ['as a block', { do: 'add', title: 'Chemistry', to: null }],
    ])('"I need to study chemistry", read %s: she offers the first free place', async (_, want) => {
        const db = setup(READING);
        reads({ kind: 'change', wants: [want] });
        const res = await say(db, 'i need to study chemistry');
        expect(res.text).toMatch(/^I'd add (?:Study c|C)hemistry at \d\d:\d\d today\. Should I\?$/);
        expect([db.tables.goals.length, db.tables.todos.length, db.tables.schedule_blocks.length]).toEqual([5, 0, 1]);
        await say(db, 'yes');
        expect([db.tables.goals.length, db.tables.todos.length, db.tables.schedule_blocks.length]).toEqual([5, 0, 2]);
    });
    describe.each([['no AI', false], ['an AI that moves it', true]])('what they want to leave stays: %s', (_, ai) => {
        it.each(['no leave guitar where it is', 'No, leave guitar there', 'nah keep guitar as it is', 'no, keep guitar', "no don't move guitar", 'leave guitar alone please'])('%s', async text => {
            const db = setup([block('gym', 'Gym', WED, '15:00-16:00'), block('guitar', 'Guitar', WED, '16:45-17:30', { is_locked: true }), ...READING]);
            await say(db, 'move reading to 9pm');
            expect(at(db, 'read')).toBe(`${WED} 21:00-22:00`);
            expect((await say(db, 'move gym to 4:45')).text).toMatch(/^Guitar's at 16:45\. .* want that\?$/);
            if (ai) answers(db, [{ do: 'move', id: 'guitar', to: null }]);
            const before = all(db);
            await say(db, text);
            expect(db.tables.schedule_blocks).toEqual(before);
        });
        it.each(['no leave guitar where it is', 'no, keep guitar'])('right after a move: %s', async text => {
            const db = setup([block('guitar', 'Guitar', WED, '16:45-17:30'), ...READING]);
            await say(db, 'move reading to 9pm');
            if (ai) answers(db, [{ do: 'move', id: 'guitar', to: null }]);
            const before = all(db);
            await say(db, text);
            expect(db.tables.schedule_blocks).toEqual(before);
        });
    });
    it('a time they gave is never lost on the to-do list', async () => {
        const db = setup(READING);
        reads({ kind: 'change', wants: [{ do: 'add_task', title: 'Call the dentist', due: FRI }] });
        expect((await say(db, 'add dentist friday at 5')).text).toBe('Added Dentist, 17:00 to 18:00 on Friday.');
        expect(db.tables.todos).toHaveLength(0);
        reads({ kind: 'change', wants: [{ do: 'add_task', title: 'Buy milk', due: FRI }] });
        await say(db, 'remember to buy milk on friday');
        expect(db.tables.todos).toHaveLength(1);
    });
    it('a goal is a goal when they say so', async () => {
        const db = setup(READING);
        reads({ kind: 'change', wants: [{ do: 'add_goal', title: 'Chemistry' }] });
        await say(db, 'make chemistry a goal');
        expect(db.tables.goals).toHaveLength(6);
        await say(setup(READING), 'i want to do chemistry 3 times a week').then(r => expect(r.text).toBe("I'd add a goal, Chemistry. Should I?"));
    });
});
