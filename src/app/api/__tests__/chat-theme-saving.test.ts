/** Prompt 64: the look of the chat lives in bio_data beside other things, and none may wipe another. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: unknown) => handler,
    apiSuccess: (data: unknown) => data,
    apiError: (error: unknown, status: number) => ({ error, status }),
}));
const mockDb: { current: unknown } = { current: null };
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => mockDb.current }));

import { POST as update } from '../settings/update/route';
import { GET as me } from '../profile/me/route';

const OTHERS = { coach_name: 'Max', failure_modes: ['none'] };
const PLUM = { color: 'plum', background: 'solid' };
const setup = (bio_data: Record<string, unknown> = OTHERS) => fakeSupabase({
    profiles: [{ id: 'u1', bio_data }, { id: 'u2', bio_data: { coach_name: 'Leo' } }],
    profile_preferences: [{ user_id: 'u1', wake_time: '07:00', sleep_start: '23:00' }],
    schedule_blocks: [], habit_stacks: [],
});
type Db = ReturnType<typeof setup>;
type Handler = (context: object, body?: unknown) => Promise<{ error?: unknown; status?: number; preferences: Record<string, unknown> }>;
const save = (db: Db, body: unknown) => (update as unknown as Handler)({ userId: 'u1', supabase: db }, body);
const bio = (db: Db) => JSON.parse(JSON.stringify(db.tables.profiles[0].bio_data)); // undefined is not stored

beforeEach(() => { for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

it('keeps everything else, and is not a schedule change', async () => {
    const db = setup();
    const res = await save(db, { chat_theme: PLUM });
    expect(res.preferences.chat_theme).toEqual(PLUM);
    expect(bio(db)).toEqual({ ...OTHERS, chat_theme: PLUM });
    expect(db.tables.profile_preferences[0]).toEqual({ user_id: 'u1', wake_time: '07:00', sleep_start: '23:00' });
    expect(db.tables.profiles[1].bio_data).toEqual({ coach_name: 'Leo' });
});

it('works before there is a preferences row', async () => {
    const db = setup();
    db.tables.profile_preferences.length = 0;
    await save(db, { chat_theme: PLUM });
    expect(bio(db).chat_theme).toEqual(PLUM);
});

it.each([null, 'plum', { color: 'pink', background: 'solid' }, { color: 'plum', background: 'red;}' }])('%j goes back to the default', async chat_theme => {
    const db = setup({ ...OTHERS, chat_theme: PLUM });
    expect((await save(db, { chat_theme })).preferences.chat_theme).toBeNull();
    expect(bio(db)).toEqual(OTHERS);
});

it('saves with a name and a bedtime in one request', async () => {
    const db = setup();
    await save(db, { chat_theme: PLUM, coach_name: 'Ada', sleep_start: '22:00' });
    expect(bio(db)).toMatchObject({ chat_theme: PLUM, coach_name: 'Ada', needs_rescheduling: true, failure_modes: ['none'] });
    expect(db.tables.profile_preferences[0]).toEqual({ user_id: 'u1', wake_time: '07:00', sleep_start: '22:00' });
});

it('a new name or bedtime keeps the theme', async () => {
    const db = setup({ chat_theme: PLUM });
    await save(db, { coach_name: 'Ada' });
    await save(db, { sleep_start: '22:00' });
    expect(bio(db)).toMatchObject({ chat_theme: PLUM, coach_name: 'Ada' });
});

it('writes nothing with a bad name', async () => {
    const db = setup();
    expect(await save(db, { chat_theme: PLUM, coach_name: '{x}' })).toMatchObject({ status: 400 });
    expect(bio(db)).toEqual(OTHERS);
});

it('is checked again when read', async () => {
    const read = async (chat_theme: unknown) => {
        mockDb.current = { ...setup({ chat_theme }), auth: { getUser: async () => ({ data: { user: null } }) } };
        return (await (me as unknown as Handler)({ userId: 'u1' })).preferences.chat_theme;
    };
    expect(await read({ ...PLUM, extra: 'x' })).toEqual(PLUM);
    expect(await read({ color: 'plum', background: 'url(x)' })).toBeNull();
    expect(await read(undefined)).toBeNull();
});

it('keeps both when the name and the theme are saved at the same moment', async () => {
    const db = setup();
    const results = await Promise.all([save(db, { chat_theme: PLUM }), save(db, { coach_name: 'Ada', sleep_start: '22:00' })]);
    expect(results.every(r => !r.error)).toBe(true);
    expect(bio(db)).toMatchObject({ chat_theme: PLUM, coach_name: 'Ada', failure_modes: ['none'], needs_rescheduling: true });
});
