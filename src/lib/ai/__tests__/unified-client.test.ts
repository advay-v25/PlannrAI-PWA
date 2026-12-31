/** Prompt 98: the way through the list of AI services, with made-up answers. */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { callAI, getCircuitStates, lastTries, resetCircuits } from '../unified-client';
import { modelsFor } from '../models';
import list from '../models.json';

const KEYS = Object.values(list.services).flatMap(s => s.keys);
const before = { ...process.env };
const [FIRST, SECOND] = modelsFor('read').map(m => m.name);

type Reply = { status?: number; content?: string | null; finish?: string; headers?: Record<string, string>; body?: string; ms?: number; error?: boolean };
let asked: Array<{ url: string; model: string; key: string; body: any; stopped: boolean }>;
let replies: Record<string, Reply | Reply[]>;
const good: Reply = { content: '{"ok":true}' };
const say = (over: Record<string, Reply | Reply[]>) => { replies = over; };
const names = () => asked.map(a => a.model);
const why = (r: any) => r.attempts.map((a: any) => a.why);
const ask = (over: any = {}) => callAI({ purpose: 'read', prompt: 'answer in json', requireJSON: true, ...over });

beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-30T12:00:00Z') });
    resetCircuits();
    for (const m of Object.values(list.models)) delete process.env[m.env];
    for (const k of KEYS) process.env[k] = `made-up-${k}`;
    asked = [];
    replies = {};
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
    global.fetch = jest.fn((url: string, init: any) => {
        const body = JSON.parse(init.body);
        const entry = { url, model: body.model, key: init.headers.Authorization, body, stopped: false };
        asked.push(entry);
        const set = replies[body.model] ?? good;
        const reply = Array.isArray(set) ? (set.length > 1 ? set.shift()! : set[0]) : set;
        return new Promise((resolve, reject) => {
            init.signal.addEventListener('abort', () => { entry.stopped = true; reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
            setTimeout(() => {
                if (reply.error) return reject(new TypeError('fetch failed'));
                resolve(new Response(reply.body ?? JSON.stringify({
                    choices: [{ finish_reason: reply.finish ?? 'stop', message: { content: reply.content } }], usage: { total_tokens: 12 },
                }), { status: reply.status ?? 200, headers: reply.headers }));
            }, reply.ms ?? 100);
        });
    }) as any;
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); process.env = { ...before }; });

/** Lets the clock run until the answer is there. */
async function run(question: Promise<any>) {
    let done = false;
    const from = Date.now();
    const result = question.finally(() => { done = true; });
    while (!done) await jest.advanceTimersByTimeAsync(100);
    return { ...(await result), took: Date.now() - from };
}

describe('the next one is asked', () => {
    it.each<[string, Reply, string]>([
        ['401', { status: 401, body: 'bad key' }, 'key refused'],
        ['402', { status: 402, body: 'pay' }, 'no credit'],
        ['404', { status: 404, body: 'gone' }, 'no such model'],
        ['410', { status: 410, body: 'gone' }, 'no such model'],
        ['413', { status: 413, body: 'big' }, 'too large'],
        ['429', { status: 429, body: 'slow down' }, 'too many calls'],
        ['503', { status: 503, body: 'busy' }, 'service error'],
        ['400', { status: 400, body: 'no' }, 'refused'],
        ['no connection', { error: true }, 'not reached'],
        ['an empty answer', { content: '' }, 'empty'],
        ['no answer at all', { content: null }, 'empty'],
        ['a cut off answer', { content: '{"ok":tr', finish: 'length' }, 'cut off'],
        ['a cut off answer that looks whole', { content: '{"ok":true}', finish: 'length' }, 'cut off'],
        ['broken JSON', { content: 'Sure! I moved it.' }, 'broken JSON'],
        ['a page instead of an answer', { body: '<html>' }, 'empty'],
    ])('after %s', async (_, reply, reason) => {
        say({ [FIRST]: reply });
        const r = await run(ask());
        expect(r).toMatchObject({ success: true, data: { ok: true }, model: SECOND });
        expect(why(r)).toEqual([reason, 'ok']);
    });

    it('after an answer the one who asks can do nothing with', async () => {
        say({ [FIRST]: { content: '{"other":1}' } });
        const r = await run(ask({ accept: (data: any) => data.ok === true }));
        expect(r).toMatchObject({ success: true, data: { ok: true }, model: SECOND });
        expect(why(r)).toEqual(['empty', 'ok']);
    });

    it('takes JSON out of a code block', async () => {
        say({ [FIRST]: { content: '```json\n{"ok":1}\n```' } });
        expect((await run(ask())).data).toEqual({ ok: 1 });
    });

    it('says so when nobody answers, and names no service', async () => {
        for (const m of Object.values(list.models)) replies[m.name] = { status: 500, body: 'secret detail' };
        const r = await run(ask());
        expect(r).toMatchObject({ success: false, error: 'No AI answered' });
        expect(r.attempts).toHaveLength(modelsFor('read').length);
    });
});

