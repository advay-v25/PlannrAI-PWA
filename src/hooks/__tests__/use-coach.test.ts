const storage = new Map<string, string>();
(global as any).localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, v); },
    removeItem: (k: string) => { storage.delete(k); },
};

const post = jest.fn();
jest.mock('@/lib/api-client', () => ({
    apiClient: { post: (...a: any[]) => post(...a), get: jest.fn(), delete: jest.fn() },
}));
jest.mock('@/lib/events', () => ({ dispatchAppEvent: jest.fn() }));

import { useCoach } from '../use-coach';

const abortError = () => Object.assign(new Error('This operation was aborted'), { name: 'AbortError' });
const answer = (text: string, extra: any = {}) => ({ conversation_id: 'c1', response: { dialogue_response: text, execution_mode: 'PROPOSE_OPTIONS', ...extra } });
const contents = () => useCoach.getState().messages.map(m => m.content);

beforeEach(() => {
    post.mockReset();
    (global as any).fetch = jest.fn().mockResolvedValue({ ok: true });
    useCoach.setState({ messages: [], conversationId: null, isLoading: false, error: null, lastUndoToken: null, canUndo: false, abortController: null });
    for (const level of ['log', 'error', 'warn'] as const) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => { jest.restoreAllMocks(); });

it('C1, C3: a timeout frees the input and keeps the message for another try', async () => {
    post.mockRejectedValueOnce(abortError());
    expect((await useCoach.getState().sendMessage('move my gym')).success).toBe(false);
    expect(useCoach.getState().isLoading).toBe(false);
    expect(useCoach.getState().messages).toEqual([expect.objectContaining({ content: 'move my gym', failed: true })]);

    post.mockResolvedValueOnce(answer('Sure.'));
    await useCoach.getState().retryMessage(useCoach.getState().messages[0].id);
    expect(contents()).toEqual(['move my gym', 'Sure.']);
    expect(useCoach.getState().messages[0].failed).toBeFalsy();
});

it('C2: Stop returns the message and takes it out of the thread', async () => {
    post.mockImplementationOnce((_url, _body, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(abortError()));
    }));
    const sending = useCoach.getState().sendMessage('move my gym');
    await new Promise(r => setTimeout(r));
    expect(await useCoach.getState().stopGenerating()).toBe('move my gym');
    await sending;
    expect(useCoach.getState()).toMatchObject({ messages: [], isLoading: false, error: null });
});

describe('C4: undo', () => {
    beforeEach(() => useCoach.setState({
        messages: [
            { id: 'first', role: 'assistant', content: 'one', undoToken: 'token-1' },
            { id: 'second', role: 'assistant', content: 'two', undoToken: 'token-2' },
        ],
        lastUndoToken: 'token-2', canUndo: true,
    }));

    it("reverts the message's own change and only that one", async () => {
        post.mockResolvedValueOnce({ success: true });
        expect(await useCoach.getState().undo('first')).toBe(true);
        expect(post.mock.calls).toEqual([['/api/coach/undo', { undo_token: 'token-1' }]]);
        const [first, second] = useCoach.getState().messages;
        expect([first.undoToken, second.undoToken]).toEqual([null, 'token-2']);
        expect(useCoach.getState().lastUndoToken).toBe('token-2');
    });

    it('says so when it fails, and keeps the button', async () => {
        post.mockResolvedValueOnce({ success: false });
        expect(await useCoach.getState().undo('first')).toBe(false);
        expect(useCoach.getState().error).toMatch(/couldn't undo/i);
        expect(useCoach.getState().messages[0].undoToken).toBe('token-1');
    });
});

it('C8: a chat saved mid-apply does not load as still applying', async () => {
    storage.set('plannrai-coach-conversation', JSON.stringify({
        state: { messages: [{ id: 'm', role: 'assistant', content: 'x', isApplying: true, selected_option_id: 'opt_1' }] }, version: 0,
    }));
    await useCoach.persist.rehydrate();
    expect(useCoach.getState().messages[0]).toMatchObject({ isApplying: false, selected_option_id: undefined });
});
