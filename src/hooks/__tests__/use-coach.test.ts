const storage = new Map<string, string>();
(global as any).localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, v); },
    removeItem: (k: string) => { storage.delete(k); },
};

const post = jest.fn(), get = jest.fn(), del = jest.fn();
jest.mock('@/lib/api-client', () => ({
    apiClient: { post: (...a: any[]) => post(...a), get: (...a: any[]) => get(...a), delete: (...a: any[]) => del(...a) },
}));
jest.mock('@/lib/events', () => ({ dispatchAppEvent: jest.fn() }));
let signedInAs: string | null = 'u1';
jest.mock('@/lib/supabase/client', () => ({
    createClient: () => ({ auth: { getSession: async () => ({ data: { session: { user: { id: signedInAs } } } }) } }),
}));

import { useCoach } from '../use-coach';

const DAY = '2026-12-24';
const coach = () => useCoach.getState();
const abortError = () => Object.assign(new Error('This operation was aborted'), { name: 'AbortError' });
const answer = (text: string, extra: any = {}) =>
    ({ success: true, conversation_id: 'c1', day: DAY, message_id: `reply-${text}`, response: { dialogue_response: text }, ...extra });
const contents = () => coach().messages.map(m => m.content);
const row = (id: string, content: string, extra: any = {}) =>
    ({ id, role: 'assistant', content, created_at: `${DAY}T06:00:00.000Z`, ...extra });
const chat = (messages: any[], extra: any = {}) =>
    ({ conversation_id: 'c1', day: DAY, today: DAY, user_id: 'u1', has_more: false, messages, ...extra });

const START = { ...useCoach.getState() };
beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2026, 11, 24, 12, 0), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    [post, get, del].forEach(m => m.mockReset());
    del.mockResolvedValue({ deleted: true });
    signedInAs = 'u1';
    useCoach.setState({ ...START, day: DAY, today: DAY, userId: 'u1', isReady: true });
    for (const level of ['log', 'error', 'warn'] as const) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it('C1, C3: a timeout frees the input and keeps the message for another try', async () => {
    post.mockRejectedValueOnce(abortError());
    expect((await coach().sendMessage('move my gym')).success).toBe(false);
    expect(coach().isLoading).toBe(false);
    expect(coach().messages).toEqual([expect.objectContaining({ content: 'move my gym', failed: true })]);

    post.mockResolvedValueOnce(answer('Sure.'));
    const { id } = coach().messages[0];
    await coach().retryMessage(id);
    expect(contents()).toEqual(['move my gym', 'Sure.']);
    expect(coach().messages[0].failed).toBeFalsy();
    // Same id both times, so the server can tell it is the same request
    expect(post.mock.calls.map(c => c[1].message_id)).toEqual([id, id]);
});

it('knows that no AI could be reached, also after a reload', async () => {
    post.mockResolvedValueOnce(answer("I can't think freely right now.", { unreachable: true }));
    await coach().sendMessage('some time for my essay');
    expect(coach().messages.map(m => !!m.unreachable)).toEqual([false, true]);
    get.mockResolvedValueOnce(chat([row('a', "I can't think freely right now.", { unreachable: true })]));
    await coach().openToday(true);
    expect(coach().messages.at(-1)!.unreachable).toBe(true);
});

it('C2, 9c: Stop returns the message and deletes only that message', async () => {
    useCoach.setState({ messages: [{ id: 'earlier', role: 'assistant', content: 'Morning.' }], conversationId: 'c1' });
    post.mockImplementationOnce((_url, _body, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(abortError()));
    }));
    const sending = coach().sendMessage('move my gym');
    const { id } = coach().messages[1];
    expect(await coach().stopGenerating()).toBe('move my gym');
    await sending;
    expect(coach()).toMatchObject({ isLoading: false, error: null });
    expect(contents()).toEqual(['Morning.']);
    expect(del.mock.calls).toEqual([[`/api/coach/messages?id=${id}`]]);
});