describe('what cannot work is skipped', () => {
    it('a request that is larger than the model takes, without a call', async () => {
        const small = modelsFor('read').filter(m => m.service === 'groq');
        // Everybody before the last small one is busy, so all of them get their turn
        const until = modelsFor('read').indexOf(small.at(-1)!);
        say(Object.fromEntries(modelsFor('read').slice(0, until).map(m => [m.name, { status: 503 }])));
        const r = await run(ask({ systemPrompt: 'x'.repeat(42_000) }));
        expect(r.success).toBe(true);
        expect(asked.every(a => !a.url.includes('groq'))).toBe(true);
        expect(why(r).filter((w: string) => w === 'too large')).toHaveLength(small.length);
    });

    it('a service without a key', async () => {
        const [first] = modelsFor('read');
        for (const key of list.services[first.service].keys) delete process.env[key];
        const r = await run(ask());
        expect(why(r)[0]).toBe('no key');
        expect(names()).toEqual([modelsFor('read').find(m => m.service !== first.service)!.name]);
    });

    it.each([401, 402, 404, 410])('after %d for half an hour', async status => {
        say({ [FIRST]: { status } });
        await run(ask());
        asked = [];
        await jest.advanceTimersByTimeAsync(28 * 60_000);
        await run(ask());
        expect(names()).toEqual([SECOND]);
        await jest.advanceTimersByTimeAsync(3 * 60_000);
        asked = [];
        await run(ask());
        expect(names()).toEqual([FIRST, SECOND]);
    });

    it.each<[string, Reply, number]>([
        ['as long as retry-after says', { status: 429, headers: { 'retry-after': '300' } }, 300],
        ['as long as the text says', { status: 429, body: 'Please try again in 2m30.5s.' }, 150],
        ['as long as Google says', { status: 429, body: '{"retryDelay": "40s"}' }, 40],
        ['a minute when nothing is said', { status: 429, body: 'slow down' }, 60],
    ])('after 429 %s', async (_, reply, seconds) => {
        say({ [FIRST]: [reply, good] });
        await run(ask());
        asked = [];
        await jest.advanceTimersByTimeAsync((seconds - 10) * 1000);
        await run(ask());
        expect(names()).toEqual([SECOND]);
        await jest.advanceTimersByTimeAsync(11_000);
        expect((await run(ask())).model).toBe(FIRST);
    });

    it('a busy service only after three times in a row', async () => {
        say({ [FIRST]: { status: 503 } });
        for (let i = 0; i < 3; i++) await run(ask());
        asked = [];
        const r = await run(ask());
        expect(why(r)[0]).toBe('switched off');
        expect(names()).toEqual([SECOND]);
    });

    it('but it is asked anyway when nobody else can answer', async () => {
        say(Object.fromEntries(modelsFor('read').map(m => [m.name, { status: m.name === FIRST ? 503 : 402 }])));
        for (let i = 0; i < 3; i++) await run(ask());
        expect(Object.values(getCircuitStates()).every(s => s.state === 'OPEN')).toBe(true);
        asked = [];
        say({ [FIRST]: good });
        expect((await run(ask())).model).toBe(FIRST);
        // The ones without credit are not
        expect(names()).toEqual([FIRST]);
    });

    it('only that model: the other one of the same service is still asked', async () => {
        const all = modelsFor('read');
        const [one, other] = all.filter(m => m.service === 'gemini');
        say(Object.fromEntries(all.filter(m => m !== other).map(m => [m.name, { status: 404 }])));
        await run(ask());
        asked = [];
        expect((await run(ask())).model).toBe(other.name);
        expect(names()).not.toContain(one.name);
    });

    it('only that key: with another key the same model is asked', async () => {
        for (const m of Object.values(list.models)) if (m.service !== 'nvidia') replies[m.name] = { status: 402 };
        const model = list.models.nvidia.name;
        say({ ...replies, [model]: [{ status: 401 }, good] });
        expect((await run(ask())).success).toBe(false);
        expect((await run(ask())).success).toBe(true);
        expect(asked.filter(a => a.model === model).map(a => a.key)).toEqual(['Bearer made-up-CALENDAR_NVIDIA_API_KEY', 'Bearer made-up-NVIDIA_API_KEY_TERTIARY']);
    });

    it('one that said there is not enough left of this minute', async () => {
        const [quick] = modelsFor('quick');
        say({ [quick.name]: { ...good, headers: { 'x-ratelimit-remaining-tokens': '100' } } });
        const question = { purpose: 'quick' as const, systemPrompt: 'x'.repeat(9000) };
        expect((await run(ask(question))).model).toBe(quick.name);
        expect((await run(ask(question))).model).not.toBe(quick.name);
        await jest.advanceTimersByTimeAsync(60_000);
        expect((await run(ask(question))).model).toBe(quick.name);
    });
});

