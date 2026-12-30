import { POST } from '@/app/api/auth/rate-limit/route';

const checkMultipleRateLimits = jest.fn(async (..._: unknown[]) => ({ allowed: true, resetAt: new Date() }));
jest.mock('@/lib/security/rate-limiter', () => ({
    checkMultipleRateLimits: (...args: unknown[]) => checkMultipleRateLimits(...args), getClientIP: () => '1.2.3.4',
}));
jest.mock('@/lib/security/audit-logger', () => ({ logRateLimited: jest.fn() }));

const ask = (action: unknown) => POST(new Request('http://localhost/api/auth/rate-limit', { method: 'POST', body: JSON.stringify({ action }) }));
beforeEach(() => checkMultipleRateLimits.mockClear());

describe('the limit on sign-in attempts', () => {
    it.each([['login', 'authLogin'], ['oauth', 'authLogin'], ['signup', 'authEmail'], ['forgot_password', 'authEmail']])(
        '%s is counted', async (action, limit) => {
            expect((await ask(action)).status).toBe(200);
            expect(checkMultipleRateLimits).toHaveBeenCalledWith('1.2.3.4', undefined, `auth_${action}`, limit);
        });

    it.each(['made-up-1', 'LOGIN', '', 'constructor', undefined, null, 7, ['login'], {}])('%j gets no counter of its own', async action => {
        expect((await ask(action)).status).toBe(400);
        expect(checkMultipleRateLimits).not.toHaveBeenCalled();
    });
});
