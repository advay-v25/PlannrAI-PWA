/** Prompt 109: the sentences of src/exam/does-it.ts, without a real AI: one that asks back, and one that sees a move in everything. */
import { DOES_IT } from '@/exam/does-it';
import { copyOf, differences, newWeek, startOf } from '@/exam/week';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));
import { POST as message } from '../coach/message/route';

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(startOf('which')), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    callAI.mockReset();
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

async function say(text: string) {
    const db = newWeek('which'), before = copyOf(db);
    const res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: text })).json();
    return { answer: res.response.dialogue_response as string, changes: differences(before, copyOf(db)) };
}
/** The short name of the first block of that name, on that day */
const short = (prompt: string, title: string, date: string) => {
    let day = '';
    for (const line of prompt.split('\n')) {
        day = line.match(/^(?:Today, |Tomorrow, )?\w+day (2\d{3}-\d\d-\d\d)$/)?.[1] ?? day;
        const hit = day === date && line.match(/^(b\d+) \d\d:\d\d-\d\d:\d\d (.+)/);
        if (hit && hit[2].startsWith(title)) return hit[1];
    }
    return null;
};
const asks = () => callAI.mockImplementation(async (r: any) => (r.purpose === 'read' ? { success: true, data: { kind: 'unclear', wants: [], say: 'When would you like to do that?' } } : { success: false }));
const moves = (title: string, date: string) => callAI.mockImplementation(async (r: any) => (r.purpose === 'read' ? { success: true, data: { kind: 'change', wants: [{ do: 'move', id: short(r.systemPrompt, title, date), to: null }], say: '' } } : { success: false }));
const TODAY = '2026-12-24', TOMORROW = '2026-12-25';

// The ones of Prompt 110 have a file of their own
const orders = DOES_IT.filter(q => q.kind.startsWith('does-it')), talk = DOES_IT.filter(q => q.kind === 'just-talk');
it.each(orders.filter(q => q.kind === 'does-it').map(q => [q.say, q.does![0]] as const))('the AI asks when: "%s" is done', async (text, does) => {
    asks();
    expect((await say(text)).changes).toEqual([expect.stringMatching(does)]);
});
// Two of them need the AI for the place as well
it.each(orders.filter(q => !/^skip maths|>/.test(q.say)).map(q => [q.say, q.does![0]] as const))('the AI sees the block and no place: "%s"', async (text, does) => {
    const [, title, date] = does.source.match(/^\^moved (.+?) (\d{4}-\d\d-\d\d) /)!;
    moves(title, date);
    const { answer, changes } = await say(text);
    expect([answer, changes]).toEqual([answer, [expect.stringMatching(does)]]);
});
it.each(talk.map(q => q.say))('"%s" is talk, whatever the AI sees in it', async text => {
    asks();
    expect(await say(text)).toMatchObject({ changes: [] });
    const title = ['Maths homework', 'Project with Riya', 'Assignments', 'Coding', 'Guitar', 'Gym'].find(t => text.toLowerCase().includes(t.toLowerCase()))!;
    moves(title, title === 'Assignments' || title.startsWith('Project') || /gym tomorrow/.test(text) ? TOMORROW : TODAY);
    const { answer, changes } = await say(text);
    expect([answer, changes]).toEqual([answer, []]);
});
