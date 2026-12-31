import type { CoachEnv } from '@/lib/coach/act';
import { fakeSupabase } from './fake-supabase';

/** Always the same numbers for the same seed. */
export function numbers(seed: number) {
    let a = seed * 2654435761 >>> 0;
    return () => {
        a = a + 0x6D2B79F5 >>> 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
const time = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const DAYS = [21, 22, 23, 24, 25, 26, 27].map(d => `2026-12-${d}`);
const NAMES = ['Gym', 'Maths', 'Reading', 'Guitar', 'Physics', 'Essay', 'Football', 'Painting'];

/** A week of an invented person, from empty to full to the last minute, and one block that needs another place. */
export function askFor(seed: number, buffer?: 5 | 10 | 15) {
    const random = numbers(seed);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
    const chance = (p: number) => random() < p;

    const wake = pick([360, 420, 480, 570]), bed = pick([1320, 1380, 1440]), windDown = pick([0, 30, 45]);
    const hours = { dayStart: wake + 30, windDown: bed - windDown };
    const now = { date: pick(DAYS.slice(0, 6)), time: time(5 * Math.floor(hours.dayStart / 5 + random() * ((hours.windDown - hours.dayStart) / 5))) };
    const goals = NAMES.map((title, i) => ({
        id: `goal-${i}`, user_id: 'u1', status: 'active', title, importance: pick(['high', 'medium', 'low'] as const), category: ['Gym', 'Football'].includes(title) ? 'body' : 'mind',
    }));
    const commitments = chance(0.4) ? [{
        id: 'class', user_id: 'u1', is_active: true, title: 'Class', start_time: '09:00', end_time: pick(['11:00', '15:00']), days_of_week: [1, 2, 3, 4, 5], travel_time_before: pick([0, 30]), travel_time_after: pick([0, 15]),
    }] : [];

    // How full: 1 leaves no free minute
    const full = pick([0, 0.4, 0.8, 0.95, 1, 1, 1]);
    const blocks: any[] = [];
    for (const date of DAYS) {
        let at = hours.dayStart;
        while (at < hours.windDown) {
            const minutes = Math.min(pick([30, 45, 60, 60, 90, 120]), hours.windDown - at);
            const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
            const inClass = commitments.some(c => c.days_of_week.includes(weekday) && at < +c.end_time.slice(0, 2) * 60 + 15 && at + minutes > 510);
            if (minutes >= 15 && !inClass && chance(full)) {
                const type = pick(['goal', 'goal', 'goal', 'goal', 'goal', 'flex', 'meal']);
                const goal = pick(goals);
                blocks.push({
                    id: `b${blocks.length}`, user_id: 'u1', date, start_time: `${time(at)}:00`, end_time: `${time(Math.min(at + minutes, 1439))}:00`, block_type: type,
                    title: type === 'goal' ? goal.title : type === 'meal' ? 'Meal' : 'Errand', goal_id: type === 'goal' ? goal.id : null, is_locked: chance(0.1), checklist: null, meta: null, commitment_id: null,
                    status: date < now.date ? pick(['done', 'missed']) : date === now.date && at + minutes <= +now.time.slice(0, 2) * 60 + +now.time.slice(3) ? pick(['done', 'missed', 'planned']) : 'planned',
                });
            }
            at += chance(1 - full) ? minutes + pick([5, 15, 30]) : minutes;
        }
    }
    // The one that is asked about: of the coming days, or missed
    const can = blocks.filter(b => b.block_type !== 'meal' && b.status !== 'done' && (b.date >= now.date || b.status === 'missed'));
    let block = can.length ? pick(can) : null;
    if (!block) {
        const at = hours.dayStart;
        block = { id: 'only', user_id: 'u1', title: 'Gym', goal_id: 'goal-0', date: DAYS[0] < now.date ? DAYS[0] : now.date, start_time: `${time(at)}:00`, end_time: `${time(at + 60)}:00`, block_type: 'goal', status: 'missed', is_locked: false, checklist: null, meta: null, commitment_id: null };
        blocks.push(block);
    }
    const db: any = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', sleep_end: time(wake), sleep_start: time(bed % 1440), morning_routine_mins: 30, wind_down_mins: windDown, bio_data: {} }],
        profile_preferences: buffer ? [{ user_id: 'u1', buffer_min: buffer }] : [], commitments, goals, schedule_blocks: structuredClone(blocks), coach_messages: [], coach_conversations: [], patch_runs: [], schedule_versions: [], todos: [], memory_facts: [],
    });
    const env = {
        supabase: db, userId: 'u1', conversation: { id: 'c', metadata: {} } as any, today: now.date, calendarDate: now.date, time: now.time, coachName: 'Donna',
        context: async () => { throw new Error('Not needed here'); },
    } as unknown as CoachEnv;
    return { db, env, blocks, block, goals, commitments, now, hours, random, isSport: goals.find(g => g.id === block.goal_id)?.category === 'body' };
}
