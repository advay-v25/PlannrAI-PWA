/** Prompt 107: every example in its own chat, with an AI that answers rightly, one that takes the wrong block, and none. */
jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { POST as message } from '../coach/message/route';
import { chatBefore, gradeCasual, type Casual } from '@/exam/casual';
import { NOON, TODAY } from '@/exam/week';
import list from '@/lib/coach/casual-examples.json';
import { asAnswer } from '@/lib/coach/examples';

const all = (list as Array<Omit<Casual, 'id'>>).map((e, i) => ({ ...e, id: `e${i}` }));
beforeEach(() => {
    jest.useFakeTimers({ now: new Date(NOON), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    callAI.mockReset();
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

const inFacts = (request: any, title: string, date: string) => {
    let day = '';
    for (const line of request.systemPrompt.split('\n')) {
        day = line.match(/2\d{3}-\d\d-\d\d/)?.[0] ?? day;
        const hit = day === date && line.match(/(b\d+) \d\d:\d\d-\d\d:\d\d (\w+)/);
        if (hit && hit[2] === title) return hit[1];
    }
    return null;
};
async function ask(e: Casual, ai: (request: any) => any) {
    const chat = await chatBefore(e);
    const before = structuredClone(chat.db.tables.schedule_blocks);
    callAI.mockImplementation(async (r: any) => { const data = ai(r); return data ? { success: true, data } : { success: false }; });
    const res = await (await (message as any)({ supabase: chat.db, user: { id: 'u1' } }, { message: e.said, clientTimezone: 'Asia/Kolkata' })).json();
    return { ...gradeCasual(e, chat, before, chat.db.tables.schedule_blocks, res.response.dialogue_response), text: res.response.dialogue_response as string };
}
/** What a good AI says: the example itself, about the blocks as they are called in these facts. */
const rightly = (e: Casual) => (r: any) => {
    const it = r.systemPrompt.match(/You are talking about (b\d+)/)?.[1] ?? 'b3';
    const text = JSON.stringify(asAnswer(e, it, TODAY)).replace(/"id":"b9"/, `"id":"${inFacts(r, 'Gym', TODAY)}"`).replace(/<a short question>/, 'Should it move or come off?').replace(/<your words>/, 'Fair enough.');
    return JSON.parse(e.state === 'nothing' ? text.replace(/"id":"b3"/, `"id":"${inFacts(r, 'Studying', TODAY)}"`) : text);
};

it('with a right answer of the AI all of them come out right', async () => {
    const wrong: any[] = [];
    for (const e of all) {
        const { right, wrongBlock, text } = await ask(e, rightly(e));
        if (!right || wrongBlock) wrong.push([e.state, e.said, e.means, text]);
    }
    expect(wrong).toEqual([]);
});
it("with an AI that takes tomorrow's Studying, never a wrong block when something is being talked about", async () => {
    const wrong: any[] = [];
    for (const e of all.filter(x => x.state !== 'nothing')) {
        const { wrongBlock, text } = await ask(e, r => ({ kind: 'change', answers: true, wants: [{ do: 'move', id: inFacts(r, 'Studying', '2026-12-25'), to: { day: '2026-12-27' } }], say: '' }));
        if (wrongBlock) wrong.push([e.state, e.said, e.means, text]);
    }
    expect(wrong).toEqual([]);
});
it('without AI, never a wrong block and never a wrong change', async () => {
    const wrong: any[] = [];
    let read = 0;
    for (const e of all) {
        const { right, wrongBlock, text } = await ask(e, () => null);
        if (right) read++;
        if (wrongBlock) wrong.push([e.state, e.said, e.means, text]);
    }
    expect(wrong).toEqual([]);
    expect(read / all.length).toBeGreaterThan(0.6);
});
