/** Run with `npm run coach-exam`; see scripts/coach-exam.mjs. Real AI services, made-up student. */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import list from '@/lib/ai/models.json';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler }));

import { POST as message } from '@/app/api/coach/message/route';
import { SINGLES, TALKS, type Check } from './questions';
import { CASUAL, chatBefore, gradeCasual, type Casual } from './casual';
import { DOES_IT } from './does-it';
import { copyOf, differences, newWeek, NOON, startOf, type World } from './week';

const env = (name: string) => process.env[`COACH_EXAM_${name}`];
const ROOT = join(__dirname, '../..');
const DIR = join(ROOT, 'node_modules/.cache/coach-exam');
const FILE = join(DIR, `${env('CASUAL') === 'code' ? 'casual-code' : env('ONLY')?.includes('casual') ? 'casual' : /does-it|just-talk|new-/.test(env('ONLY') ?? '') ? 'does-it' : env('MODEL') ? `only-${env('MODEL')}` : env('WITHOUT') ? `without-${env('WITHOUT')}` : 'all'}.json`);
const WAIT_MS = Number(env('WAIT') || 6) * 1000;

interface Turn { say: string; answer: string; buttons: string[]; changes: string[]; service: string; ms: number; asked: string[]; wrong: string[]; wrongChange: boolean }
interface Result { id: string; kind: string; turns: Turn[]; wrong: string[] }
const results: Record<string, Result> = (() => { try { return JSON.parse(readFileSync(FILE, 'utf8')); } catch { return {}; } })();
const print = (line = '') => process.stdout.write(`${line}\n`);

/** Only the keys of the AI services, and never shown. The database's address is not even read. */
function takeKeys() {
    const wanted = new Set(Object.entries(list.services).filter(([name]) => !(env('WITHOUT') ?? '').split(',').includes(name)).flatMap(([, s]) => s.keys));
    for (const line of readFileSync(join(ROOT, '.env.local'), 'utf8').split(/\r?\n/)) {
        const found = line.match(/^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
        if (found && wanted.has(found[1])) process.env[found[1]] = found[2].replace(/^(["'])(.*)\1$/, '$2');
    }
}

let usedAI = false;
const needsAI: string[] = [];
let calls = 0, lastCall = 0, service = '', took = 0, enough: Error | null = null;
const realFetch = global.fetch, realNow = Date.now.bind(Date);
/** Who was asked, and why it was not the first. No keys and no messages are in it. */
let asked: string[] = [];
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));
/** The free calls are few, and the app needs the same ones: a real answer is kept, and used again for exactly the same request. */
const KEPT = join(DIR, 'answers');
const CALLS = join(DIR, 'calls.json');
const MOST = Number(env('MOST') || 250), MOST_EACH = Number(env('EACH') || 90);
const today = new Date(realNow() + 330 * 60_000).toISOString().slice(0, 10); // by the clock in India
const counted: Record<string, number> = (() => { try { return JSON.parse(readFileSync(CALLS, 'utf8'))[today] ?? {}; } catch { return {}; } })();
const sum = () => Object.values(counted).reduce((a, b) => a + b, 0);
const spared = new Set<string>();
class Enough extends Error {}
const hosts = Object.values(list.services).map(s => new URL(s.url).host);
global.fetch = (async (url: any, init: any) => {
    usedAI = true;
    if (CODE_ONLY) throw new Error('No AI here');
    if (!hosts.includes(new URL(String(url)).host)) throw new Error('The exam only talks to the AI services');
    const { model } = JSON.parse(init.body);
    const file = join(KEPT, `${createHash('sha256').update(`${url}\n${init.body}`).digest('hex').slice(0, 32)}.json`);
    try {
        const kept = JSON.parse(readFileSync(file, 'utf8'));
        service = model;
        took = kept.ms;
        asked.push(whatItSaid(kept.text));
        return new Response(kept.text, { status: 200 });
    } catch { /* not asked before */ }
    if (sum() >= MOST) throw enough = new Enough(`${MOST} calls today`);
    if (spared.has(model) || (counted[model] ?? 0) >= MOST_EACH) return new Response('kept for the app', { status: 402 });
    calls++;
    counted[model] = (counted[model] ?? 0) + 1;
    mkdirSync(KEPT, { recursive: true });
    writeFileSync(CALLS, JSON.stringify({ [today]: counted }));
    lastCall = realNow();
    const from = lastCall;
    const response = await realFetch(url, init).catch(e => { print(`   (${model}: no answer after ${((realNow() - from) / 1000).toFixed(0)} s, ${e.name})`); throw e; });
    const text = await response.text();
    const ms = realNow() - from;
    const [left, of] = ['remaining', 'limit'].map(n => Number(response.headers.get(`x-ratelimit-${n}-requests`) ?? NaN));
    if (left < of / 2 && !spared.has(model)) { // less than half of its day is left
        spared.add(model);
        print(`   (${model}: ${left} of ${of} calls left, full again in ${response.headers.get('x-ratelimit-reset-requests')}. It is kept for the app.)`);
    }
    if (response.ok) {
        service = model;
        took = ms;
        asked.push(whatItSaid(text));
        writeFileSync(file, JSON.stringify({ model, ms, text }));
    } else if (response.status === 429) print(`   (${model}: ${text.replace(/\borg[_-]\w+/g, '[account]').replace(/\s+/g, ' ').slice(0, 400)})`);
    else print(`   (${model}: ${response.status})`);
    return new Response(text, { status: response.status, headers: response.headers });
}) as typeof fetch;

/** For `--why`: the answer of the AI itself, before the code looked at it. */
const whatItSaid = (text: string) => { try { return `it said ${JSON.parse(text).choices[0].message.content.replace(/\s+/g, ' ')}`; } catch { return 'it said nothing that can be read'; } };

class RanOut extends Error {}

async function ask(db: any, say: string, n: number): Promise<Omit<Turn, 'wrong' | 'wrongChange'>> {
    const before = copyOf(db);
    service = '';
    took = 0;
    asked = [];
    const from = realNow();
    const res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, {
        message: say, message_id: `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`, clientTimezone: 'Asia/Kolkata',
    })).json();
    if (enough) throw enough;
    if (res.unreachable) throw new RanOut();
    return {
        say, answer: res.response?.dialogue_response ?? `(${res.error})`, buttons: (res.response?.proposed_options || []).map((o: any) => o.title),
        changes: differences(before, copyOf(db)), service: service || 'the code', ms: took || realNow() - from, asked,
    };
}

