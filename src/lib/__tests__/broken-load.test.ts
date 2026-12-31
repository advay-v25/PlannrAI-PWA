type Loaded = typeof import('@/lib/broken-load');
type Style = ReturnType<typeof style>;
const style = (sheet: object | null = null) => {
    const link = { tagName: 'LINK', rel: 'stylesheet', href: '/_next/static/css/a.css', sheet, again: 0, after: () => { link.again++; }, cloneNode: () => ({}), hasAttribute: () => false };
    return link;
};

/** A tab: its storage outlives a full load, everything else begins anew. */
function tab({ blocked = false, onLine = true } = {}) {
    const stored = new Map<string, string>();
    const went: string[] = [], said: string[] = [];
    const storage = {
        getItem: (k: string) => { if (blocked) throw new Error('blocked'); return stored.get(k) ?? null; },
        setItem: (k: string, v: string) => { if (blocked) throw new Error('blocked'); stored.set(k, v); },
        removeItem: (k: string) => { if (blocked) throw new Error('blocked'); stored.delete(k); },
    };
    const open = (pathname: string, there: { styles?: Style[]; scripts?: string[]; came?: number } = {}): Loaded => {
        const listeners: [string, (e: unknown) => void][] = [];
        const classes = new Set<string>();
        const page = {
            location: { pathname, assign: (to: string) => went.push(to), reload: () => went.push(`again ${pathname}`) },
            addEventListener: (kind: string, f: (e: unknown) => void) => listeners.push([kind, f]),
            webpackChunk_N_E: Array(there.came ?? 0).fill([]),
            sessionStorage: storage, navigator: { onLine },
            document: { documentElement: { classList: classes, appendChild: (el: { innerHTML: string }) => said.push(el.innerHTML) }, createElement: () => ({ style: {}, setAttribute: () => {} }),
                querySelectorAll: (q: string) => (q.startsWith('link') ? there.styles ?? [] : (there.scripts ?? []).map(src => ({ src, noModule: false, hasAttribute: () => false }))) },
            fail: (src: string, tagName = 'LINK') => listeners.forEach(([kind, f]) => kind === 'error' && f({ target: { src, tagName, hasAttribute: () => false } })),
            failStyle: (style: Style) => listeners.forEach(([kind, f]) => kind === 'error' && f({ target: style })),
            finish: () => listeners.forEach(([kind, f]) => kind === 'load' && f({})),
            classes,
        };
        for (const [name, value] of Object.entries({ ...page, window: page })) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
        let loaded!: Loaded;
        jest.isolateModules(() => { loaded = jest.requireActual('@/lib/broken-load'); });
        new Function(loaded.EARLY)();
        return loaded;
    };
    return { open, went, said, stored, page: () => (globalThis as unknown as { window: { fail: (src: string, tagName?: string) => void; failStyle: (style: Style) => void; finish: () => void; classes: Set<string> } }).window };
}
const chunk = Object.assign(new Error('Loading chunk 7360 failed.'), { name: 'ChunkLoadError' });
const mistake = new TypeError("Cannot read properties of null (reading 'title')");

