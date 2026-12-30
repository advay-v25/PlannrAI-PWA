/** Prompt 100 section 3: doors that were open wider than needed. */
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { NextRequest } from 'next/server';
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { PatchService } from '@/lib/services/patch-service';
import { preferencesFrom } from '@/lib/settings-schema';
import { isAllowedOrigin } from '../origins';
import { apiSuccess, secureApiRoute } from '../api-protection';
import { GET as healthAI } from '@/app/api/health/ai/route';

jest.mock('@/lib/supabase/server', () => ({
    createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }),
}));
const env = { ...process.env };
beforeEach(() => { for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => { process.env = { ...env }; jest.restoreAllMocks(); });

it.each<[string, string, boolean]>([
    ['https://plannrai.in', 'plannrai.in', true],
    ['https://www.plannrai.in', 'plannrai.in', true],
    ['https://plannr-ai-evil.vercel.app', 'plannrai.in', false],
    ['https://plannr-ai-mine.vercel.app', 'plannr-ai-git-x.vercel.app', true],
    ['http://localhost:9999', 'plannrai.in', false],
    ['http://localhost:3456', 'localhost:3456', true],
    ['http://localhost:9999', 'localhost:3456', true],
    ['https://localhost.evil.com', 'localhost:3456', false],
    ['null', 'plannrai.in', false],
])('from %s at %s: %s', (origin, host, ok) => {
    process.env.VERCEL_URL = 'plannr-ai-mine.vercel.app';
    expect(isAllowedOrigin(origin, host)).toBe(ok);
});

describe('the wrapper', () => {
    const post = (body: any) => new NextRequest('http://localhost/api/x', {
        method: 'POST', body, headers: { cookie: 'csrf_token=t', 'x-csrf-token': 't' }, ...({ duplex: 'half' } as object),
    });
    const route = secureApiRoute(async ({ params }, body) => apiSuccess({ params, body }), { skipRateLimit: true });

    it('stops reading a body in pieces at the limit', async () => {
        let pieces = 0;
        const body = new ReadableStream({ pull(c) { pieces++; c.enqueue(new Uint8Array(1024 * 1024).fill(32)); if (pieces === 50) c.close(); } });
        expect((await route(post(body))).status).toBe(413);
        expect(pieces).toBeLessThan(6);
    });

    it('reads one in pieces that is short, also when a letter is cut in two', async () => {
        const bytes = new TextEncoder().encode('{"a":"é"}');
        const body = new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 7)); c.enqueue(bytes.slice(7)); c.close(); } });
        expect((await (await route(post(body))).json()).data.body).toEqual({ a: 'é' });
    });

    it('waits for the params', async () => {
        expect((await (await route(post('{}'), { params: Promise.resolve({ id: '5' }) })).json()).data.params).toEqual({ id: '5' });
    });
});

it('health/ai: without a secret nobody gets in', async () => {
    delete process.env.CRON_SECRET;
    const ask = (secret: string) => healthAI(new NextRequest('http://localhost/api/health/ai', { headers: { authorization: `Bearer ${secret}` } }));
    expect((await ask('undefined')).status).toBe(401);
    process.env.CRON_SECRET = 's';
    process.env.GROQ_API_KEY = 'made-up';
    expect((await ask('s')).status).toBe(200);
});

describe('settings the coach writes', () => {
    it('drops what it does not know, and refuses a wrong value', () => {
        expect(preferencesFrom({ wake_time: '06:30', user_id: 'u2', nonsense: 1 })).toEqual({ wake_time: '06:30' });
        expect(() => preferencesFrom({ wake_time: 'early' })).toThrow('wake_time');
        expect(() => preferencesFrom({ is_admin: true })).toThrow('no such setting');
    });

    it('saves nothing when a value is wrong, and undo puts back what was there, also when that is empty', async () => {
        const db = fakeSupabase({ profile_preferences: [{ user_id: 'u1', wake_time: '07:00', max_daily_load_min: null }], patch_runs: [], profiles: [{ id: 'u1' }], schedule_blocks: [] });
        const apply = (fields: any) => PatchService.applyPatch('u1', { ops: [{ op: 'update_settings', fields }] } as any, db as any, 'coach');
        expect(await apply({ wake_time: 'early' })).toMatchObject({ success: false });
        const done = await apply({ wake_time: '06:00', max_daily_load_min: 300, nonsense: 1 });
        expect(db.tables.profile_preferences[0]).toMatchObject({ wake_time: '06:00', max_daily_load_min: 300 });
        expect(await PatchService.undoPatch('u1', done.undo_token!, db as any)).toMatchObject({ success: true });
        expect(db.tables.profile_preferences[0]).toEqual({ user_id: 'u1', wake_time: '07:00', max_daily_load_min: null });
    });
});

it("no route answers with the database's own words", () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap(f => {
        const path = join(dir, f);
        return statSync(path).isDirectory() ? (f === '__tests__' ? [] : files(path)) : f === 'route.ts' ? [path] : [];
    });
    const found = files('src/app/api').flatMap(path => readFileSync(path, 'utf8').split('\n')
        .filter(line => /(?:apiError|apiFail|apiSuccess|unavailable)\(.*(?:\b(?:e|err|error)|[a-z]Error)\??\.message/.test(line) && !/validation\.error|parsed\.error/.test(line))
        .map(line => `${path}: ${line.trim()}`));
    expect(found).toEqual([]);
});

it('the pages may not run scripts from any vercel.app', async () => {
    const [{ headers }] = await require('../../../../next.config.js').headers();
    const policy = headers.find((h: any) => h.key === 'Content-Security-Policy').value;
    expect(policy).not.toMatch(/vercel/);
    expect(policy).toMatch(/base-uri 'self'; object-src 'none'; form-action 'self'/);
});
