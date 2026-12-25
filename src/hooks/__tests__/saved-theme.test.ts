/** Prompt 75: the coach and the calendar each save their theme by themselves, and neither undoes the other. */
interface Profile { id: string; bio_data: Record<string, unknown> }
const mockStore = { profile: null as Profile | null, updateProfile: (changes: Partial<Profile>) => { mockStore.profile = { ...mockStore.profile!, ...changes }; } };
jest.mock('@/stores', () => ({ useUserStore: Object.assign(() => undefined, { getState: () => mockStore }) }));
const mockPost = jest.fn();
jest.mock('@/lib/api-client', () => ({ apiClient: { post: (...args: unknown[]) => mockPost(...args) } }));
const mockSession = { userId: 'u1' };
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session: { user: { id: mockSession.userId } } } }) } }) }));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));

import { createSavedTheme } from '../saved-theme';
import { cleanCalendarTheme, type CalendarTheme } from '@/lib/calendar-themes';
import { cleanChatTheme, type ChatTheme } from '@/lib/chat-themes';

const OCEAN: CalendarTheme = { color: 'ocean', background: 'gradient' };
const GOLD: CalendarTheme = { color: 'gold', background: 'solid' };
const PLUM: ChatTheme = { color: 'plum', background: 'none' };

let chat: ReturnType<typeof createSavedTheme<ChatTheme>>;
let calendar: ReturnType<typeof createSavedTheme<CalendarTheme>>;
let stored: Record<string, string>;

beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    stored = {};
    Object.assign(globalThis, { localStorage: { getItem: (k: string) => stored[k] ?? null, setItem: (k: string, v: string) => { stored[k] = v; } } });
    mockStore.profile = { id: 'u1', bio_data: { coach_name: 'Max' } };
    mockSession.userId = 'u1';
    mockPost.mockReset().mockResolvedValue({});
    chat = createSavedTheme({ field: 'chat_theme', storageKey: 'chat', name: 'chat theme', clean: cleanChatTheme });
    calendar = createSavedTheme({ field: 'calendar_theme', storageKey: 'calendar', name: 'calendar theme', clean: cleanCalendarTheme });
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it('keeps both when one is changed while the other is being saved', async () => {
    let finish = () => {};
    mockPost.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    chat.choose('u1', PLUM);
    await jest.advanceTimersByTimeAsync(600);
    calendar.choose('u1', OCEAN);
    await jest.advanceTimersByTimeAsync(600); // does not wait for the first
    expect(mockPost.mock.calls.map(c => c[1])).toEqual([{ chat_theme: PLUM }, { calendar_theme: OCEAN }]);
    finish();
    await jest.advanceTimersByTimeAsync(600);
    expect(mockStore.profile!.bio_data).toEqual({ coach_name: 'Max', chat_theme: PLUM, calendar_theme: OCEAN });
    expect([chat.current('u1'), calendar.current('u1')]).toEqual([PLUM, OCEAN]);
});

it('saves the last of several quick choices, once', async () => {
    for (const theme of [OCEAN, null, GOLD]) calendar.choose('u1', theme);
    expect(JSON.parse(stored['calendar:u1'])).toMatchObject({ theme: GOLD, unsaved: true }); // at once, in case the page closes
    await jest.advanceTimersByTimeAsync(600);
    expect(mockPost.mock.calls.map(c => c[1])).toEqual([{ calendar_theme: GOLD }]);
    expect(JSON.parse(stored['calendar:u1'])).toMatchObject({ theme: GOLD, unsaved: false });
});

it('shows a choice that could not be saved, but not to someone else', async () => {
    mockPost.mockRejectedValue(new Error('offline'));
    calendar.choose('u1', OCEAN);
    await jest.advanceTimersByTimeAsync(600);
    expect(calendar.current('u1')).toEqual(OCEAN);
    expect(calendar.current('u2')).toBeNull();
});

it('does not save to the account of whoever has signed in since', async () => {
    calendar.choose('u1', OCEAN);
    mockSession.userId = 'u2';
    await jest.advanceTimersByTimeAsync(600);
    expect(mockPost).not.toHaveBeenCalled();
});
