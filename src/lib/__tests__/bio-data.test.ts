/** Prompt 67: bio_data is saved whole, so of two writes at the same moment the second could undo the first. */
import { updateBioData, updateProfileRow } from '../bio-data';
import { fakeSupabase } from '@/test-utils/fake-supabase';

const setup = (updated_at: string | null = '2026-12-24T10:00:00+00:00') =>
    fakeSupabase({ profiles: [{ id: 'u1', updated_at, bio_data: { failure_modes: ['none'] }, body_preferences: { chronotype: 'owl' } }] });
const row = (db: ReturnType<typeof setup>) => db.tables.profiles[0];

/** Like the database's trigger: every write gets its own time. */
let tick = 0;
beforeEach(() => { jest.spyOn(Date.prototype, 'toISOString').mockImplementation(() => `2026-12-24T10:00:01.${String(++tick).padStart(6, '0')}+00:00`); });
afterEach(() => { jest.restoreAllMocks(); });

it.each<[string, string | null | undefined]>([['a time', undefined], ['no time yet', null]])('two changes at once are both kept (%s)', async (_what, updated_at) => {
    const db = setup(updated_at);
    const results = await Promise.all([
        updateBioData(db, 'u1', () => ({ chat_theme: 'x' })),
        updateBioData(db, 'u1', () => ({ coach_name: 'Max' })),
        updateProfileRow(db, 'u1', ({ bio_data }) => ({ bio_data: { ...bio_data, needs_rescheduling: true }, sleep_start: '22:00' })),
    ]);
    expect(results).toEqual([{ error: null }, { error: null }, { error: null }]);
    expect(row(db)).toMatchObject({ sleep_start: '22:00', body_preferences: { chronotype: 'owl' } });
    expect(row(db).bio_data).toEqual({ failure_modes: ['none'], chat_theme: 'x', coach_name: 'Max', needs_rescheduling: true });
});

it('still writes when the row never stays the same', async () => {
    const db = setup();
    let reads = 0;
    const { error } = await updateBioData(db, 'u1', () => {
        reads++;
        row(db).updated_at = `changed ${reads}`;
        return { coach_name: 'Max' };
    });
    expect(error).toBeNull();
    expect(reads).toBe(5);
    expect(row(db).bio_data.coach_name).toBe('Max');
});

it('writes nothing for null', async () => {
    const db = setup();
    const before = structuredClone(db.tables);
    expect(await updateBioData(db, 'u1', () => null)).toEqual({ error: null });
    expect(db.tables).toEqual(before);
});