function grade(check: Check, turn: Omit<Turn, 'wrong' | 'wrongChange'>, inTalk: boolean): Pick<Turn, 'wrong' | 'wrongChange'> {
    const wrong: string[] = [];
    const does = check.does ?? [];
    const extra = turn.changes.filter(c => !does.some(d => d.test(c)));
    const asks = turn.answer.trim().endsWith('?') || turn.buttons.length > 0;
    if (extra.length) wrong.push(`changed what it should not: ${extra.join('; ')}`);
    if (!inTalk && !(turn.changes.length === 0 && check.orAsks && asks)) {
        for (const d of does.filter(d => !turn.changes.some(c => d.test(c)))) wrong.push(`did not do ${d}`);
    }
    if (check.asks && !asks) wrong.push('should have asked');
    if (!asks || !check.orAsks) for (const w of check.words ?? []) if (!w.test(turn.answer)) wrong.push(`does not say ${w}`);
    for (const w of check.not ?? []) if (w.test(turn.answer)) wrong.push(`should not say ${w}`);
    if (/[{}]|\b[bgtc]\d+\b/.test(turn.answer) || !turn.answer.trim()) wrong.push('shows code, or nothing');
    return { wrong, wrongChange: extra.length > 0 };
}

async function take(id: string, kind: string, world: World | undefined, checks: Check[], ends: RegExp[] = [], endsWithout: RegExp[] = []) {
    const db = newWeek(world);
    const turns: Turn[] = [];
    jest.setSystemTime(new Date(startOf(world ?? 'usual')));
    for (const [i, check] of checks.entries()) {
        // Between the messages, not inside one: she would think that the service is slow
        await sleep(Math.max(0, lastCall + WAIT_MS - realNow()));
        const turn = await ask(db, check.say, i + 1);
        turns.push({ ...turn, ...grade(check, turn, checks.length > 1) });
        jest.setSystemTime(Date.now() + 20_000);
    }
    const there: string[] = db.tables.schedule_blocks.map((b: any) => `${b.title} ${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`);
    const wrong = [
        ...ends.filter(e => !there.some(t => e.test(t))).map(e => `at the end there is no ${e}`),
        ...endsWithout.filter(e => there.some(t => e.test(t))).map(e => `at the end there still is ${e}`),
    ];
    results[id] = { id, kind, turns, wrong };
    mkdirSync(DIR, { recursive: true });
    writeFileSync(FILE, JSON.stringify(results, null, 1));
    show(results[id]);
}

/** Read by the code alone, the AI is not asked: `--casual=code` counts those, and shows no message. */
const CODE_ONLY = env('CASUAL') === 'code';
class NeedsAI extends Error {}
async function takeCasual(q: Casual) {
    jest.setSystemTime(new Date(NOON));
    const chat = await chatBefore(q);
    const before = copyOf(chat.db);
    if (!CODE_ONLY) await sleep(Math.max(0, lastCall + WAIT_MS - realNow()));
    const turn = await ask(chat.db, q.said, 1).catch(e => { if (CODE_ONLY && e instanceof RanOut) throw new NeedsAI(); throw e; });
    if (CODE_ONLY && usedAI) throw new NeedsAI();
    const graded = gradeCasual(q, chat, before.blocks, copyOf(chat.db).blocks, turn.answer);
    const others = turn.changes.filter(c => /^(?:listed|unlisted|ticked|changed)/.test(c));
    results[q.id] = { id: q.id, kind: `casual ${q.state}`, turns: [{ ...turn, wrong: graded.right && !others.length ? [] : [`means: ${q.means}`], wrongChange: graded.wrongBlock }], wrong: [] };
    mkdirSync(DIR, { recursive: true });
    writeFileSync(FILE, JSON.stringify(results, null, 1));
    if (!CODE_ONLY) show(results[q.id]);
}