describe('time', () => {
    const OTHER = modelsFor('read').find(m => m.service !== modelsFor('read')[0].service)!.name;

    it('one that was overtaken three times is left out for a minute', async () => {
        say({ [FIRST]: { ...good, ms: 60_000 } });
        for (let i = 0; i < 3; i++) await run(ask());
        asked = [];
        expect((await run(ask())).took).toBeLessThan(1000);
        expect(names()).not.toContain(FIRST);
    });

    it('starts another service after 3 seconds, takes the first good answer and stops the other', async () => {
        say({ [FIRST]: { ...good, ms: 60_000 } });
        const r = await run(ask());
        expect(r.model).toBe(OTHER);
        expect(r.took).toBeLessThan(3500);
        expect(asked.map(a => a.stopped)).toEqual([true, false]);
    });

    it('the first may still win', async () => {
        say({ [FIRST]: { ...good, ms: 5000 }, [OTHER]: { ...good, ms: 9000 } });
        expect((await run(ask())).model).toBe(FIRST);
        expect(asked[1].stopped).toBe(true);
    });

    it('one try takes at most 10 seconds, everything at most 25', async () => {
        for (const m of Object.values(list.models)) replies[m.name] = { ...good, ms: 60_000 };
        const r = await run(ask());
        expect(r.success).toBe(false);
        expect(r.attempts[0]).toMatchObject({ why: 'too slow' });
        expect(r.attempts[0].ms).toBeLessThanOrEqual(10_100);
        expect(r.took).toBeLessThanOrEqual(25_100);
    });

    it('keeps to the moment the whole message has to be answered by', async () => {
        for (const m of Object.values(list.models)) replies[m.name] = { ...good, ms: 60_000 };
        expect((await run(ask({ deadline: Date.now() + 4000 }))).took).toBeLessThanOrEqual(4100);
        asked = [];
        expect((await run(ask({ deadline: Date.now() - 1 }))).success).toBe(false);
        expect(asked).toEqual([]);
    });

    it('stops when nobody wants the answer any more', async () => {
        const controller = new AbortController();
        const question = ask({ signal: controller.signal });
        await jest.advanceTimersByTimeAsync(10);
        controller.abort();
        expect((await run(question)).success).toBe(false);
        expect(asked).toHaveLength(1);
        expect(asked[0].stopped).toBe(true);
        expect(Object.values(getCircuitStates()).every(s => s.failures === 0)).toBe(true);
    });
});

