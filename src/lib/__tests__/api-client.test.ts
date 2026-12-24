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
