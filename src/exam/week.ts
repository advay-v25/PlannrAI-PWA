import { fakeSupabase } from '@/test-utils/fake-supabase';

/** An invented student and an invented week, for the coach's exam. Nobody's real calendar is ever used here. */
export const TODAY = '2026-12-24'; // Thursday
export const NOON = `${TODAY}T06:30:00Z`; // 12:00 in Kolkata
const DAYS = [21, 22, 23, 24, 25, 26, 27, 28, 29].map(d => `2026-12-${d}`);
const [MON, TUE, WED, THU, FRI, SAT, SUN] = DAYS;
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const GOALS: Array<[string, string]> = [['Gym', 'body'], ['Reading', 'mind'], ['Maths', 'mind'], ['Guitar', 'craft']];
/** Only in the full weeks there is something less important than gym */
const IMPORTANCE: Record<string, string> = { Gym: 'medium', Reading: 'low', Maths: 'high', Guitar: 'medium' };

/** Which invented week a question is about: the usual one, one with names that are easy to mix up, Aarav's own case, and two full ones. */
export type World = 'usual' | 'which' | 'night' | 'full' | 'packed';
/** Midnight has gone by, and for the student it is still Thursday evening */
export const startOf = (world: World) => (world === 'night' ? `${TODAY}T19:19:00Z` : NOON);

function blocks(world: World) {
    let n = 100;
    const list: any[] = [];
    const add = (title: string, date: string, start: string, end: string, type = 'goal', is_locked = false) => {
        const goal = GOALS.findIndex(([t]) => t === title);
        list.push({
            id: id(n++), user_id: 'u1', title, context: title, date, start_time: `${start}:00`, end_time: `${end}:00`, block_type: type,
            status: date < TODAY ? (title === 'Reading' && date === WED ? 'missed' : 'done') : 'planned',
            goal_id: goal < 0 ? null : id(goal + 1), checklist: null, is_locked,
        });
    };
    if (world === 'night') {
        add('Studying ', FRI, '08:00', '09:00'); add('Assignments', FRI, '09:00', '09:30');
        add('PlannrAI', THU, '17:00', '18:00'); list.at(-1).status = 'missed';
        return list;
    }
    if (world === 'full' || world === 'packed') {
        for (const d of [THU, FRI, SAT, SUN]) {
            add('College', d, '07:45', '17:00', 'anchor'); add('Maths', d, '17:00', '19:00'); add('Dinner', d, '19:00', '19:45', 'meal');
            add(world === 'full' && d === FRI ? 'Reading' : 'Maths', d, '19:45', '20:45'); add('Maths', d, '20:45', '22:15');
            add('Wind down', d, '22:15', '23:00', 'wind_down');
        }
        add('Gym', WED, '18:00', '19:00'); list.at(-1).status = 'missed';
        return list;
    }
    if (world === 'which') {
        for (const d of DAYS.slice(2, 7)) { add('Lunch', d, '13:00', '13:45', 'meal'); add('Dinner', d, '19:00', '19:45', 'meal'); add('Wind down', d, '22:15', '23:00', 'wind_down'); }
        add('Reading', WED, '20:00', '21:00');
        add('Coding', THU, '10:00', '11:00', 'flex'); list.at(-1).status = 'missed';
        add('Maths homework', THU, '14:00', '14:45'); add('Gym', THU, '15:00', '16:00'); add('Revision', THU, '16:00', '16:45', 'flex');
        add('Guitar', THU, '17:00', '17:45'); add('Revision', THU, '20:00', '20:45', 'flex');
        add('Studying ', FRI, '08:00', '09:00'); add('Assignments', FRI, '09:00', '09:30'); add('Maths', FRI, '10:00', '11:30');
        add('Gym', FRI, '15:00', '16:00'); add('Project with Riya', FRI, '17:30', '18:30', 'flex'); add('Reading', FRI, '20:00', '21:00');
        add('Reading', SAT, '20:00', '21:00'); add('Guitar', SUN, '11:00', '11:45');
        return list;
    }
    for (const d of DAYS.slice(0, 7)) {
        add('Morning routine', d, '07:00', '07:45', 'routine');
        add('Breakfast', d, '08:00', '08:30', 'meal');
        add('Lunch', d, '13:00', '13:45', 'meal');
        add('Dinner', d, '19:00', '19:45', 'meal');
        add('Reading', d, '20:00', '21:00');
        add('Wind down', d, '22:15', '23:00', 'wind_down');
    }
    for (const d of [MON, TUE, WED, THU, FRI]) { add('Maths', d, '10:00', '11:30'); add('Physics class', d, '11:45', '12:45', 'anchor'); }
    add('Gym', MON, '15:00', '16:00'); add('Gym', THU, '15:00', '16:00'); add('Gym', SAT, '11:00', '12:00');
    add('Guitar', THU, '16:45', '17:30', 'goal', true); add('Guitar', SUN, '11:00', '11:45');
    add('English essay', FRI, '16:00', '17:30', 'flex');
    add('Football with Arjun', SAT, '17:00', '18:30', 'flex');
    return list;
}

