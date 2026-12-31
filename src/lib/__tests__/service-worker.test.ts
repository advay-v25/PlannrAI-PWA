/** public/sw.js, run with a made-up store and network: what it keeps, and what it answers. */
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const SITE = 'https://plannrai.in';
const source = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');

function start() {
    const store = new Map<string, any>();
    const handlers: Record<string, (event: any) => void> = {};
    const at = (request: any) => new URL(request.url ?? request, SITE).href;
    const cache = {
        addAll: async (urls: string[]) => { urls.forEach(url => store.set(at(url), { body: 'basic' })); },
        put: async (request: any, response: any) => { store.set(at(request), response); },
        keys: async () => [...store.keys()].map(url => ({ url })),
        delete: async (request: any) => store.delete(at(request)),
    };
    const network = jest.fn(async (request: any): Promise<any> => {
        const response = { status: 200, type: 'basic', redirected: false, body: `new ${at(request)}`, clone: () => response };
        return response;
    });
    const windows: any[] = [];
    const self = {
        location: new URL(SITE), skipWaiting() {}, registration: {},
        addEventListener: (type: string, handler: any) => { handlers[type] = handler; },
        clients: { claim: async () => undefined, matchAll: async () => windows, openWindow: jest.fn(async () => undefined) },
    };
    vm.runInNewContext(source, {
        self, URL, fetch: network, Response: { error: () => ({ type: 'error' }) },
        caches: { open: async () => cache, match: async (request: any) => store.get(at(request)), keys: async () => [], delete: async () => true },
    });
    /** Sends an event and waits for all of it. `undefined`: left to the browser. */
    const send = async (type: string, event: any) => {
        const waiting: Promise<unknown>[] = [];
        let answer: any;
        handlers[type]({ ...event, waitUntil: (p: Promise<unknown>) => { waiting.push(p); }, respondWith: (p: Promise<unknown>) => { answer = p; } });
        const result = await answer;
        for (let i = 0; i < waiting.length; i++) await waiting[i];
        return result;
    };
    const get = (url: string, mode = 'cors', headers: Record<string, string> = {}, method = 'GET') =>
        send('fetch', { request: { url: at(url), mode, method, headers: new Headers(headers) } });
    const stored = () => [...store.keys()].map(url => url.replace(SITE, '')).sort();
    return { store, network, windows, self, send, get, open: (url: string) => get(url, 'navigate'), stored };
}

const BASICS = ['/icons/app-light-192.png', '/icons/app-light-512.png', '/icons/badge-96.png', '/manifest.json', '/offline.html'];
let sw: ReturnType<typeof start>;
beforeEach(async () => { sw = start(); await sw.send('install', {}); });

it.each(['/app', '/app/goals', '/auth/callback?code=x', '/onboarding', '/login', '/reset-password', '/set-password?next=/app', '/?code=x', '/legal/terms?token=x'])(
    '%s opens and is not stored', async url => {
        expect((await sw.open(url)).status).toBe(200);
        expect(sw.stored()).toEqual(BASICS);
    });

it.each([['/app/goals?_rsc=abc', {}], ['/', { RSC: '1' }], ['/api/goals', {}], ['https://example.com/a.png', {}]])('%s is left to the browser', async (url, headers) => {
    expect(await sw.get(url, 'cors', headers)).toBeUndefined();
    expect(sw.network).not.toHaveBeenCalled();
});

it('a public page is stored, but not one that failed or was sent on', async () => {
    await sw.open('/legal/terms');
    const normal = sw.network.getMockImplementation()!;
    for (const bad of [{ status: 404 }, { status: 500 }, { redirected: true }, { type: 'opaque' }]) {
        sw.network.mockImplementationOnce(async request => ({ ...(await normal(request)), ...bad }));
        await sw.open('/legal/privacy');
    }
    expect(sw.stored()).toEqual([...BASICS, '/legal/terms'].sort());
});

it('files of a version come from the store, a fixed name is refreshed for the next time', async () => {
    for (const url of ['/_next/static/a.js', '/some-picture.png']) sw.store.set(SITE + url, { body: 'old' });
    expect((await sw.get('/_next/static/a.js')).body).toBe('old');
    expect(sw.network).not.toHaveBeenCalled();
    expect((await sw.get('/some-picture.png')).body).toBe('old');
    expect((await sw.get('/some-picture.png')).body).toContain('new');
});

it('without internet: what is stored, our own page, or an error', async () => {
    await sw.open('/legal/terms');
    sw.network.mockRejectedValue(new Error('offline'));
    expect((await sw.open('/legal/terms')).body).toContain('/legal/terms');
    expect(await sw.open('/app/goals')).toBe(sw.store.get(`${SITE}/offline.html`));
    expect(await sw.get('/other.png')).toEqual({ type: 'error' });
});

it('signing out leaves only what is always there', async () => {
    await sw.open('/legal/terms');
    await sw.get('/some-picture.png');
    await sw.send('message', { data: { type: 'signed-out' } });
    expect(sw.stored()).toEqual(BASICS);
});

describe('pressing a notification', () => {
    const press = (url: unknown, action = '') => sw.send('notificationclick', { action, notification: { close() {}, data: { url } } });
    const open = (url: string) => {
        const did: string[] = [];
        sw.windows.push({ url: SITE + url, focus: async () => { did.push('focus'); }, navigate: async (to: string) => { did.push(to.replace(SITE, '')); } });
        return did;
    };

    it.each([
        ['/app/calendar', ['focus', '/app/calendar']], ['/app/goals', ['focus']], [undefined, ['focus', '/app']],
        ['https://example.com/x', ['focus', '/app']], ['//example.com', ['focus', '/app']], ['javascript:alert(1)', ['focus', '/app']],
    ])('%s, with the app open on Goals', async (url, expected) => {
        const did = open('/app/goals');
        await press(url);
        expect(did).toEqual(expected);
    });

    it('with the app closed it opens on that page', async () => {
        open('/legal/terms');
        await press('/app/tasks');
        expect(sw.self.clients.openWindow).toHaveBeenCalledWith(`${SITE}/app/tasks`);
    });

    it('Dismiss opens nothing', async () => {
        await press('/app/tasks', 'dismiss');
        expect(sw.self.clients.openWindow).not.toHaveBeenCalled();
    });
});