describe('what is sent', () => {
    it('only what a model accepts, with room to think for those that think', async () => {
        for (const m of Object.values(list.models)) replies[m.name] = { status: 500 };
        await run(ask({ maxTokens: 500 }));
        for (const m of Object.values(list.models)) {
            const sent = asked.find(a => a.model === m.name)?.body;
            if (!sent) continue;
            expect(sent.max_tokens).toBe(m.thinks ? 1500 : 500);
            expect(sent).toMatchObject(m.extra);
            if (m.service === 'gemini') expect(Object.keys(sent).sort()).toEqual(['max_tokens', 'messages', 'model', 'response_format', 'temperature']);
        }
    });

    it('another model by a variable', async () => {
        const [first] = Object.values(list.models).filter(m => m.name === FIRST);
        process.env[first.env] = 'a-newer-one';
        await run(ask());
        expect(names()).toEqual(['a-newer-one']);
    });
});

it('writes one line to the log, without what the user or the service said', async () => {
    say({ [FIRST]: { status: 429, body: 'org_123 is over its limit' } });
    await run(ask({ prompt: 'my secret plan, in json' }));
    const lines = [...(console.log as jest.Mock).mock.calls, ...(console.error as jest.Mock).mock.calls, ...(console.warn as jest.Mock).mock.calls].flat();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('too many calls (429)');
    expect(lines[0]).toContain('12 tokens');
    expect(lines[0]).not.toMatch(/secret|org_123|made-up/);
    // The last 20 tries, for /api/ai/health
    expect(lastTries()).toMatchObject([{ why: 'ok', model: SECOND, purpose: 'read' }, { why: 'too many calls', status: 429, model: FIRST }]);
    expect(JSON.stringify(lastTries())).not.toMatch(/secret|org_123|made-up/);
    for (let i = 0; i < 25; i++) await run(ask());
    expect(lastTries()).toHaveLength(20);
});

it('what nobody waits for never asks the first ones of the coach', () => {
    const coach = [...modelsFor('read').slice(0, 4), ...modelsFor('quick').slice(0, 4)].map(m => m.name);
    // Nvidia is the exception: it has a limit for a minute, but none for a day
    for (const m of modelsFor('background')) if (m.service !== 'nvidia') expect(coach).not.toContain(m.name);
    expect(modelsFor('background')[0].service).not.toBe('nvidia');
    expect(modelsFor('work')[0].name).not.toBe(modelsFor('read')[0].name);
});

it('no name of a model anywhere else in src', () => {
    const model = /\b(?:llama-?\d|gemini-\d|gpt-\d|gpt-oss|qwen-?\d|mixtral|nemotron|claude-\d|claude-(?:opus|sonnet|haiku|fable)|gemma-\d)/i;
    const found: string[] = [];
    const look = (dir: string) => {
        for (const name of readdirSync(dir)) {
            const path = join(dir, name);
            if (statSync(path).isDirectory()) { if (name !== '__tests__') look(path); }
            else if (/\.(tsx?|mjs|js|json)$/.test(name) && name !== 'models.json' && model.test(readFileSync(path, 'utf8'))) found.push(path);
        }
    };
    look(join(__dirname, '../../..'));
    expect(found).toEqual([]);
});