export const newWeek = (world: World = 'usual') => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Sam Example', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 45, bio_data: {} }],
    profile_preferences: [{ user_id: 'u1', wake_time: '07:00', sleep_start: '23:00' }],
    goals: GOALS.map(([title, category], i) => ({ id: id(i + 1), user_id: 'u1', status: 'active', title, category, pillar: category, importance: world === 'usual' ? undefined : IMPORTANCE[title], minutes_per_day: 60, days_per_week: 5, preferred_windows: null })),
    commitments: world !== 'usual' ? [] : [{ id: id(40), user_id: 'u1', title: 'Physics class', start_time: '11:45:00', end_time: '12:45:00', days_of_week: [1, 2, 3, 4, 5], is_active: true }],
    schedule_blocks: blocks(world), coach_messages: [], coach_conversations: [], memory_facts: [],
    todos: [
        { id: id(50), user_id: 'u1', title: 'Buy milk', is_completed: false, order_index: 0 },
        { id: id(51), user_id: 'u1', title: 'Call the dentist', is_completed: false, order_index: 1 },
    ],
});

/** Everything the coach can change, in words: "Gym 2026-12-24 15:00-16:00". */
export function copyOf(db: any) {
    return structuredClone({
        blocks: db.tables.schedule_blocks, todos: db.tables.todos, goals: db.tables.goals, memory: db.tables.memory_facts,
        settings: db.tables.profile_preferences, commitments: db.tables.commitments,
    });
}

const place = (b: any) => `${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`;
export function differences(before: ReturnType<typeof copyOf>, after: ReturnType<typeof copyOf>): string[] {
    const both = (a: any[], b: any[]) => ({
        gone: a.filter(x => !b.some(y => y.id === x.id)), fresh: b.filter(x => !a.some(y => y.id === x.id)),
        same: a.flatMap(x => { const y = b.find(z => z.id === x.id); return y ? [[x, y]] : []; }),
    });
    const list: string[] = [];
    const b = both(before.blocks, after.blocks);
    b.gone.forEach(x => list.push(`removed ${x.title} ${place(x)}`));
    b.fresh.forEach(x => list.push(`added ${x.title} ${place(x)}`));
    b.same.forEach(([x, y]) => {
        if (place(x) !== place(y)) list.push(`moved ${x.title} ${place(x)} > ${place(y)}`);
        if (x.status !== y.status && y.status === 'done') list.push(`done ${x.title} ${place(x)}`);
        if (x.title !== y.title) list.push(`renamed ${x.title} > ${y.title}`);
    });
    const t = both(before.todos, after.todos);
    t.gone.forEach(x => list.push(`unlisted ${x.title}`));
    t.fresh.forEach(x => list.push(`listed ${x.title}${x.due_date ? ` ${x.due_date}` : ''}`));
    t.same.forEach(([x, y]) => { if (!x.is_completed && y.is_completed) list.push(`ticked ${x.title}`); });
    for (const kind of ['goals', 'settings', 'commitments', 'memory'] as const) {
        if (JSON.stringify(before[kind]) !== JSON.stringify(after[kind])) list.push(`changed ${kind}`);
    }
    return list;
}