it('Stop after "Try again" takes back that message, not the newest', async () => {
    useCoach.setState({ messages: [
        { id: 'old', role: 'user', content: 'move my gym', failed: true }, { id: 'new', role: 'user', content: 'thanks' },
    ] });
    post.mockImplementationOnce((_url: string, _body: any, { signal }: any) => new Promise((_ok, fail) => {
        signal.addEventListener('abort', () => fail(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }));
    const retry = coach().retryMessage('old');
    expect(await coach().stopGenerating()).toBe('move my gym');
    await retry;
    expect(coach().messages.map(m => m.id)).toEqual(['new']);
});

describe('C4: undo', () => {
    beforeEach(() => useCoach.setState({
        messages: [
            { id: 'first', role: 'assistant', content: 'one', undoToken: 'token-1' },
            { id: 'second', role: 'assistant', content: 'two', undoToken: 'token-2' },
        ],
    }));

    it("reverts the message's own change and only that one", async () => {
        post.mockResolvedValueOnce({ success: true, reply: row('r', "Undone. Gym's back at 14:00.") });
        expect(await coach().undo('first')).toBe(true);
        expect(post.mock.calls).toEqual([['/api/coach/undo', expect.objectContaining({ undo_token: 'token-1' })]]);
        const [first, second, reply] = coach().messages;
        expect([first.undoToken, second.undoToken]).toEqual([null, 'token-2']);
        expect(reply.content).toBe("Undone. Gym's back at 14:00.");
    });

    it('says why when it fails, and keeps the button', async () => {
        post.mockRejectedValueOnce(new Error('Gym has moved again since then.'));
        expect(await coach().undo('first')).toBe(false);
        expect(coach().error).toBe('Gym has moved again since then.');
        expect(coach().messages[0].undoToken).toBe('token-1');
    });
});

it('C8: a chat saved mid-apply does not load as still applying', async () => {
    storage.set('plannrai-coach-conversation', JSON.stringify({
        state: { messages: [{ id: 'm', role: 'assistant', content: 'x', isApplying: true }] }, version: 1,
    }));
    await useCoach.persist.rehydrate();
    expect(coach().messages[0].isApplying).toBe(false);
});

describe('9c: which chat is on screen', () => {
    const saved = (day: string, userId: string) => useCoach.setState({
        isReady: false, day, userId, messages: [{ id: 'old', role: 'user', content: 'from storage', timestamp: 1 }],
    });
    /** What shows after the saved copy is checked, before the server answers. */
    const firstPaint = async () => {
        let respond!: (v: any) => void;
        get.mockReturnValueOnce(new Promise(r => { respond = r; }));
        const opening = coach().openToday();
        await new Promise(r => setTimeout(r, 5));
        const shown = contents();
        respond(chat([row('m1', 'from the server')]));
        await opening;
        expect(contents()).toEqual(['from the server']);
        return shown;
    };

    it("paints today's saved chat, then the server's", async () => {
        saved(DAY, 'u1');
        expect(await firstPaint()).toEqual(['from storage']);
    });
    it.each([['another day', '2026-12-23', 'u1'], ['another user', DAY, 'someone else']])('never paints a chat from %s', async (_, day, user) => {
        saved(day, user);
        expect(await firstPaint()).toEqual([]);
    });

    it('starts an empty chat when the day has changed', async () => {
        useCoach.setState({ messages: [{ id: 'y', role: 'user', content: 'yesterday', timestamp: 1 }] });
        get.mockResolvedValueOnce(chat([], { conversation_id: null, day: '2026-12-25', today: '2026-12-25' }));
        await coach().openToday();
        expect(coach()).toMatchObject({ messages: [], day: '2026-12-25', isPast: false });
    });

    it('opens a past day read-only, and sending goes back to today first', async () => {
        get.mockResolvedValueOnce(chat([row('p', 'past')], { conversation_id: 'c0', day: '2026-12-20' }));
        await coach().openChat('c0');
        expect(coach().isPast).toBe(true);

        get.mockResolvedValueOnce(chat([]));
        post.mockResolvedValueOnce(answer('Sure.'));
        await coach().sendMessage('hello');
        expect(coach().isPast).toBe(false);
        expect(contents()).toEqual(['hello', 'Sure.']);
    });

    it('keeps a message sent while the chat was still loading', async () => {
        let respond!: (v: any) => void;
        get.mockReturnValueOnce(new Promise(r => { respond = r; }));
        const opening = coach().openToday();
        await new Promise(r => setTimeout(r, 5));
        post.mockResolvedValueOnce(answer('Sure.'));
        await coach().sendMessage('hello');
        respond(chat([row('m1', 'earlier')]));
        await opening;
        expect(contents()).toEqual(['earlier', 'hello', 'Sure.']);
    });
});

it('9d: applying names the message that offered the option', async () => {
    const option = { id: 'opt_1', title: 'Today at 18:30', impact: '', ledger: { ops: [] } };
    useCoach.setState({ messages: ['a', 'b'].map(id => ({ id, role: 'assistant' as const, content: id, options: [option] })) });
    post.mockResolvedValueOnce({ success: true, reply: row('done', "Done. Gym's at 18:30 today.", { undo_token: 't' }) });
    await coach().applyOption('a', 'opt_1');
    expect(post.mock.calls[0]).toEqual(['/api/coach/apply', expect.objectContaining({ message_id: 'a', option_id: 'opt_1' })]);
    expect(coach().messages.map(m => m.selected_option_id)).toEqual(['opt_1', undefined, undefined]);
    expect(coach().messages[2]).toMatchObject({ content: "Done. Gym's at 18:30 today.", undoToken: 't' });
});

it('changes made elsewhere in the app do not post to the chat', async () => {
    get.mockResolvedValueOnce({ suggestion: null });
    await coach().refreshContext();
    expect(post).not.toHaveBeenCalled();
});

describe('Prompt 67: a past chat that is still opening', () => {
    const slowPast = () => {
        let arrive!: () => void;
        get.mockImplementationOnce(() => new Promise(resolve => {
            arrive = () => resolve(chat([row('old', 'Yesterday.')], { conversation_id: 'c0', day: '2026-12-23' }));
        }));
        return { opening: coach().openChat('c0'), arrive: () => arrive() };
    };

    it('does not replace the chat in which something was just asked', async () => {
        for (const ask of [() => coach().sendMessage('hello'), () => coach().runQuickAction('fix_today_schedule')]) {
            useCoach.setState({ messages: [], isPast: false, day: DAY });
            const { opening, arrive } = slowPast();
            post.mockResolvedValueOnce({ ...answer('Sure.'), messages: [row('r', 'Sure.')] });
            const asking = ask();
            arrive();
            await Promise.all([opening, asking]);
            expect(coach()).toMatchObject({ isPast: false, isLoadingHistory: false, day: DAY });
            expect(contents()).toContain('Sure.');
            expect(contents()).not.toContain('Yesterday.');
        }
    });

    it('opens as usual when nothing was asked', async () => {
        const { opening, arrive } = slowPast();
        arrive();
        await opening;
        expect(coach()).toMatchObject({ isPast: true, isLoadingHistory: false });
        expect(contents()).toEqual(['Yesterday.']);
    });
});

describe('Prompt 70: missed blocks picked on another page', () => {
    it('keeps them for "Try again" when the request fails', async () => {
        post.mockRejectedValueOnce(new Error('Server Error: 500'));
        await coach().rescheduleMissed(['a', 'b']);
        expect(coach()).toMatchObject({ isLoading: false, error: "That didn't work. Try again?" });
        expect(coach().messages).toEqual([expect.objectContaining({ content: 'Reschedule what I missed', failed: true })]);

        post.mockResolvedValueOnce({ day: DAY, conversation_id: 'c1', messages: [
            row('q', 'Reschedule what I missed yesterday: Gym', { role: 'user' }), row('r', 'I can move this:')] });
        await coach().retryMessage(coach().messages[0].id);
        expect(post.mock.calls.map(c => [c[0], c[1].action, c[1].block_ids])).toEqual(
            Array(2).fill(['/api/coach/quick-action', 'reschedule_missed', ['a', 'b']]));
        expect(contents()).toEqual(['Reschedule what I missed yesterday: Gym', 'I can move this:']);
    });
});

describe('Prompt 96: found by a second pair of eyes', () => {
    it('without a connection the chat stays, with what was not sent', async () => {
        useCoach.setState({ messages: [{ id: 'a', role: 'user', content: 'earlier', timestamp: 1 }, { id: 'b', role: 'user', content: 'unsent', failed: true, timestamp: 2 }] as any });
        signedInAs = null;
        get.mockRejectedValueOnce(new Error('Failed to fetch'));
        await coach().openToday();
        expect(contents()).toEqual(['earlier', 'unsent']);
        signedInAs = 'u1';
        get.mockResolvedValueOnce(chat([row('a', 'earlier')]));
        await coach().openToday();
        expect(contents()).toEqual(['earlier', 'unsent']);
    });

    it('a reply that was already loaded is not there twice', async () => {
        let done!: any;
        post.mockReturnValueOnce(new Promise(r => { done = r; }));
        const sending = coach().sendMessage('hi');
        const { id } = coach().messages[0];
        jest.setSystemTime(Date.now() + 5000);
        get.mockResolvedValueOnce(chat([row(id, 'hi', { role: 'user' }), row('reply-yo', 'yo')]));
        await coach().openToday();
        done(answer('yo'));
        await sending;
        expect(contents()).toEqual(['hi', 'yo']);
    });

    it('a question that is not saved yet stays while the chat loads', async () => {
        let done!: any;
        post.mockReturnValueOnce(new Promise(r => { done = r; }));
        const sending = coach().sendMessage('hi');
        jest.setSystemTime(Date.now() + 5000);
        get.mockResolvedValueOnce(chat([]));
        await coach().openToday();
        expect(contents()).toEqual(['hi']);
        done(answer('yo'));
        await sending;
    });

    it('what comes back for one chat does not land in another', async () => {
        useCoach.setState({ conversationId: 'c1', messages: [{ id: 'm', role: 'assistant', content: 'pick', options: [{ id: 'opt_1', title: 'x' }], timestamp: 1 }] as any });
        let done!: any;
        post.mockReturnValueOnce(new Promise(r => { done = r; }));
        const tapping = coach().applyOption('m', 'opt_1');
        get.mockResolvedValueOnce(chat([row('p', 'past')], { conversation_id: 'c0', day: '2026-12-20' }));
        await coach().openChat('c0');
        done({ success: true, reply: row('r', 'Done. I moved Gym') });
        await tapping;
        expect(contents()).toEqual(['past']);
    });
});

describe('Prompt 99: one message, one answer', () => {
    it('"Send again" sends the same message, and the new answer takes the place of the old', async () => {
        post.mockResolvedValueOnce(answer("I can't think freely right now.", { unreachable: true, message_id: 'r1' }));
        await coach().sendMessage('some time for my essay');
        const { id } = coach().messages[0];
        // The server gives the answer to a message always the same id
        post.mockResolvedValueOnce(answer('Saturday is quiet.', { message_id: 'r1' }));
        await coach().retryMessage(id);
        expect(contents()).toEqual(['some time for my essay', 'Saturday is quiet.']);
        expect(post.mock.calls.map(c => c[1].message_id)).toEqual([id, id]);
    });

    it('what is written while she answers waits its turn', async () => {
        let first: (value: any) => void = () => {};
        post.mockImplementationOnce(() => new Promise(done => { first = done; }));
        post.mockResolvedValueOnce(answer('Two.'));
        const one = coach().sendMessage('one'), two = coach().sendMessage('two');
        await Promise.resolve();
        expect(post).toHaveBeenCalledTimes(1);
        expect(contents()).toEqual(['one', 'two']);
        first(answer('One.'));
        expect(await one).toEqual({ success: true });
        expect(await two).toEqual({ success: true });
        expect(contents()).toEqual(['one', 'One.', 'two', 'Two.']);
        expect(coach().messages.some(m => m.waiting)).toBe(false);
        expect(coach().isLoading).toBe(false);
    });

    it('is sent also when the first one failed or was stopped', async () => {
        post.mockRejectedValueOnce(abortError());
        post.mockResolvedValueOnce(answer('Two.'));
        const one = coach().sendMessage('one'), two = coach().sendMessage('two');
        await Promise.all([one, two]);
        expect(coach().messages.map(m => [m.content, !!m.failed])).toEqual([['one', true], ['two', false], ['Two.', false]]);
    });

    it('waits 40 seconds, longer than the server works on it', async () => {
        post.mockResolvedValueOnce(answer('Hi.'));
        await coach().sendMessage('hello');
        expect(post.mock.calls[0][2].timeout).toBe(40_000);
    });

    it('one that was still waiting when the page closed can be tried again', async () => {
        storage.set('plannrai-coach-conversation', JSON.stringify({
            state: { messages: [{ id: 'm', role: 'user', content: 'two', waiting: true }] }, version: 1,
        }));
        await useCoach.persist.rehydrate();
        expect(coach().messages[0]).toMatchObject({ waiting: false, failed: true });
    });

    it('"Try again" is still there after the chat is loaded, until there is an answer', async () => {
        const mine = { id: 'm', role: 'user' as const, content: 'move gym', failed: true, timestamp: 1 };
        useCoach.setState({ messages: [mine] });
        const saved = { ...row('m', 'move gym'), role: 'user' };
        get.mockResolvedValueOnce(chat([saved]));
        await coach().openToday(true);
        expect(coach().messages[0].failed).toBe(true);
        get.mockResolvedValueOnce(chat([saved, row('r', 'Moved.')]));
        await coach().openToday(true);
        expect(coach().messages.map(m => !!m.failed)).toEqual([false, false]);
    });
});
