/** Prompt 96: a wrong or empty question gets a plain answer, and nothing is called done or complete when it is not. */
import { NextRequest } from 'next/server';
import { fakeSupabase } from '@/test-utils/fake-supabase';

let db: any;
jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('@/lib/security/rate-limiter', () => ({ checkMultipleRateLimits: async () => ({ allowed: true }), createRateLimitHeaders: () => ({}), getClientIP: () => 'ip' }));
jest.mock('@/lib/security/audit-logger', () => new Proxy({}, { get: () => jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ ...db, auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }) }));
const applyPatch = jest.fn();
jest.mock('@/lib/services/patch-service', () => ({ PatchService: { applyPatch: (...a: any[]) => applyPatch(...a) } }));
jest.mock('@/lib/weekly-review/server-gate', () => ({ gateReviewWindow: async () => ({ ok: true, weekStart: '2026-12-21', weekEnd: '2026-12-27' }) }));
jest.mock('@/lib/ai/ai-service', () => ({ executeAI: jest.fn() }));

import { secureApiRoute, apiSuccess } from '@/lib/security/api-protection';
import { POST as todos } from '../todos/route';
import { PUT as profile } from '../profile/route';
import { POST as execute } from '../weekly-review/execute/route';
import { GET as exportData } from '../settings/export-data/route';

const ID = '11111111-1111-4111-8111-111111111111';
const call = async (route: any, body?: string, method = 'POST') => {
    const res = await route(new NextRequest('http://x/api/x', {
        method, ...(method === 'GET' ? {} : { body }), headers: { 'x-csrf-token': 't', cookie: 'csrf_token=t' },
    }));
    return { status: res.status, body: await res.json() };
};

beforeEach(() => {
    db = fakeSupabase({ profiles: [{ id: 'u1', timezone: 'Asia/Kolkata' }], todos: [{ id: ID, user_id: 'u1', title: 'Milk' }] });
    applyPatch.mockReset();
    for (const kind of ['log', 'warn', 'error'] as const) jest.spyOn(console, kind).mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

it('an empty body is an empty question, and null or 5 is a wrong one', async () => {
    const route = secureApiRoute(async (_context, body) => apiSuccess({ name: (body as any).name ?? 'none' }));
    expect(await call(route, '')).toMatchObject({ status: 200 });
    for (const body of ['null', '5', '"x"']) expect(await call(route, body)).toMatchObject({ status: 400 });
});

it('a note on a day that does not exist is refused, and a note that is gone says so', async () => {
    expect((await call(todos, JSON.stringify({ action: 'create_todo', title: 'x', dueDate: '2026-02-31' }))).status).toBe(400);
    const gone = await call(todos, JSON.stringify({ action: 'update_todo', todoId: ID.replace(/^1/, '2'), title: 'x' }));
    expect(gone.status).toBe(404);
    expect(JSON.stringify(gone.body)).toContain('not there any more');
    expect((await call(todos, JSON.stringify({ action: 'update_todo', todoId: ID, title: 'Oat milk' }))).status).toBe(200);
});

it('a time zone nobody knows is not saved', async () => {
    expect((await call(profile, JSON.stringify({ timezone: 'Mars/Base' }), 'PUT')).status).toBe(400);
    expect(db.tables.profiles[0].timezone).toBe('Asia/Kolkata');
});

it('a review that broke off can be sent again at once', async () => {
    const body = JSON.stringify({ mode: 'auto', changes: [], weekStart: '2026-12-21' });
    applyPatch.mockRejectedValueOnce(new Error('connection lost'));
    expect((await call(execute, body)).status).toBe(500);
    // Nothing planned: that is not an answer to repeat either
    applyPatch.mockResolvedValueOnce({ op_results: [{ op: 'plan_current_week', ok: false, error: 'no' }] });
    expect(JSON.stringify((await call(execute, body)).body)).toContain('"plan_error":"no"');
    applyPatch.mockResolvedValue({ op_results: [{ op: 'plan_current_week', ok: true, data: { blocks_created: 3 } }] });
    expect(JSON.stringify((await call(execute, body)).body)).toContain('"replanned":true');
    // And a double press on a review that worked plans once
    expect(JSON.stringify((await call(execute, body)).body)).toContain('"idempotent":true');
    expect(applyPatch).toHaveBeenCalledTimes(3);
});

describe('download all your data', () => {
    it('has every row, also past the thousand the database gives at once', async () => {
        db.tables.schedule_blocks = Array.from({ length: 2300 }, (_, i) => ({ id: i, user_id: 'u1' }));
        const { status, body } = await call(exportData, undefined, 'GET');
        expect(status).toBe(200);
        expect(body.schedule_blocks).toHaveLength(2300);
        expect(body).toHaveProperty('daily_logs');
    });

    it('is refused when a part could not be read', async () => {
        const from = db.from;
        const failing = (code: string) => (table: string) => {
            const query = from(table);
            if (table === 'goals') query.then = (ok: any) => Promise.resolve({ data: null, error: { code, message: 'x' } }).then(ok);
            return query;
        };
        db.from = failing('57014');
        expect((await call(exportData, undefined, 'GET')).status).toBe(500);
        // A table this database does not have holds nothing
        db.from = failing('PGRST205');
        expect((await call(exportData, undefined, 'GET')).status).toBe(200);
    });
});
