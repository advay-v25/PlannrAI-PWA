import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => data,
    apiError: (error: any) => ({ error }),
}));
const undoPatch = jest.fn();
jest.mock('@/lib/services/patch-service', () => ({ PatchService: { undoPatch: (...a: any[]) => undoPatch(...a) } }));

import { GET } from '../coach/history/route';
import { POST as undo } from '../coach/undo/route';

const CONVERSATION = '22222222-2222-4222-8222-222222222222';
const message = (n: number, extra: any = {}) => ({
    id: `m${n}`, conversation_id: CONVERSATION, user_id: 'u1', role: 'user', content: `message ${n}`,
    created_at: new Date(Date.UTC(2026, 11, 24, 0, n)).toISOString(), ...extra,
});
const setup = (messages: any[]) => fakeSupabase({
    coach_conversations: [{ id: CONVERSATION, user_id: 'u1', status: 'active' }],
    coach_messages: messages,
});
const load = (supabase: any) => (GET as any)({
    supabase, user: { id: 'u1' }, request: { nextUrl: new URL(`http://x/?id=${CONVERSATION}`) },
});

it('C5: returns the newest 50, oldest first', async () => {
    const { messages } = await load(setup(Array.from({ length: 60 }, (_, i) => message(i))));
    expect(messages).toHaveLength(50);
    expect([messages[0].id, messages[49].id]).toEqual(['m10', 'm59']);
});

it('C6: Undo survives reopening, until it has been used', async () => {
    const supabase = setup([
        message(1, { patch_applied: { undo_token: 'run-1' } }),
        message(2, { patch_applied: { undo_token: 'run-2' } }),
    ]);
    const tokens = async () => (await load(supabase)).messages.map((m: any) => m.undo_token);
    expect(await tokens()).toEqual(['run-1', 'run-2']);

    undoPatch.mockResolvedValueOnce({ success: true, changes: 1 });
    await (undo as any)({ supabase, user: { id: 'u1' } }, { undo_token: 'run-1' });
    // The third is Donna saying it is undone
    expect(await tokens()).toEqual([null, 'run-2', null]);
});
