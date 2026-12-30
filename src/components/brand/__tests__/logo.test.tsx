import { renderToString } from 'react-dom/server';
import type { ReactNode } from 'react';

let pathname = '/';
const router = { push: jest.fn(), prefetch: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => router }));

/** What each button of the front page does when it is pressed. */
const presses: ((e: object) => Promise<void>)[] = [];
jest.mock('@/components/ui/liquid-glass-button', () => ({
    LiquidGlassButton: ({ children, href, onClick }: { children: ReactNode; href: string; onClick: (e: object) => Promise<void> }) => {
        presses.push(onClick);
        return <a href={href}>{children}</a>;
    },
}));

import LandingPage from '@/app/page';
import { startFor } from '@/components/brand/get-started';
import { LogoLayer } from '@/components/brand/logo-layer';
import * as journey from '@/lib/logo-journey';
import { pathOf } from '@/lib/logo-motion';

const SESSION = 'theme=dark; sb-abc-auth-token.0=base64-xyz';

describe('the front page', () => {
    const html = renderToString(<LandingPage />);

    it('is complete in the HTML from the server, with the logo', () => {
        for (const text of ['PlannrAI', 'Build how you want to, adapt when you need to.', 'Get Started Free', 'Initialize PlannrAI', 'A Chief of Staff for Your Life']) expect(html).toContain(text);
        expect(html).toContain('star-core');
        expect(html.match(/<a href="\/login"/g)).toHaveLength(2);
    });

    it('zooms out once per visit, and not on the way to the app', () => {
        const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('plannrai-intro'))!;
        const stored = new Map<string, string>();
        const open = (already: string[] = []) => {
            const classes = new Set(already);
            const list = { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c), contains: (c: string) => classes.has(c) };
            new Function('document', 'sessionStorage', 'location', 'addEventListener', 'removeEventListener', 'setTimeout', script)(
                { documentElement: { classList: list }, querySelector: () => null },
                { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) },
                { hash: '' }, () => {}, () => {}, () => {},
            );
            return classes.has('intro');
        };
        expect(open(['to-the-app'])).toBe(false);
        expect(open()).toBe(true);
        expect(open()).toBe(false);
    });
});

describe('Get Started', () => {
    const logo = {}, parts: Element[] = [];
    const left = jest.spyOn(journey, 'leaveInto').mockResolvedValue(true);
    const press = (n: number, keys = {}) => presses[n]({ button: 0, preventDefault: jest.fn(), ...keys });
    const browser = globalThis as unknown as Record<string, unknown>;
    beforeEach(() => {
        jest.useFakeTimers();
        presses.length = 0;
        jest.clearAllMocks();
        journey.useJourney.setState({ phase: 'idle', problem: null });
        renderToString(<LandingPage />);
        browser.document = { cookie: '', querySelector: () => logo, querySelectorAll: () => parts };
        browser.window = { location: { href: '/' } };
    });
    afterEach(() => { jest.useRealTimers(); delete browser.document; delete browser.window; });

    it('knows where to go before it goes', () => {
        expect(startFor(SESSION)).toBe('/app');
        expect(startFor('theme=dark')).toBe('/login');
        expect(startFor('sb-abc-auth-token=')).toBe('/login');
    });

    it.each([['', '/login'], [SESSION, '/app']])('is the same movement for both buttons (%s)', async (cookie, to) => {
        (browser.document as { cookie: string }).cookie = cookie;
        await press(0);
        await press(1);
        expect(left).toHaveBeenCalledTimes(2);
        expect(left.mock.calls[0]).toEqual(left.mock.calls[1]);
        expect(router.push.mock.calls).toEqual([[to], [to]]);
    });

    it('loads the next page whole when something did not arrive while this one was open', async () => {
        browser.window = { __missed: 1, location: { href: '/' } };
        const pressed = press(0);
        await jest.advanceTimersByTimeAsync(1000);
        await pressed;
        expect(router.push).not.toHaveBeenCalled();
        expect((browser.window as { location: { href: string } }).location.href).toBe('/login');
    });

    it('leaves a new tab to the browser, and a second press alone', async () => {
        await press(0, { metaKey: true });
        await press(0, { button: 1 });
        journey.useJourney.setState({ phase: 'leaving' });
        await press(0);
        expect(left).not.toHaveBeenCalled();
        expect(router.push).not.toHaveBeenCalled();
    });

    it('says so when the next page has not come after 8 seconds', () => {
        const again = jest.fn();
        journey.useJourney.setState({ phase: 'waiting' });
        journey.expect(again);
        jest.advanceTimersByTime(7999);
        expect(journey.useJourney.getState().problem).toBeNull();
        jest.advanceTimersByTime(1);
        expect(journey.useJourney.getState().problem?.onRetry).toBe(again);
        journey.arrived();
        expect(journey.useJourney.getState().problem).toBeNull();
    });
});

describe('the logo over the pages', () => {
    it.each([['/app', true], ['/app/goals', false], ['/login', false], ['/', false]])('%s opens with it: %s', (path, isThere) => {
        pathname = path;
        const html = renderToString(<LogoLayer />);
        expect(html).toContain(`data-state="${isThere ? 'waiting' : 'idle'}"`);
        expect(html.includes('Loading')).toBe(isThere);
    });

    it('lies exactly over the logo of a page', () => {
        // A logo of 64px at (163, 390) on a phone; its own is 84px in the middle of 390 x 844
        expect(journey.placeOver({ left: 163, top: 390, width: 64 }, 84, { width: 390, height: 844 })).toBe(`translate(0px, 0px) scale(${64 / 84})`);
    });

    it('takes in what is close first, and everything ends in its middle', () => {
        const middle = { x: 640, y: 380 };
        const near = pathOf({ left: 600, top: 440, width: 80, height: 40 }, middle, 744);
        const far = pathOf({ left: 0, top: 0, width: 200, height: 80 }, middle, 744);
        expect(near.far).toBeLessThan(far.far);
        expect([far.dx, far.dy]).toEqual([540, 340]);
        expect(far.scale).toBeLessThan(0.1);
    });
});
