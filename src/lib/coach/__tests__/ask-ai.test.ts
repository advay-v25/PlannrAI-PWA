/** Prompt 99: one call, instructions of one page, short facts, and what is made of the answer. */
import { ANSWER_TOKENS, instructions, readReading, requestFor } from '../ask-ai';
import type { CoachContext } from '../context-builder';
import { buildFacts, tokensIn } from '../facts';

const TODAY = '2026-12-21'; // Monday
const days = [21, 22, 23, 24, 25, 26, 27].map(d => `2026-12-${d}`);
const TITLES: Array<[string, string, string]> = [
    ['Morning routine', '07:00', 'routine'], ['Breakfast', '08:00', 'meal'], ['Physics class with Mr Rao', '09:00', 'anchor'], ['Maths exam practice', '10:00', 'goal'],
    ['Chemistry notes', '11:00', 'goal'], ['Lunch', '13:00', 'meal'], ['Guitar lesson', '14:00', 'goal'], ['Essay for English', '15:00', 'goal'],
    ['Gym', '17:00', 'goal'], ['Dinner', '19:00', 'meal'], ['Reading', '20:00', 'goal'], ['Wind down', '22:00', 'wind_down'],
];
const week = () => days.flatMap((date, d) => TITLES.map(([title, start, type], i) => ({
    id: `${String(d)}0000000-0000-4000-8000-${String(i).padStart(12, '0')}`, title, date, start_time: `${start}:00`,
    end_time: `${start.slice(0, 2)}:50:00`, block_type: type, status: 'planned', goal_id: null, context: '',
})));
const context = (blocks: any[] = week(), extra: any = {}): CoachContext => ({
    user: { id: 'u1', first_name: 'Sam', coach_name: 'Donna', sleep_start: '23:00', sleep_end: '07:00' },
    goals: Array.from({ length: 8 }, (_, i) => ({ id: `goal-${i}`, title: `Goal number ${i} with a name`, minutes_per_day: 60, days_per_week: 5 })),
    commitments: [{ id: 'com-1', title: 'College', start_time: '09:00', end_time: '10:00', days_of_week: [1, 2, 3] }],
    todos: [{ id: 'todo-1', title: 'Buy milk', is_completed: false }],
    schedule: { today: blocks.filter(b => b.date === TODAY), tomorrow: blocks.filter(b => b.date === days[1]), this_week: blocks },
    learned_preferences: [], user_state: {}, bio_rhythm_trend: [],
    current: { date: TODAY, calendar_date: TODAY, time: '12:00', day_of_week: 'Monday', in_active_wake_cycle: false },
    ...extra,
}) as any;

