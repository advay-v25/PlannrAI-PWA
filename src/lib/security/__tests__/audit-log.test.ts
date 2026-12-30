/** Prompt 100 section 6: the security log is written, holds only what matters, and never stops anything. */
import { NextRequest } from 'next/server';
import { apiError, apiSuccess, secureApiRoute } from '../api-protection';
import { logAuthEvent } from '../audit-logger';

let rows: any[], keys: string[], answer: () => Promise<{ error: any }>;
jest.mock('@supabase/supabase-js', () => ({
    ...jest.requireActual('@supabase/supabase-js'),
    createClient: (_: string, key: string) => ({ from: () => ({ insert: (row: any) => { keys.push(key); rows.push(row); return { abortSignal: () => answer() }; } }) }),
}));
jest.mock('@/lib/supabase/server', () => ({
    createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }),
}));
const env = { ...process.env };
let said: string[];
beforeEach(() => {
    rows = []; keys = []; said = []; answer = async () => ({ error: null });
    Object.assign(process.env, { AUDIT_LOG_ENABLED: 'true', NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'server-key' });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation((...a) => void said.push(a.join(' ')));
});
afterEach(() => { process.env = { ...env }; jest.restoreAllMocks(); });

const request = (headers: any = {}, method = 'GET') => new NextRequest('http://localhost/api/x?q=private', { method, headers: { 'x-forwarded-for': '9.8.7.6', ...headers } });

it('an ordinary request writes nothing, and its address is not printed', async () => {
    await secureApiRoute(async () => apiSuccess({}))(request());
    expect(rows).toEqual([]);
    expect(said.join()).not.toContain('9.8.7.6');
});

it('a refused origin and a failed CSRF check are written with the server key and the address', async () => {
    await secureApiRoute(async () => apiSuccess({}))(request({ origin: 'https://evil.test' }));
    await secureApiRoute(async () => apiSuccess({}))(request({}, 'POST'));
    expect(rows).toMatchObject([
        { action: 'suspicious_activity', user_id: null, ip_address: '9.8.7.6' },
        { action: 'suspicious_activity', user_id: 'u1', ip_address: '9.8.7.6' },
    ]);
    expect(keys).toEqual(['server-key', 'server-key']);
    expect(JSON.stringify(rows)).not.toContain('private');
});

it('an export says who and not from where, a deletion says neither, a failed one nothing', async () => {
    await secureApiRoute(async () => apiSuccess({}), { auditAction: 'data_export' })(request());
    await secureApiRoute(async () => apiSuccess({}), { auditAction: 'account_deleted' })(request());
    await secureApiRoute(async () => apiError('no', 500), { auditAction: 'data_export' })(request());
    expect(rows).toMatchObject([
        { action: 'data_export', user_id: 'u1', ip_address: null }, { action: 'account_deleted', user_id: null, ip_address: null },
    ]);
});

it.each<[string, () => Promise<{ error: any }>]>([
    ['refused', async () => ({ error: { message: 'row for u1' } })],
    ['no connection', async () => { throw new Error('u1 at 9.8.7.6'); }],
])('when saving fails (%s) only the action is printed, and nothing stops', async (_, how) => {
    answer = how;
    await logAuthEvent('login_failed', 'u1', request());
    expect(said).toEqual(['[Audit] not saved: login_failed']);
});
