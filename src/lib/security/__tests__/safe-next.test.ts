import { safeNext } from '../safe-next';

const exchangeCodeForSession = jest.fn(async () => ({ error: null }));
jest.mock('@/lib/supabase/server', () => ({
    createClient: async () => ({
        auth: { exchangeCodeForSession, getUser: async () => ({ data: { user: { id: 'u1', app_metadata: {} } } }) },
        from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { onboarding_complete: true }, error: null }) }) }) }),
    }),
}));
jest.mock('@/lib/security/audit-logger', () => ({ logAuthEvent: jest.fn(async () => undefined) }));

const ORIGIN = 'https://plannrai.in';
const ELSEWHERE = [
    '//example.com', '/\\example.com', '@example.com', '.example.com', ':1@example.com', 'https://example.com',
    'javascript:alert(1)', '%2F%2Fexample.com', '/%2Fexample.com', '/%5Cexample.com', '/\t/example.com',
    '\t//example.com', '/\n/example.com', 'java\tscript:alert(1)', '/..//example.com', ' /app', '',
];

describe('where to go after signing in', () => {
    it.each(['/app', '/app/goals?x=1', '/reset-password', '/app/calendar?date=2026-12-30#top'])('%j is our own page', next => {
        expect(safeNext(next, ORIGIN, '/fallback')).toBe(next);
    });

    it.each(ELSEWHERE)('%j is not', next => {
        expect(safeNext(next, ORIGIN, '/fallback')).toBe('/fallback');
    });

    it('nothing asked for is the normal page', () => {
        expect(safeNext(null, ORIGIN, '/app')).toBe('/app');
    });

    describe('the page Google and the email links come back to', () => {
        beforeEach(() => { jest.spyOn(console, 'log').mockImplementation(() => undefined); });
        const landsOn = async (next: string) => {
            const { GET } = await import('@/app/auth/callback/route');
            const res = await GET(new Request(`${ORIGIN}/auth/callback?code=c&next=${encodeURIComponent(next)}`));
            return res.headers.get('location');
        };

        it.each(ELSEWHERE)('%j stays on our site', async next => {
            expect(await landsOn(next)).toBe(`${ORIGIN}/app`);
        });

        it('still goes to the page that was asked for', async () => {
            expect(await landsOn('/reset-password')).toBe(`${ORIGIN}/reset-password`);
            expect(await landsOn('/app/goals?x=1')).toBe(`${ORIGIN}/app/goals?x=1`);
        });
    });
});