describe('the size', () => {
    it('the instructions are one page', () => {
        expect(instructions(context()).length).toBeLessThanOrEqual(6000);
    });

    it('a full week of 80 blocks, a long chat and the answer fit under 4,200 tokens', () => {
        expect(week().length).toBeGreaterThanOrEqual(80);
        const history = Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, content: 'a normal line of a chat, about this long. '.repeat(2) }));
        const { systemPrompt, messages, prompt } = requestFor('move gym to tomorrow at 6', history, context());
        const everything = [systemPrompt, ...messages.map(m => m.content), prompt].join('\n');
        expect(tokensIn(everything) + ANSWER_TOKENS).toBeLessThan(4200);
    });

    it('an ordinary week is about 2,000 tokens to send', () => {
        const ordinary = week().filter(b => ['Breakfast', 'Lunch', 'Dinner', 'Maths exam practice', 'Gym', 'Reading'].includes(b.title));
        const { systemPrompt, prompt } = requestFor('move gym to tomorrow at 6', [], context(ordinary));
        expect(tokensIn([systemPrompt, prompt].join('\n'))).toBeLessThan(3000);
    });

    it('today and tomorrow are whole, each day is there once, and what is dropped is the furthest away', () => {
        const busy = [...week(), ...week().map(b => ({ ...b, id: `x${b.id}`, title: `${b.title} and something more to say`, start_time: b.start_time.replace(':00:', ':50:'), end_time: b.end_time.replace(':50:', ':59:') }))];
        const { text, names } = buildFacts(context(busy));
        const headings = [...text.matchAll(/^(?:Today, |Tomorrow, )?[A-Z][a-z]+day (2026-12-\d\d)$/gm)].map(m => m[1]);
        expect(headings).toEqual(days.slice(0, headings.length));
        expect(headings.length).toBeLessThan(7);
        expect(text).toContain('not listed here');
        for (const date of days.slice(0, 2)) {
            expect([...names.values()].filter(n => n.kind === 'block' && n.row.date === date)).toHaveLength(24);
        }
        // Only what is listed has a name
        for (const [short, n] of names) expect(text).toContain(`${short} ${n.kind === 'block' ? n.row.start_time.slice(0, 5) : n.title}`);
    });

    it('has no long codes and no doubled text', () => {
        const { systemPrompt, messages, prompt } = requestFor('hello there', [{ role: 'user', content: 'earlier words' }], context());
        expect(systemPrompt).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
        expect(systemPrompt).not.toContain('earlier words');
        expect(systemPrompt).not.toContain('hello there');
        expect([messages, prompt]).toEqual([[{ role: 'user', content: 'earlier words' }], 'hello there']);
    });
});

describe('the facts', () => {
    const one = (title: string, start: string, end: string, extra: any = {}) => ({ id: title, title, date: TODAY, start_time: start, end_time: end, block_type: 'goal', status: 'planned', ...extra });

    it('free time is worked out by the code, and only from now on', () => {
        const { text } = buildFacts(context([one('Gym', '14:00', '15:00'), one('Dinner', '19:00', '19:45', { block_type: 'meal' })]));
        expect(text).toContain('b1 14:00-15:00 Gym\nb2 19:00-19:45 Dinner (fixed)\nFree: 12:00-14:00, 15:00-19:00, 19:45-23:00');
    });

    it('a day is told in order of time, and free time never lies over anything', () => {
        const { text } = buildFacts({
            ...context([one('Wind down', '22:15', '22:45', { status: 'missed' }), one('Choir', '18:00', '19:00'), one('Gym', '15:00', '16:00', { status: 'cancelled' })]),
            commitments: [{ id: 'c', title: 'Dinner', start_time: '20:00', end_time: '20:30', days_of_week: [1], travel_time_before: 15, travel_time_after: 0 }],
        } as any);
        const today = text.split('\n\n').find(part => part.startsWith('Today, '))!;
        expect(today.split('\n').slice(1)).toEqual([
            'b1 18:00-19:00 Choir', '20:00-20:30 Dinner (every week)', 'Free: 12:00-18:00, 19:00-19:45, 20:30-23:00',
            'Taken off: b2 15:00-16:00 Gym (cancelled); b3 22:15-22:45 Wind down (missed)',
        ]);
    });

    it('says what is done, over, going on and missed', () => {
        const { text } = buildFacts(context([
            one('Run', '08:00', '09:00', { status: 'done' }), one('Notes', '10:00', '11:00'), one('Lunch', '11:45', '12:30', { block_type: 'meal' }),
            one('Reading', '20:00', '21:00', { date: '2026-12-20', status: 'missed' }),
        ]));
        expect(text).toContain('Run (done)');
        expect(text).toContain('Notes (over, not ticked off)');
        expect(text).toContain('Lunch (fixed, now)');
        expect(text).toContain('Sunday 2026-12-20 b4 20:00-21:00 Reading (missed)');
    });
});

