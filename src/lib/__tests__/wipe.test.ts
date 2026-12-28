type Listener = (e: Record<string, unknown>) => void;

/** As much of a page as a wipe needs. Everything on `log` is in the order it happened. */
function fakePage({ supported = true, reduced = false } = {}) {
    const log: string[] = [];
    const listeners: Record<string, Listener[]> = {};
    const leaving = new Set<() => void>();
    const transitions: { callback: () => void; refuse: () => void; start: () => Promise<void>; finish: () => Promise<void>; skipped: boolean }[] = [];
    const classes = new Set<string>();
    const under = { closest: () => null, dispatchEvent: (e: { type: string }) => { log.push(`passed on: ${e.type}`); } };
    const root = {
        classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) },
        get offsetHeight() { return 0; },
        animate: jest.fn(),
        addEventListener: (type: string, f: Listener) => { (listeners[type] ??= []).push(f); },
    };
    const startViewTransition = jest.fn((callback: () => void) => {
        const settle: Record<string, () => void> = {};
        const promise = (name: string) => new Promise<void>((resolve, reject) => { settle[name] = resolve; settle[`no ${name}`] = () => reject(new Error('refused')); });
        const ready = promise('ready'), finished = promise('finished');
        const tick = () => new Promise<void>(resolve => setTimeout(resolve));
        const mine = {
            callback, skipped: false,
            refuse: () => { settle['no ready'](); callback(); settle.finished(); },
            start: () => { callback(); settle.ready(); return tick(); },
            finish: () => { settle.finished(); return tick(); },
        };
        transitions.push(mine);
        return { ready, finished, updateCallbackDone: Promise.resolve(), skipTransition: () => { mine.skipped = true; settle['no ready'](); callback(); settle.finished(); } };
    });
    Object.assign(globalThis, {
        document: { documentElement: root, elementFromPoint: () => under, ...(supported && { startViewTransition }) },
        window: {
            innerWidth: 1000, innerHeight: 800, matchMedia: (query: string) => ({ matches: reduced && query.includes('reduce') }),
            addEventListener: (_: string, f: () => void) => leaving.add(f), removeEventListener: (_: string, f: () => void) => leaving.delete(f),
        },
        requestAnimationFrame: (f: () => void) => setTimeout(f),
        MouseEvent: class { constructor(public type: string) {} },
    });
    const fire = (type: string, target: unknown = root) =>
        listeners[type]?.forEach(f => f({ target, isTrusted: true, clientX: 5, clientY: 5, stopImmediatePropagation: () => log.push('kept from the page') }));
    const leave = () => [...leaving].forEach(f => f());
    return { log, root, classes, transitions, startViewTransition, fire, leave };
}
const buttonAt = (left: number, top: number, width = 40, height = 20) =>
    ({ getBoundingClientRect: () => ({ left, top, width, height }) }) as unknown as Element;
const tick = () => new Promise(resolve => setTimeout(resolve));

let wipeFrom: typeof import('../wipe').wipeFrom;
let circleFrom: typeof import('../wipe').circleFrom;
beforeEach(() => {
    jest.resetModules();
    ({ wipeFrom, circleFrom } = require('../wipe'));
});
afterEach(() => {
    for (const name of ['document', 'window', 'MouseEvent', 'requestAnimationFrame']) delete (globalThis as Record<string, unknown>)[name];
});

describe('the circle', () => {
    it.each([
        ['in the middle', [480, 390], { x: 500, y: 400, radius: Math.hypot(500, 400) }],
        ['in the top left corner', [0, 0], { x: 20, y: 10, radius: Math.hypot(980, 790) }],
        ['in the bottom right corner', [960, 780], { x: 980, y: 790, radius: Math.hypot(980, 790) }],
        ['at the top right', [900, 40], { x: 920, y: 50, radius: Math.hypot(920, 750) }],
    ])('starts at the middle of a button %s and reaches the furthest corner', (_, [left, top], expected) => {
        expect(circleFrom(buttonAt(left, top), 1000, 800)).toEqual(expected);
    });

    it('is not there for a button that has left the page', () => {
        expect(circleFrom(buttonAt(0, 0, 0, 0), 1000, 800)).toBeNull();
    });

    it('grows over the new look, measured before the change', async () => {
        const page = fakePage();
        let left = 480;
        const button = { getBoundingClientRect: () => ({ left, top: 390, width: 40, height: 20 }) } as unknown as Element;
        wipeFrom(button, () => { left = 0; });
        await page.transitions[0].start();
        const [{ clipPath }, options] = page.root.animate.mock.calls[0];
        expect(clipPath).toEqual(['circle(0px at 500px 400px)', `circle(${Math.hypot(500, 400)}px at 500px 400px)`]);
        expect(options).toMatchObject({ duration: 600, pseudoElement: '::view-transition-new(root)' });
    });
});

