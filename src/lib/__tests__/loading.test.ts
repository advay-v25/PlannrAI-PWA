import { FADE_MS, GIVE_UP_MS, LEAST_MS, nextLoad, QUIET_MS, type Load } from '../loading';

/** Every phase with its time, for an answer after `answer` ms. Moves on only when told to, as timers do. */
function run(answer: number, { fails = false, until = 60_000 } = {}) {
    let load: Load = { phase: 'quiet', since: 0 }, now = 0;
    const seen: [string, number][] = [['quiet', 0]];
    while (now <= until) {
        const next = nextLoad(load, now, now < answer || fails, fails && now >= answer);
        if (next.phase !== load.phase) seen.push([next.phase, now]);
        load = { phase: next.phase, since: next.since };
        if (load.phase === 'done') break;
        const times = [now < answer ? answer : Infinity, next.wait === undefined ? Infinity : now + next.wait].filter(t => t > now);
        const at = Math.min(...times);
        if (!Number.isFinite(at)) break;
        now = at;
    }
    return seen;
}

describe('waiting for a page', () => {
    it('shows no skeleton for what is there at once', () => {
        expect(run(100)).toEqual([['quiet', 0], ['done', 100]]);
    });
    it('keeps a skeleton that was shown for a moment', () => {
        expect(run(QUIET_MS + 20)).toEqual([['quiet', 0], ['shown', QUIET_MS], ['fading', QUIET_MS + LEAST_MS], ['done', QUIET_MS + LEAST_MS + FADE_MS]]);
    });
    it('hands over as soon as a slow answer is there', () => {
        expect(run(2000)).toEqual([['quiet', 0], ['shown', QUIET_MS], ['fading', 2000], ['done', 2000 + FADE_MS]]);
    });
    it('says so when it takes too long, and still shows what comes later', () => {
        expect(run(Infinity)).toEqual([['quiet', 0], ['shown', QUIET_MS], ['late', QUIET_MS + GIVE_UP_MS]]);
        expect(run(20_000).at(-1)).toEqual(['done', 20_000]);
    });
    it('never leaves the skeleton after a failure', () => {
        expect(run(2000, { fails: true }).at(-1)).toEqual(['failed', 2000]);
        expect(run(100, { fails: true })).toEqual([['quiet', 0], ['failed', 100]]);
    });
    it('shows the skeleton at once when tried again', () => {
        expect(nextLoad({ phase: 'failed', since: 0 }, 5000, true, false).phase).toBe('shown');
    });
    it('does not go back to a skeleton once the page is there', () => {
        expect(nextLoad({ phase: 'done', since: 0 }, 9000, true, false).phase).toBe('done');
        expect(nextLoad({ phase: 'done', since: 0 }, 9000, true, true).phase).toBe('done');
    });
});
