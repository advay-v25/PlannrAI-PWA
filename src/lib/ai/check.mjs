/**
 * Asks every AI service whether it works. Used by `npm run check-ai` and /api/ai/health,
 * so it is plain JavaScript: Node runs it as it is.
 *
 * Nothing it gives back may hold a key, not even a part of one.
 */

/** Hides everything that is or looks like a key or an account. */
export function withoutSecrets(text, env) {
    for (const [name, value] of Object.entries(env)) {
        if (/KEY|SECRET|TOKEN|PASSWORD/.test(name) && value && value.length > 7) text = text.split(value).join('[hidden]');
    }
    return text
        .replace(/\borg[_-][\w-]+/g, '[account]')
        .replace(/\b(?:sk|gsk|csk|nvapi|AIza)[-_][\w-]{4,}|\bAIza[\w-]{8,}/g, '[hidden]')
        .replace(/\s+/g, ' ').trim();
}

const wait = (headers, body) => {
    const seconds = Number(headers.get('retry-after')) || Number(body.match(/(?:try again in|retry in|"retryDelay":\s*")\s*([\d.]+)s/i)?.[1]);
    return seconds ? `, free again in ${Math.ceil(seconds)} s` : '';
};

/** Why it did not work, in plain words. */
export function inPlainWords(status, body, headers) {
    if (status === 401 || status === 403) return 'the key is not accepted';
    if (status === 402) return 'no credit left';
    if (status === 404 || status === 410) return 'this model no longer exists';
    if (status === 413) return 'the request is too large for this plan';
    if (status === 429) return `too many calls${wait(headers, body)}`;
    if (status >= 500) return 'the service is too busy or has a problem';
    return `the request is refused (${status})`;
}

const TINY = [{ role: 'user', content: 'Answer in JSON: {"day": "the day after Tuesday"}' }];

/** About 2,000 tokens, as large as an ordinary message to the coach: made-up days, and one question about them. */
const line = (day, i) => `Day ${day}, ${String(6 + i).padStart(2, '0')}:00 to ${String(6 + i).padStart(2, '0')}:45: ${['Reading', 'Gym', 'Lunch', 'Maths', 'Guitar'][i % 5]}, planned, goal ${i % 5}`;
const REAL = [{
    role: 'user',
    content: `${Array.from({ length: 6 }, (_, d) => Array.from({ length: 13 }, (_, i) => line(d + 1, i)).join('\n')).join('\n')}\n\nWhat is planned on day 3 at 08:00? Answer in JSON: {"title": "..."}`,
}];

async function ask(service, model, key, messages, env) {
    const from = Date.now();
    try {
        const response = await fetch(`${service.url}/chat/completions`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: model.name, messages, max_tokens: 800, temperature: 0.2, response_format: { type: 'json_object' }, ...model.extra }),
            signal: AbortSignal.timeout(20_000),
        });
        const text = await response.text();
        const result = { status: response.status, ms: Date.now() - from };
        if (!response.ok) return { ...result, works: false, why: inPlainWords(response.status, text, response.headers), error: withoutSecrets(text, env).slice(0, 160) };
        const choice = JSON.parse(text).choices?.[0];
        const content = choice?.message?.content;
        let json = false;
        try { json = !!JSON.parse(content); } catch { /* not JSON */ }
        const why = !content ? 'the answer is empty' : choice.finish_reason === 'length' ? 'the answer is cut off' : !json ? 'the answer is not right JSON' : '';
        return { ...result, works: !why, why, empty: !content, finish_reason: choice?.finish_reason };
    } catch (error) {
        const late = error?.name === 'TimeoutError';
        return { status: 0, ms: Date.now() - from, works: false, why: late ? 'no answer within 20 s' : 'the service cannot be reached' };
    }
}

/** The models the service offers to this key, or null. */
async function offered(service, key) {
    try {
        const response = await fetch(`${service.url}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
        if (!response.ok) return null;
        return new Set((await response.json()).data.map(m => m.id.replace(/^models\//, '')));
    } catch {
        return null;
    }
}

/**
 * @param {any} list what is in models.json
 * @param {Record<string, string | undefined>} env where the keys are
 * @param {{ realSize?: boolean }} [options] also a request of a real size to those that work
 */
export async function checkAI(list, env, { realSize = false } = {}) {
    const perService = await Promise.all(Object.entries(list.services).map(async ([name, service]) => {
        const models = Object.values(list.models).filter(m => m.service === name).map(m => ({ ...m, name: env[m.env] || m.name }));
        const rows = [];
        const keys = service.keys.filter(k => env[k]);
        if (!keys.length) return models.map(m => ({ service: name, key: service.keys[0], model: m.name, works: false, why: 'there is no key' }));
        for (const key of keys) {
            const names = await offered(service, env[key]);
            for (const model of models) {
                const row = { service: name, key, model: model.name, listed: names ? names.has(model.name) : null, ...await ask(service, model, env[key], TINY, env) };
                if (realSize && row.works) {
                    const large = await ask(service, model, env[key], REAL, env);
                    row.real = { works: large.works, why: large.why, ms: large.ms };
                }
                rows.push(row);
            }
        }
        return rows;
    }));
    return perService.flat();
}
