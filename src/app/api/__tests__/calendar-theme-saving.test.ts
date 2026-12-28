/** Prompt 75: the calendar's theme is saved beside the coach's and its name, and none may wipe another. */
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

const OCEAN = { color: 'ocean', background: 'gradient' };
const PLUM = { color: 'plum', background: 'solid' };
const setup = (bio_data: Record<string, unknown> = {}) => fakeSupabase({
    profiles: [{ id: 'u1', bio_data }, { id: 'u2', bio_data: { coach_name: 'Leo' } }],
    profile_preferences: [{ user_id: 'u1', wake_time: '07:00' }], schedule_blocks: [], habit_stacks: [],
});
type Db = ReturnType<typeof setup>;
type Handler = (context: object, body?: unknown) => Promise<{ error?: unknown; preferences: Record<string, unknown> }>;
const save = (db: Db, body: unknown) => (update as unknown as Handler)({ userId: 'u1', supabase: db }, body);
const bio = (db: Db) => JSON.parse(JSON.stringify(db.tables.profiles[0].bio_data)); // undefined is not stored

beforeEach(() => { for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

it('keeps everything else, and is not a schedule change', async () => {
    const db = setup({ coach_name: 'Max', chat_theme: PLUM });
    expect((await save(db, { calendar_theme: OCEAN })).preferences).toEqual({ calendar_theme: OCEAN });
    expect(bio(db)).toEqual({ coach_name: 'Max', chat_theme: PLUM, calendar_theme: OCEAN });
    expect(db.tables.profiles[1].bio_data).toEqual({ coach_name: 'Leo' });
});

it('keeps all three when both themes and the name are saved at the same moment', async () => {
    // Like the database's trigger: every write gets its own time, also within one millisecond
    let tick = 0;
    jest.spyOn(Date.prototype, 'toISOString').mockImplementation(() => `2026-12-25T10:00:01.${String(++tick).padStart(6, '0')}+00:00`);
    const db = setup({ failure_modes: ['none'] });
    const results = await Promise.all([save(db, { calendar_theme: OCEAN }), save(db, { chat_theme: PLUM }), save(db, { coach_name: 'Ada' })]);
    expect(results.every(r => !r.error)).toBe(true);
    expect(bio(db)).toEqual({ failure_modes: ['none'], calendar_theme: OCEAN, chat_theme: PLUM, coach_name: 'Ada' });
});

it('takes both themes in one request', async () => {
    const db = setup();
    expect((await save(db, { calendar_theme: OCEAN, chat_theme: PLUM })).preferences).toEqual({ calendar_theme: OCEAN, chat_theme: PLUM });
    expect(bio(db)).toEqual({ calendar_theme: OCEAN, chat_theme: PLUM });
});

it.each([null, 'ocean', { color: 'ocean', background: 'none' }, { color: 'ocean', background: 'red;}' }])('%j goes back to the default', async calendar_theme => {
    const db = setup({ chat_theme: PLUM, calendar_theme: OCEAN });
    expect((await save(db, { calendar_theme })).preferences.calendar_theme).toBeNull();
    expect(bio(db)).toEqual({ chat_theme: PLUM });
});

it('is checked again when read', async () => {
    const read = async (calendar_theme: unknown) => {
        mockDb.current = { ...setup({ calendar_theme }), auth: { getUser: async () => ({ data: { user: null } }) } };
        return (await (me as unknown as Handler)({ userId: 'u1' })).preferences.calendar_theme;
    };
    expect(await read({ ...OCEAN, extra: 'x' })).toEqual(OCEAN);
    expect(await read({ color: 'ocean', background: 'url(x)' })).toBeNull();
    expect(await read(undefined)).toBeNull();
});
