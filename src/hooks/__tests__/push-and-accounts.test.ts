/** Prompt 100 section 2: notifications stop with the person who signed out. */
import { readFileSync } from 'fs';
import { isPushService } from '@/lib/push-hosts';

process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'AAAA';
let who = 'sam', reachable = true, made = 0, address: string | null = null;
/** address -> whose it is, as in the table */
let rows: Record<string, string> = {};
const stored = new Map<string, string>();
const api = {
    post: jest.fn(async (_: string, { endpoint }: any) => {
        if (rows[endpoint] && rows[endpoint] !== who) throw new ApiError(409, 'Conflict', {});
        rows[endpoint] = who;
    }),
    delete: jest.fn((_: string, { endpoint }: any) => reachable ? Promise.resolve(void delete rows[endpoint]) : new Promise<void>(() => {})),
};
class ApiError extends Error { constructor(public status: number, _: string, __: any) { super(); } }
jest.mock('@/lib/api-client', () => ({ get apiClient() { return api; }, get ApiError() { return ApiError; } }));
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session: { user: { id: who } } } }) } }) }));

const current = () => address && { endpoint: address, toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => { address = null; return true; } };
const pushManager = { getSubscription: async () => current(), subscribe: async () => { address = `https://fcm.googleapis.com/${++made}`; return current(); } };
const goes: string[] = [];
const localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) };
Object.assign(globalThis, {
    window: { PushManager: 1, Notification: 1, localStorage, atob, location: { replace: (to: string) => goes.push(to) } },
    localStorage, Notification: { permission: 'granted' },
});
Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker: { ready: Promise.resolve({ pushManager }) } }, configurable: true });

import { ensurePushSubscription, removePushSubscription } from '../use-notifications';
import { leaveFor } from '../use-account-watch';

beforeEach(() => { who = 'sam'; reachable = true; address = null; rows = {}; stored.clear(); jest.clearAllMocks(); jest.spyOn(console, 'warn').mockImplementation(() => {}); });

it('a relaunch sends nothing again', async () => {
    await ensurePushSubscription();
    await ensurePushSubscription();
    expect(api.post).toHaveBeenCalledTimes(1);
});

it('signing out removes the address here and on the server', async () => {
    await ensurePushSubscription();
    await removePushSubscription();
    expect([address, rows]).toEqual([null, {}]);
});

it('signing out without a network still makes the address dead', async () => {
    await ensurePushSubscription();
    reachable = false;
    await removePushSubscription(20);
    expect(address).toBeNull();
});

it('somebody else on this device gets an address of their own', async () => {
    await ensurePushSubscription();
    const old = address!;
    who = 'riya';
    expect(await ensurePushSubscription()).toBe(true);
    expect(address).not.toBe(old);
    expect(rows[address!]).toBe('riya');
});

it('a session that ended by itself unsubscribes this device before the page leaves', async () => {
    await ensurePushSubscription();
    leaveFor('/login');
    expect(goes).toEqual([]);
    await new Promise(r => setTimeout(r, 10));
    expect([address, goes]).toEqual([null, ['/login']]);
});

it.each([
    ['https://fcm.googleapis.com/fcm/send/abc', true],
    ['https://web.push.apple.com/QK', true],
    ['https://updates.push.services.mozilla.com/wpush/v2/a', true],
    ['https://wns2-sg2p.notify.windows.com/w/?token=a', true],
    ['http://169.254.169.254/latest/meta-data', false],
    ['http://fcm.googleapis.com/a', false],
    ['https://fcm.googleapis.com.evil.com/a', false],
    ['https://evil.com/fcm.googleapis.com', false],
    ['https://fcm.googleapis.com@evil.com/', false],
    ['https://notify.windows.com.evil.com/', false],
    ['https://fcm.googleapis.com:8080/', false],
    ['nonsense', false],
])('%s: %s', (url, ok) => expect(isPushService(url)).toBe(ok));

it('the edge function has the same list, and asks who calls it', () => {
    const at = 'supabase/functions/send-notifications';
    expect(readFileSync(`${at}/push-hosts.ts`, 'utf8')).toBe(readFileSync('src/lib/push-hosts.ts', 'utf8'));
    const code = readFileSync(`${at}/index.ts`, 'utf8');
    expect(code).toMatch(/isPushService\(t\.endpoint\)/);
    expect(code.indexOf('status: 401')).toBeLessThan(code.indexOf('createClient(supabaseUrl'));
});
