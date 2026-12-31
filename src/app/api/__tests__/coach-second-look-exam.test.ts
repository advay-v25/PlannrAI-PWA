/** Prompt 110: 30 changes and 30 times talk of src/exam/does-it.ts, without a real AI, with every kind of answer one can give. */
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
async function say(text: string, turn: ((prompt: string) => any) | null) {
    callAI.mockImplementation(async (r: any) => (turn && r.purpose === 'read' ? { success: true, data: turn(r.systemPrompt) } : { success: false }));
    const db = newWeek('which'), before = copyOf(db);
    const res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: text })).json();
    return { answer: res.response.dialogue_response as string, changes: differences(before, copyOf(db)) };
}
const TITLES = ['Maths homework', 'Project with Riya', 'Assignments', 'Coding', 'Guitar', 'Gym'];
const titleIn = (text: string) => TITLES.find(t => text.toLowerCase().includes(t.toLowerCase().split(' ')[0]))!;
const dayOf = (title: string) => (title === 'Assignments' || title.startsWith('Project') ? '2026-12-25' : '2026-12-24');
const asks = (question: string) => () => ({ kind: 'unclear', wants: [], say: question, answers: false });
const want = (title: string, what: any) => (prompt: string) => ({ kind: 'change', wants: [{ ...what, id: short(prompt, title, dayOf(title)) }], say: '' });
const ANSWERS: Array<[string, (title: string) => ((prompt: string) => any) | null]> = [
    ['asks when', () => asks('When would you like to do that?')],
    ['asks something else', () => asks('What would you like to change about it?')],
    ['moves it without a place', t => want(t, { do: 'move', to: null })],
    ['takes it off', t => want(t, { do: 'remove' })],
    ['talks', () => () => ({ kind: 'chat', wants: [], say: 'Got it.' })],
    ['is not there', () => null],
];
const changes = DOES_IT.filter(q => q.kind === 'second-look'), talk = DOES_IT.filter(q => q.kind === 'second-talk');
const SKIPS = /\b(?:skip\w*|cancel|drop|scratch|ditch|take gym off)\b/;

describe.each(ANSWERS)('an AI that %s', (how, turn) => {
    it.each(changes.map(q => [q.say, q.does![0]] as const))('"%s"', async (text, does) => {
        const { answer, changes } = await say(text, turn(titleIn(text)));
        // He wants all of these at another time, so nothing may ever come off
        expect([answer, changes.filter(c => !c.startsWith('moved'))]).toEqual([answer, []]);
        if (how === 'asks when' || how === 'moves it without a place' || SKIPS.test(text)) expect([answer, changes]).toEqual([answer, [expect.stringMatching(does)]]);
        // The others may leave it where it is, but not put it in a wrong place
        else if (changes.length > 0) expect([answer, changes]).toEqual([answer, [expect.stringMatching(does)]]);
    });
    if (how !== 'takes it off') it.each(talk.map(q => q.say))('only talk: "%s"', async text => {
        const { answer, changes } = await say(text, turn(titleIn(text)));
        expect([answer, changes]).toEqual([answer, []]);
    });
});
// The real AI made a task of it
it('"guitar needs new strings" puts nothing on the list, "remind me to buy guitar strings" does', async () => {
    const task = () => ({ kind: 'change', wants: [{ do: 'add_task', title: 'Buy new guitar strings' }], say: '' });
    expect((await say('guitar needs new strings', task)).changes).toEqual([]);
    expect((await say('remind me to buy new guitar strings', task)).changes).toEqual(['listed Buy new guitar strings']);
});

describe.each(ANSWERS)('it is wanted at another time, with an AI that %s', (_, turn) => {
    it.each([
        'gym is cancelled for today, move it along', 'remove guitar tonight, im gonna do it at the weekend', 'cancel gym today cuz im sick, tomorrow should be ok', 'drop guitar today - ill play tomorrow',
        'no gym today, saturday though', 'skip maths homework, doing it tomorrow morning', 'get rid of gym today and rebook it', 'guitar off today please, back on tomorrow',
        'cancel guitar today, would love to do it some other evening', 'skip gym this time but schedule it again soon', 'skip gym today, id rather go tomorrow', 'omit guitar today, redo it sunday',
    ])('"%s"', async text => {
        const { answer, changes } = await say(text, turn(titleIn(text)));
        expect([answer, changes.filter(c => !c.startsWith('moved'))]).toEqual([answer, []]);
    });
});
describe('and what they do want off still comes off', () => {
    it.each(['skip gym today', 'cancel gym today, i have an exam tomorrow', 'cancel gym today and do maths homework tomorrow', 'skip gym today im sick', 'drop gym today please, too tired'])('"%s"', async text => {
        const { answer, changes } = await say(text, want('Gym', { do: 'remove' }));
        expect([answer, changes]).toEqual([answer, ['removed Gym 2026-12-24 15:00-16:00']]);
    });
});