describe('what is made of the answer', () => {
    const ctx = context();
    const { names } = buildFacts(ctx);
    const read = (data: any, message = 'move gym') => readReading(data, names, ctx, message);
    const gym = [...names].find(([, n]) => n.title === 'Gym')![0];
    const GYM = names.get(gym)!.id;

    it('turns short names back, and drops one that does not exist instead of guessing', () => {
        const r = read({ kind: 'change', wants: [{ do: 'move', id: gym, to: { day: 'tomorrow', time: '18:00' } }, { do: 'remove', id: 'b999' }, { do: 'remove', id: 'Gym' }, { do: 'move', id: null, name: 'yoga' }] });
        expect(r.wants[0]).toMatchObject({ do: 'move', block: { id: GYM }, to: { day: days[1], time: '18:00' } });
        // Seven are called Gym, so that name says nothing by itself
        expect(r.wants.slice(1)).toMatchObject([{ do: 'remove', missing: 'Gym' }, { do: 'move', missing: 'yoga' }]);
        expect(r.dropped).toBe(1);
    });

    it('what they said about the new place, and nothing when they said nothing', () => {
        const to = (raw: any) => read({ kind: 'change', wants: [{ do: 'move', id: gym, to: raw }] }).wants[0].to;
        expect(to(null)).toBeNull();
        expect(to({ time: 'later' })).toBeNull();
        expect(to({ part: 'Evening', length: 90 })).toEqual({ part: 'evening', length: 90 });
        expect(to({ later: -30 })).toEqual({ later: -30 });
        expect(to({ after: gym })).toMatchObject({ after: 'Gym', afterId: GYM });
    });

    it('off and on again elsewhere is one move', () => {
        expect(read({ kind: 'change', wants: [{ do: 'remove', id: gym }, { do: 'add', title: 'Gym', to: { day: days[1] } }] }).wants)
            .toEqual([{ do: 'move', block: expect.objectContaining({ id: GYM }), to: { day: days[1] } }]);
    });

    it.each([
        [{ do: 'move', id: 'g1' }], [{ do: 'add' }], [{ do: 'swap', id: gym }], [{ do: 'replace', id: gym }],
        [{ do: 'explode', id: gym }], ['remove it'], [null], [{ do: 'add_commitment', title: 'College', start: '09:00' }], [{ do: 'settings', wake_time: 'early' }],
    ])('throws away %j', want => expect(read({ kind: 'change', wants: [want] })).toMatchObject({ wants: [], ops: [], dropped: 1 }));

    it('one meal keeps the others', () => {
        const at = (start: string, end: string) => ({ start, end });
        const own = context(week(), { user: { ...ctx.user, meal_windows: { lunch: at('12:30', '13:00'), dinner: at('19:00', '19:45') } } });
        expect(readReading({ kind: 'change', wants: [{ do: 'settings', dinner: '20:00-21:00' }] }, names, own, '').ops[0].payload)
            .toEqual({ meal_windows: { lunch: at('12:30', '13:00'), dinner: at('20:00', '21:00') } });
    });

    it.each([
        ['a list of answers: the last is about the newest message', [{ kind: 'chat', say: 'Old.' }, { kind: 'chat', say: 'New.' }], 'New.'],
        ['an answer inside an answer', { response: { kind: 'chat', say: 'Hi.' } }, 'Hi.'],
        ['code in the text', { kind: 'chat', say: 'Sure. {"do":"move"}' }, 'Sure.'],
        ['a code block', { kind: 'chat', say: 'Sure. ```json\n{"a":1}\n```' }, 'Sure.'],
        ['short names in the text', { kind: 'chat', say: `That's ${gym} (${gym}).` }, "That's Gym."],
        ['emoji', { kind: 'chat', say: 'Nice 💪' }, 'Nice'],
    ])('%s', (_, data, say) => expect(read(data).say).toBe(say));

    it("leaves the user's own words alone", () => expect(read({ kind: 'chat', say: 'A t1 connector?' }, 'what is a t1 connector').say).toBe('A t1 connector?'));
    it('nonsense is an empty answer, not a crash', () => {
        for (const data of [null, 'hello', 5, [], {}, { wants: 'no' }]) expect(read(data)).toMatchObject({ say: '', wants: [], ops: [] });
    });
});
