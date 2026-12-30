/** Prompt 100 section 4: limits that fit. */
import { NextRequest } from 'next/server';
import { callAI } from '@/lib/ai/unified-client';
import { apiError, apiSuccess, secureApiRoute } from '../api-protection';
import { checkRateLimit } from '../rate-limiter';

let who = 0;
jest.mock('@/lib/supabase/server', () => ({
    createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: `u${who}` } }, error: null }) } }),
}));
const env = { ...process.env };
let said: string[];
beforeEach(() => {
    who++;
    said = [];
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation((...a) => void said.push(a.join(' ')));
    for (const key of Object.keys(process.env)) if (/_API_KEY|UPSTASH/.test(key)) delete process.env[key];
});
afterEach(() => { process.env = { ...env }; jest.restoreAllMocks(); });

const get = (route: any) => route(new NextRequest('http://localhost/api/x'));

describe('all AI of one person together', () => {
    const asks = secureApiRoute(async () => {
        const [first] = [await callAI({ prompt: 'x' }), await callAI({ prompt: 'y' })];
        return first.error === 'AI limit reached' ? apiError('No AI', 500) : apiSuccess({});
    });
    const withFallback = secureApiRoute(async () => apiSuccess({ from: (await callAI({ prompt: 'x' })).error === 'AI limit reached' ? 'rules' : 'ai' }));
    const without = secureApiRoute(async () => apiSuccess({}));

    it('20 a minute, each request once; then the route says so, or answers without the AI', async () => {
        for (let n = 0; n < 20; n++) expect((await get(asks)).status).toBe(200);
        const res = await get(asks);
        expect([res.status, (await res.json()).error.message]).toEqual([429, 'AI limit reached. Try again in a while.']);
        expect((await (await get(withFallback)).json()).data).toEqual({ from: 'rules' });
        who++;
        expect((await get(asks)).status).toBe(200);
    });

    it('an answer that needed no AI does not count', async () => {
        for (let n = 0; n < 30; n++) await get(without);
        expect((await get(asks)).status).toBe(200);
    });
});

describe('counting at Upstash', () => {
    beforeEach(() => { process.env.UPSTASH_REDIS_REST_URL = 'https://counts.test'; process.env.UPSTASH_REDIS_REST_TOKEN = 'made-up'; });
    const threeTimes = async (key: string) => { for (let n = 0; n < 3; n++) await checkRateLimit(key, 'briefing'); return (await checkRateLimit(key, 'briefing')).allowed; };

    it('counts in memory when it hangs, after 1.5 seconds', async () => {
        jest.spyOn(globalThis, 'fetch').mockImplementation((_, init) => new Promise((_, no) => init!.signal!.addEventListener('abort', () => no(new Error('aborted')))));
        const start = Date.now();
        expect((await checkRateLimit('hangs', 'briefing')).allowed).toBe(true);
        expect(Date.now() - start).toBeLessThan(2500);
    });

    it('counts in memory when the answer holds no count', async () => {
        jest.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ error: 'max requests' }));
        expect(await threeTimes('no-count')).toBe(false);
    });

    it('counts in memory without its settings, and says so once', async () => {
        delete process.env.UPSTASH_REDIS_REST_URL;
        Object.assign(process.env, { NODE_ENV: 'production' });
        expect(await threeTimes('no-settings')).toBe(false);
        expect(said.filter(line => line.includes('IS MISSING'))).toHaveLength(1);
    });
});