describe('a plain switch', () => {
    it.each([
        ['without support', { supported: false }, buttonAt(0, 0)],
        ['with reduced motion', { reduced: true }, buttonAt(0, 0)],
        ['without a button', {}, null],
        ['from a button that is gone', {}, buttonAt(0, 0, 0, 0)],
    ])('%s: at once, once and without a wipe', (_, options, button) => {
        const page = fakePage(options);
        const change = jest.fn();
        wipeFrom(button, change);
        expect(change).toHaveBeenCalledTimes(1);
        expect(page.startViewTransition).not.toHaveBeenCalled();
        expect(page.classes.size).toBe(0);
    });
});

describe('the change', () => {
    it('is made once, with the fades off until the wipe has begun', async () => {
        const page = fakePage();
        const change = jest.fn(() => { expect(page.classes.has('wiping')).toBe(true); });
        wipeFrom(buttonAt(0, 0), change);
        expect(change).not.toHaveBeenCalled();
        await page.transitions[0].start();
        expect(page.classes.size).toBe(0);
        await page.transitions[0].finish();
        page.leave();
        expect(change).toHaveBeenCalledTimes(1);
    });

    it('is made once when the wipe is refused, and that is no error', async () => {
        const page = fakePage();
        const change = jest.fn();
        const lost = jest.fn();
        process.on('unhandledRejection', lost);
        wipeFrom(buttonAt(0, 0), change);
        page.transitions[0].refuse();
        await tick();
        process.off('unhandledRejection', lost);
        expect(change).toHaveBeenCalledTimes(1);
        expect(lost).not.toHaveBeenCalled();
        expect(page.root.animate).not.toHaveBeenCalled();
        expect(page.classes.size).toBe(0);
    });

    it('is made once when the browser will not even begin', () => {
        const page = fakePage();
        page.startViewTransition.mockImplementation(() => { throw new Error('no'); });
        const change = jest.fn();
        wipeFrom(buttonAt(0, 0), change);
        expect(change).toHaveBeenCalledTimes(1);
        expect(page.classes.size).toBe(0);
    });

    it('does not wait for a browser that keeps it waiting', () => {
        jest.useFakeTimers();
        const page = fakePage();
        const change = jest.fn();
        wipeFrom(buttonAt(0, 0), change);
        jest.advanceTimersByTime(499);
        expect(change).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        jest.useRealTimers();
        expect(page.transitions[0].skipped).toBe(true);
        expect(change).toHaveBeenCalledTimes(1);
    });

    it('is made at once when the page is closed before the browser gets to it', () => {
        const page = fakePage();
        const change = jest.fn();
        wipeFrom(buttonAt(0, 0), change);
        page.leave();
        expect(change).toHaveBeenCalledTimes(1);
        page.transitions[0].callback();
        expect(change).toHaveBeenCalledTimes(1);
    });
});

describe('a second tap', () => {
    it('during the wipe ends it and goes on to what is under it', async () => {
        const page = fakePage();
        wipeFrom(buttonAt(0, 0), () => {});
        await page.transitions[0].start();
        page.fire('click');
        expect(page.transitions[0].skipped).toBe(true);
        await tick();
        await tick();
        expect(page.log).toEqual(['kept from the page', 'passed on: click']);
    });

    it('that began during the wipe and ended after it goes on too', async () => {
        const page = fakePage();
        wipeFrom(buttonAt(0, 0), () => {});
        await page.transitions[0].start();
        page.fire('pointerdown');
        await page.transitions[0].finish();
        page.fire('click');
        expect(page.log).toEqual(['kept from the page', 'passed on: click']);
        page.fire('click');
        expect(page.log).toHaveLength(2);
    });

    it('goes before a later one that the page gets itself', async () => {
        const page = fakePage();
        wipeFrom(buttonAt(0, 0), () => {});
        await page.transitions[0].start();
        page.fire('click');
        page.fire('click', 'a button');
        expect(page.log).toEqual(['kept from the page', 'passed on: click']);
        await tick();
        await tick();
        expect(page.log).toHaveLength(2);
    });

    it('before the first change is made finds that change made', () => {
        const page = fakePage();
        const change = jest.fn();
        wipeFrom(buttonAt(0, 0), change);
        page.fire('click', 'a button');
        expect(change).toHaveBeenCalledTimes(1);
        expect(page.log).toEqual([]);
    });

    it('that starts another wipe makes both changes in order', async () => {
        const page = fakePage();
        const made: number[] = [];
        wipeFrom(buttonAt(0, 0), () => { made.push(1); });
        wipeFrom(buttonAt(0, 0), () => { made.push(2); });
        expect(made).toEqual([1]);
        page.transitions[0].refuse();
        await tick();
        expect(page.classes.has('wiping')).toBe(true);
        await page.transitions[1].start();
        expect(made).toEqual([1, 2]);
        expect(page.classes.size).toBe(0);
    });
});
