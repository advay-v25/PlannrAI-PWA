import { fakeSupabase } from '@/test-utils/fake-supabase';
import { copyWeekForward } from '../week-copy';

/** Prompt 72 §4: rescheduling is a one-off, so next week looks as if it never happened. */

const [MON, WED, NEXT_TUE, NEXT_MON] = ['2026-12-14', '2026-12-16', '2026-12-22', '2026-12-21'];
let n = 0;
const block = (title: string, date: string, start: string, end: string, extra = {}) => ({
    id: `b${++n}`, user_id: 'u1', title, date, start_time: start, end_time: end, block_type: 'goal', goal_id: title, status: 'done', pillar: null, checklist: null, meta: null, ...extra,
});
const was = (date: string, start_time: string, end_time: string, from = date) =>
    ({ meta: { rescheduled_from: from, rescheduled_first: { date, start_time, end_time } } });
const copy = async (blocks: any[]) => {
    const res = await copyWeekForward({
        supabase: fakeSupabase({ schedule_blocks: blocks }), userId: 'u1', sourceWeekStart: MON, targetWeekStart: NEXT_MON,
        changes: [], weekIsOvercommitted: false, windDownMins: 1380, wakeMins: 420, bioBlocks: [], bufferMins: 15,
    });
    return res.blocks.map(b => `${b.title} ${b.date} ${b.start_time}-${b.end_time}`);
};
const reading = () => block('Reading', '2026-12-15', '20:00', '21:00');
const plain = ['Gym 2026-12-21 09:00-10:00', 'Reading 2026-12-22 20:00-21:00'];

it.each([
    ['not rescheduled', () => block('Gym', MON, '09:00', '10:00', { status: 'missed' })],
    ['moved within the week, and done', () => block('Gym', WED, '18:00', '19:00', was(MON, '09:00', '10:00'))],
    ['shortened as well', () => block('Gym', WED, '18:00', '18:30', was(MON, '09:00', '10:00'))],
    ['moved into the next week', () => block('Gym', NEXT_TUE, '18:00', '19:00', { status: 'planned', ...was(MON, '09:00', '10:00') })],
    ['missed again and moved again', () => block('Gym', NEXT_TUE, '18:00', '19:00', { status: 'planned', ...was(MON, '09:00', '10:00', WED) })],
])('%s: the same next week', async (_name, gym) => {
    expect(await copy([gym(), reading()])).toEqual(plain);
});

it('one that came from an earlier week is no extra session', async () => {
    expect(await copy([block('Gym', WED, '18:00', '19:00', was('2026-12-13', '09:00', '10:00')), reading()])).toEqual([plain[1]]);
});

it('ordinary blocks of the weeks after it do not count', async () => {
    expect(await copy([reading(), block('Gym', NEXT_TUE, '18:00', '19:00')])).toEqual([plain[1]]);
});
