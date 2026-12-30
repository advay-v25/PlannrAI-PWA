/** Prompt 93 §2: an AI that does not understand, and no AI at all, are two different things. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => data,
    apiError: (error: any) => ({ error }),
}));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { NextRequest } from 'next/server';
import { NO_AI } from '@/lib/coach/no-ai';
import { POST as message } from '../coach/message/route';
import { GET as history } from '../coach/history/route';

const TODAY = '2026-12-30';
const ESSAY = 'I need some time for my essay this weekend';
const NOT_UNDERSTOOD = "I didn't quite understand that. Could you rephrase?";
const setup = (extra: any = {}) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Aarav Aher', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: [], coach_messages: [], coach_conversations: [], todos: [],
    schedule_blocks: [{ id: 'Gym', user_id: 'u1', title: 'Gym', date: TODAY, start_time: '17:00:00', end_time: '18:00:00', block_type: 'goal', status: 'planned', goal_id: null }],
    ...extra,
});
const send = async (db: any, line: string, message_id?: string) => {
    const res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: line, message_id })).json();
    jest.setSystemTime(Date.now() + 1000);
    return res;
};
const text = (res: any) => res.response.dialogue_response;
const logged: string[] = [];

/** `reads` is what comes of the message, `answers` what comes of everything after it. */
const ai = (reads: any, answers: any = reads) => callAI.mockImplementation(async ({ systemPrompt }: any) => (/intent classifier/.test(systemPrompt) ? reads : answers));
const as = (primary_intent: string) => ({ success: true, data: { primary_intent, confidence: 1, entities: {}, requires_clarification: false } });
const DOWN = { success: false, error: 'groq API 429: {"error":{"message":"Rate limit reached for model llama"}}' };
const ALL_DOWN = { success: false, error: 'All coach providers failed' };
const NONSENSE = { success: false, error: 'groq returned invalid JSON' };

beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-30T06:30:00Z'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    callAI.mockReset();
    logged.length = 0;
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation((...a) => { logged.push(a.map(String).join(' ')); });
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it.each([
    ['nobody reads the message', DOWN, DOWN],
    ['a timeout', { success: false, error: 'Timeout after 10000ms' }, ALL_DOWN],
    ['it was read, and then nobody was there', as('add_block'), ALL_DOWN],
    ['small talk', as('general_chat'), ALL_DOWN],
    ['a question about progress', as('progress_check'), ALL_DOWN],
])('no AI: %s', async (_, reads, answers) => {
    const db = setup();
    ai(reads, answers);
    const res = await send(db, ESSAY);
    expect(text(res)).toBe(NO_AI);
    expect(res.unreachable).toBe(true);
    expect(res.response.contextual_options).toEqual([]);
    expect(JSON.stringify(res)).not.toMatch(/groq|429|provider|limit/i);
    expect(logged.some(l => l.includes('No AI could be reached'))).toBe(true);
    expect(logged.join('\n')).not.toContain('essay');
    expect(db.tables.schedule_blocks).toHaveLength(1);
});

it('an AI that did not understand: the sentence stays', async () => {
    for (const reads of [NONSENSE, { success: false, error: 'groq returned empty response' },
        { success: true, data: { ...as('clarification_needed').data, requires_clarification: true, clarification_question: NOT_UNDERSTOOD } }]) {
        ai(reads);
        const res = await send(setup(), ESSAY);
        expect(text(res)).toBe(NOT_UNDERSTOOD);
        expect(res.unreachable).toBe(false);
    }
});

it('an AI that answers', async () => {
    ai(as('general_chat'), { success: true, data: { response: 'You can do that.' } });
    const res = await send(setup(), 'do you think I can finish my essay');
    expect(text(res)).toBe('You can do that.');
    expect(res.unreachable).toBe(false);
});

it('what is known without an AI is still said', async () => {
    ai(as('what_next'), ALL_DOWN);
    expect(text(await send(setup(), 'so tell me about the thing that comes after this'))).toContain('Gym');
});

it('the example in the sentence works without an AI', async () => {
    ai(DOWN);
    const db = setup();
    await send(db, ESSAY);
    expect(text(await send(db, NO_AI.match(/example: (.+)\.$/)![1]))).toBe('Added Gym, 20:00 to 21:00 tomorrow.');
});

it('sent again, it is read afresh, and the chat still knows after a reload', async () => {
    const db = setup();
    ai(DOWN);
    await send(db, ESSAY);
    const load = async () => (await (history as any)({ supabase: db, user: { id: 'u1' }, request: new NextRequest('http://x/api/coach/history') })).messages;
    expect((await load()).map((m: any) => m.unreachable)).toEqual([false, true]);
    expect((await load())[1]).not.toHaveProperty('intent');

    ai(as('general_chat'), { success: true, data: { response: 'Saturday morning is quiet.' } });
    expect(text(await send(db, ESSAY))).toBe('Saturday morning is quiet.');
});

it("keeps the question open that was being answered", async () => {
    const db = setup();
    ai(as('create_goal'), { success: true, data: { dialogue_response: 'How long each day?', execution_mode: 'AUTO_EXECUTE', executed_ledger: null } });
    await send(db, 'I would like to learn Spanish');
    const before = structuredClone(db.tables.coach_conversations[0].metadata.pending);
    expect(before).toBeTruthy();
    ai(DOWN);
    expect(text(await send(db, 'thirty or so, whatever is normal'))).toBe(NO_AI);
    expect(db.tables.coach_conversations[0].metadata.pending).toEqual(before);
});

it('a fault of our own shows no details', async () => {
    callAI.mockRejectedValue(new Error('NVIDIA_API_KEY missing at provider x'));
    const res = await send(setup(), ESSAY);
    expect(res).toEqual({ success: false, error: 'Something went wrong on my side. Try that again?' });
});
