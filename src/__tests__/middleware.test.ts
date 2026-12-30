/** Prompt 100 section 1: a short outage is not "signed out", and not "a new account". */
import { NextRequest } from 'next/server';
import { AuthRetryableFetchError, AuthSessionMissingError } from '@supabase/supabase-js';
import { secureApiRoute, apiSuccess } from '@/lib/security/api-protection';
import { middleware } from '@/middleware';

let who: any, profile: any, renewed: any[] = [];
const client = () => ({
    auth: { getUser: async () => who },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => profile, single: async () => profile }) }) }),
});
jest.mock('@supabase/ssr', () => ({
    createServerClient: (_: string, __: string, { cookies }: any) => {
        const made = client();
        return { ...made, auth: { getUser: async () => { if (renewed.length) cookies.setAll(renewed); return who; } } };
    },
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => client() }));

const SESSION = 'sb-abc-auth-token.0=x';
const SAM = { data: { user: { id: 'u1' } }, error: null };
const AWAY = { data: { user: null }, error: new AuthRetryableFetchError('fetch failed', 0) };
const NOBODY = { data: { user: null }, error: new AuthSessionMissingError() };
const open = (path: string, cookie = SESSION) => middleware(new NextRequest(`http://localhost${path}`, { headers: { cookie } }));
const to = (res: Response) => res.headers.get('location')?.replace('http://localhost', '') ?? 'through';

beforeEach(() => {
    who = SAM; profile = { data: { onboarding_complete: true }, error: null }; renewed = [];
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('the profile', () => {
    it.each<[string, any, string]>([
        ['could not be read', { data: null, error: { message: 'timeout' } }, 'through'],
        ['there is none', { data: null, error: null }, '/onboarding'],
        ['not finished', { data: { onboarding_complete: false }, error: null }, '/onboarding'],
        ['finished', { data: { onboarding_complete: true }, error: null }, 'through'],
    ])('%s', async (_, answer, place) => {
        profile = answer;
        expect(to(await open('/app'))).toBe(place);
    });
    it('could not be read, on the way in: the app, not onboarding', async () => {
        profile = { data: null, error: { message: 'timeout' } };
        expect(to(await open('/login'))).toBe('/app');
    });
});

describe('who it is', () => {
    it.each<[string, any, string, string]>([
        ['Supabase is away, with a session', AWAY, SESSION, 'through'],
        ['Supabase is away, without one', AWAY, 'theme=dark', '/login'],
        ['Supabase is in trouble', { data: { user: null }, error: { status: 503 } }, SESSION, 'through'],
        ['not signed in', NOBODY, SESSION, '/login'],
        ['the session was refused', { data: { user: null }, error: { status: 403 } }, SESSION, '/login'],
    ])('%s', async (_, answer, cookie, place) => {
        who = answer;
        expect(to(await open('/app', cookie))).toBe(place);
    });
});

it.each(['/login', '/app'])('a renewed session goes along with the redirect from %s', async path => {
    renewed = [{ name: 'sb-abc-auth-token.0', value: 'new', options: { path: '/', maxAge: 99 } }];
    if (path === '/app') profile = { data: null, error: null };
    const res = await open(path);
    expect(to(res)).not.toBe('through');
    const cookies = res.headers.getSetCookie().join('\n');
    expect(cookies).toMatch(/sb-abc-auth-token\.0=new; Path=\/;.*Max-Age=99/);
    expect(cookies).toMatch(/csrf_token=/);
});

describe('an API route', () => {
    const call = () => secureApiRoute(async () => apiSuccess({}))(new NextRequest('http://localhost/api/goals'));
    it('says 503 when nobody could say who it is, and 401 when they are not signed in', async () => {
        who = AWAY;
        const res = await call();
        expect([res.status, (await res.json()).error.code]).toEqual([503, 'AUTH_UNAVAILABLE']);
        who = NOBODY;
        expect((await call()).status).toBe(401);
        who = SAM;
        expect((await call()).status).toBe(200);
    });
});