describe('one small failure on the way in (Prompt 95 §1)', () => {
    beforeEach(() => { jest.useFakeTimers({ now: new Date('2026-12-30T11:00:00Z') }); jest.spyOn(console, 'error').mockImplementation(() => {}); });
    afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

    it('a file of the app that did not come is noticed from the first HTML on, a picture is not', () => {
        const t = tab(), m = t.open('/');
        t.page().fail('/some-picture.png');
        expect(m.hasMissed()).toBe(false);
        t.page().fail('/_next/static/chunks/app/app/layout-1.js');
        expect(m.hasMissed()).toBe(true);
    });

    it('a script of the first HTML that does not come is not waited for: once anew, then a message with a way on', () => {
        const t = tab();
        t.open('/app/goals');
        t.page().fail('/_next/static/chunks/main-app.js', 'SCRIPT');
        t.page().fail('/_next/static/chunks/other.js', 'SCRIPT');
        expect([t.went, t.said]).toEqual([['again /app/goals'], []]);
        t.open('/app/goals');
        t.page().fail('/_next/static/chunks/main-app.js', 'SCRIPT');
        expect(t.went).toHaveLength(1);
        expect(t.said[0]).toMatch(/Something went wrong.*Try again.*<a href="\/app"/);
    });

    it('Prompt 96: styles that failed before anyone could notice are asked for once more, and then the page is loaded anew', () => {
        const t = tab(), link = style(), fine = style({});
        t.open('/app/goals', { styles: [link, { ...fine, href: '/_next/static/css/b.css' }] });
        expect([link.again, fine.again, t.went]).toEqual([1, 0, []]);
        t.page().failStyle(link);
        expect([link.again, t.went]).toEqual([1, ['again /app/goals']]);
    });

    it('Prompt 96: a script that failed before anyone could notice is missed when everything has arrived', () => {
        const scripts = ['1', '2', '3'].map(n => `/_next/static/chunks/${n}-00000000000000a${n}.js`);
        const whole = tab();
        whole.open('/app', { scripts: [...scripts, '/_next/static/chunks/webpack-00000000000000aa.js'], came: 3 });
        whole.page().finish();
        expect(whole.went).toEqual([]);
        const t = tab();
        t.open('/app', { scripts, came: 2 });
        t.page().finish();
        expect(t.went).toEqual(['again /app']);
    });

    it('a page that only misses a file is loaded anew once, and then says so', () => {
        const t = tab();
        const first = t.open('/app/calendar');
        expect(first.isWorthAnother(mistake)).toBe(false);
        expect(first.isWorthAnother(chunk)).toBe(true);
        expect(first.startPageOver()).toBe(true);
        expect(t.went).toEqual(['again /app/calendar']);
        const second = t.open('/app/calendar');
        expect(second.isWorthAnother(chunk)).toBe(false);
        expect(second.startPageOver()).toBe(false);
        // A file that hangs fails much later, and that is still the same failure
        jest.advanceTimersByTime(120_000);
        expect(second.isWorthAnother(chunk)).toBe(false);
        jest.advanceTimersByTime(300_000);
        expect(second.isWorthAnother(chunk)).toBe(true);
    });

    it('while the logo is on the screen any failure is worth another try, at the page it stays for, with the logo there', () => {
        const t = tab(), m = t.open('/');
        m.setLogoWay('/login');
        expect(m.isWorthAnother(mistake)).toBe(true);
        m.startPageOver();
        expect(t.went).toEqual(['/login']);
        t.open('/login');
        expect(t.page().classes.has('from-logo')).toBe(true);
        // Only for that one page
        t.open('/login');
        expect(t.page().classes.has('from-logo')).toBe(false);
    });

    it('never goes round when it cannot be remembered, and does not leave a page without a connection', () => {
        expect(tab({ blocked: true }).open('/app').isWorthAnother(chunk)).toBe(false);
        expect(tab({ onLine: false }).open('/app').isWorthAnother(chunk)).toBe(false);
    });

    it('keeps what it was, and nothing of what the address asked', () => {
        const t = tab(), m = t.open('/app/coach');
        m.noteError(chunk);
        expect(JSON.parse(t.stored.get('plannrai-last-error')!)).toEqual({ name: 'ChunkLoadError', message: 'Loading chunk 7360 failed.', address: '/app/coach', time: '2026-12-30T11:00:00.000Z' });
        expect(() => m.noteError(null)).not.toThrow();
    });

    it.each(['Connection closed.', 'Failed to fetch', 'Load failed', 'Loading CSS chunk 3 failed'])('%s is a failure of loading', message => {
        expect(tab().open('/app').isLoadingError(new Error(message))).toBe(true);
    });
});
