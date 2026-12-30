jest.mock('@/lib/supabase/client', () => ({
    createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
}));
import { apiClient } from '../api-client';

const failThenSucceed = () => {
    const fetch = jest.fn()
        .mockResolvedValueOnce(new Response('{"error":"boom"}', { status: 500 }))
        .mockResolvedValueOnce(new Response('{"done":true}', { status: 200 }));
    (global as any).fetch = fetch;
    return fetch;
};

beforeEach(() => { jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

it('C9: a failed POST is not sent again', async () => {
    const fetch = failThenSucceed();
    await expect(apiClient.post('/api/coach/message', {})).rejects.toThrow('boom');
    expect(fetch).toHaveBeenCalledTimes(1);
});

it('C9: a failed GET is, and so is a POST that opts in', async () => {
    const get = failThenSucceed();
    expect(await apiClient.get('/api/goals')).toEqual({ done: true });
    expect(get).toHaveBeenCalledTimes(2);
    const post = failThenSucceed();
    expect(await apiClient.post('/api/idempotent', {}, { retry: true })).toEqual({ done: true });
    expect(post).toHaveBeenCalledTimes(2);
});

it('Prompt 83: a GET that never answers is not joined by one that is tried again later', async () => {
    const fetch = jest.fn()
        .mockImplementationOnce(() => new Promise(() => {}))
        .mockResolvedValue(new Response('{"done":true}', { status: 200 }));
    (global as any).fetch = fetch;
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    void apiClient.get('/api/stuck');
    void apiClient.get('/api/stuck');
    await new Promise(resolve => setImmediate(resolve));
    expect(fetch).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_015_000);
    expect(await apiClient.get('/api/stuck')).toEqual({ done: true });
    expect(fetch).toHaveBeenCalledTimes(2);
});

it('Prompt 94: after a change, a GET from before it is not joined', async () => {
    const fetch = jest.fn()
        .mockImplementationOnce(() => new Promise(() => {}))
        .mockImplementation(async () => new Response('{"goals":"new"}', { status: 200 }));
    (global as any).fetch = fetch;
    void apiClient.get('/api/goals-now');
    await apiClient.post('/api/goals-now', {});
    expect(await apiClient.get('/api/goals-now')).toEqual({ goals: 'new' });
    expect(fetch).toHaveBeenCalledTimes(3);
});

it('Prompt 96: an answer that is empty or cut in half is not "there is nothing"', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    for (const [n, half] of ['', '{"ok":true,"data":[{"ti'].entries()) {
        const get = jest.fn()
            .mockResolvedValueOnce(new Response(half, { status: 200 }))
            .mockResolvedValueOnce(new Response('{"notes":[1]}', { status: 200 }));
        (global as any).fetch = get;
        expect(await apiClient.get(`/api/notes-half-${n}`)).toEqual({ notes: [1] });
    }
    (global as any).fetch = jest.fn().mockImplementation(async () => new Response('', { status: 200 }));
    await expect(apiClient.get('/api/notes-never')).rejects.toThrow('did not arrive whole');
    // A change was made by then: it is not sent again
    const post = jest.fn().mockResolvedValue(new Response('', { status: 200 }));
    (global as any).fetch = post;
    await apiClient.post('/api/notes-half', {});
    expect(post).toHaveBeenCalledTimes(1);
    log.mockRestore();
}, 10_000);
