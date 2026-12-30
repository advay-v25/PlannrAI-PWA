/** The log says what happened, and never holds a token or the words of a chat. */
import { NextRequest } from 'next/server';
import { secureApiRoute, apiSuccess } from '../api-protection';
import { runAI } from '@/lib/ai/run-ai';
import { PlannerAgent } from '@/lib/agents/planner/planner-agent';

jest.mock('uuid', () => ({ v4: () => 'uuid' }));
const groqChat = jest.fn();
jest.mock('@/lib/ai/groq-client', () => ({ groqChat: (...args: unknown[]) => groqChat(...args) }));
jest.mock('@/lib/supabase/server', () => ({
    createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }),
}));
jest.mock('@/lib/security/audit-logger', () => ({
    logSuspiciousActivity: jest.fn(async () => undefined), logRateLimited: jest.fn(), logAuditEvent: jest.fn(),
}));

let lines: string[];
beforeEach(() => {
    lines = [];
    for (const how of ['log', 'warn', 'error'] as const) {
        jest.spyOn(console, how).mockImplementation((...args) => {
            lines.push(args.map(a => (typeof a === 'string' ? a : JSON.stringify(a) ?? String(a))).join(' '));
        });
    }
});
afterEach(() => jest.restoreAllMocks());

describe('what the log holds', () => {
    it.each([
        ['different tokens', 'header-secret', 'cookie-secret', 'Header: yes, Cookie: yes'],
        ['no token in the header', null, 'cookie-secret', 'Header: no, Cookie: yes'],
    ])('%s: only whether they were there', async (_, header, cookie, says) => {
        const route = secureApiRoute(async () => apiSuccess({}), { skipRateLimit: true });
        const headers = new Headers({ cookie: `csrf_token=${cookie}` });
        if (header) headers.set('x-csrf-token', header);
        const res = await route(new NextRequest('http://localhost/api/x', { method: 'POST', headers }));
        expect(res.status).toBe(403);
        expect(lines.join('\n')).toContain(says);
        expect(lines.join('\n')).not.toMatch(/-secret/);
    });

    it('an answer of the AI and the question are not written out', async () => {
        groqChat.mockResolvedValue('{"summary":"my private answer"}');
        await expect(runAI({ channel: 'weekly_review' as never, input: 'my private question', context: {} } as never)).rejects.toThrow();
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.join('\n')).not.toMatch(/my private/);
    });

    it('nor what someone writes to the planner', async () => {
        groqChat.mockResolvedValue('{}');
        await new PlannerAgent().run('my private message', { now: new Date(), timezone: 'UTC', userId: 'u1' } as never);
        expect(lines.join('\n')).toContain('Analyzing intent');
        expect(lines.join('\n')).not.toMatch(/my private/);
    });
});