const isRight = (r: Result) => r.wrong.length === 0 && r.turns.every(t => t.wrong.length === 0);
function show(r: Result) {
    print(`${isRight(r) ? 'right' : 'WRONG'}  ${r.id} (${r.kind})`);
    for (const t of r.turns) {
        print(`   > ${t.say}`);
        print(`   < ${t.answer}${t.buttons.length ? `  [${t.buttons.join(' / ')}]` : ''}   (${t.service}, ${(t.ms / 1000).toFixed(1)} s)`);
        if (env('WHY')) t.asked.forEach(a => print(`     ${a}`));
        t.changes.forEach(c => print(`     changed: ${c}`));
        t.wrong.forEach(w => print(`     WRONG: ${w}`));
    }
    r.wrong.forEach(w => print(`     WRONG: ${w}`));
}

it('the exam', async () => {
    const only = env('ONLY');
    const all = [
        ...SINGLES.map(s => ({ id: s.id, kind: s.kind, group: 'singles', run: () => take(s.id, s.kind, s.world, [s]) })),
        ...TALKS.map(t => ({ id: t.id, kind: 'talk', group: 'talks', run: () => take(t.id, 'talk', t.world, t.turns, t.ends, t.endsWithout) })),
        ...(/does-it|just-talk|new-/.test(only ?? '') ? DOES_IT.map(s => ({ id: s.id, kind: s.kind, group: 'his', run: () => take(s.id, s.kind, s.world, [s]) })) : []),
        ...(only?.includes('casual') ? CASUAL.map(c => ({ id: c.id, kind: `casual ${c.state}`, group: 'casual', run: () => takeCasual(c) })) : []),
    ].filter(q => !only || only.split(',').some(o => [q.id, q.kind, q.group].includes(o)));

    if (env('SHOW')) all.forEach(q => results[q.id] && show(results[q.id]));
    else {
        if (!CODE_ONLY) takeKeys();
        // One model on its own, to see which one reads best
        if (env('MODEL')) (list.lists as any).read = (list.lists as any).move = [env('MODEL')];
        jest.useFakeTimers({ now: new Date(NOON), advanceTimers: true, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
        for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation((...a) => { if (String(a[0]).startsWith('[AI]')) asked.push(String(a[0])); if (String(a[0]).includes('No AI could be reached')) usedAI = true; });
        let silent = 0;
        for (const q of all) {
            const old = results[q.id];
            if (old && !env('AGAIN') || old && env('AGAIN') === 'wrong' && isRight(old)) continue;
            try { usedAI = false; await q.run(); } catch (error) {
                if (error instanceof NeedsAI) { delete results[q.id]; needsAI.push(q.id); continue; }
                if (error instanceof Enough) { print(`not asked  ${q.id}: ${error.message}`); enough = null; continue; } // the next one may have saved answers
                if (!(error instanceof RanOut)) throw error;
                if (env('MODEL') || env('WITHOUT')) { print(`no answer  ${q.id}`); if (calls === 0 || ++silent < 3) continue; }
                print(`\nNo AI answers any more at "${q.id}". Run it again later, and it goes on from here.`);
                break;
            }
        }
    }
    const done = all.flatMap(q => results[q.id] ?? []);
    const count = (kind: (r: Result) => boolean) => `${done.filter(r => kind(r) && isRight(r)).length} of ${done.filter(kind).length} right`;
    print(`\nMessages: ${count(r => r.kind !== 'talk')}, of ${SINGLES.length}. Conversations: ${count(r => r.kind === 'talk')}, of ${TALKS.length}.`);
    print(`Wrong changes to the calendar: ${done.flatMap(r => r.turns).filter(t => t.wrongChange).length}. Calls of the AI this time: ${calls}.`);
    const casual = done.filter(r => r.kind.startsWith('casual'));
    for (const kind of [...new Set(casual.map(r => r.kind))]) print(`  ${kind}: ${count(r => r.kind === kind)}`);
    if (needsAI.length) print(`For the AI (${needsAI.length}): ${needsAI.join(',')}`);
    const wrong = done.filter(r => !isRight(r)).map(r => r.id);
    if (wrong.length) print(`Wrong: ${wrong.join(', ')}`);
    const read = done.flatMap(r => r.turns).filter(t => t.service !== 'the code').map(t => t.ms).sort((a, b) => a - b);
    if (read.length) print(`Half of the answers came within ${(read[read.length >> 1] / 1000).toFixed(1)} s, nine of ten within ${(read[Math.floor(read.length * 0.9)] / 1000).toFixed(1)} s.`);
    print(`Real calls today: ${sum()} (${Object.entries(counted).map(([m, n]) => `${m} ${n}`).join(', ')}).`);
}, 3 * 60 * 60_000);
