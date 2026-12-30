import { leaveFor } from '@/hooks/use-account-watch';
import { clearPageCopies, copyOf, inPieces, isLoading, keepCopy, type PageCopy } from '@/lib/page-copies';
import { MENU_ITEMS, PREVIEWED, previewOf } from '../menu-items';

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }));

const DAY = '2026-12-30';
const copy = (changes: Partial<PageCopy> = {}) => ({ page: {}, scrolled: [], width: 1000, height: 800, day: DAY, look: 'dark', ...changes }) as unknown as PageCopy;
const show = (href: string, pathname = '/app', day = DAY, look = 'dark') => previewOf(href, pathname, day, look);

beforeEach(clearPageCopies);

test('every word of the sidebar has a preview, and Settings', () => {
    expect(PREVIEWED.map(item => item.href)).toEqual([...MENU_ITEMS.sidebar.map(item => item.href), '/app/settings']);
});

test('a page that was open shows how it was left, another one its outline', () => {
    const goals = copy();
    keepCopy('/app/goals', goals);
    expect(show('/app/goals')).toBe(goals);
    expect(show('/app/calendar')).toBe('outline');
});

test('the page that is open shows nothing, and neither does what is not in the menu', () => {
    keepCopy('/app/goals', copy());
    expect(show('/app/goals', '/app/goals')).toBeNull();
    expect(show('/app/daily-review', '/app/weekly-review')).toBeNull();
    expect(show('/app/pro')).toBeNull();
});

test('of each page there is one copy, the last one', () => {
    const last = copy();
    keepCopy('/app/goals', copy());
    keepCopy('/app/goals', last);
    expect(show('/app/goals')).toBe(last);
});

test('a copy of yesterday or in the other colours is thrown away, and does not come back', () => {
    keepCopy('/app', copy());
    keepCopy('/app/goals', copy());
    expect(show('/app/goals', '/app', '2026-12-31')).toBe('outline');
    expect(copyOf('/app', DAY, 'dark')).toBeUndefined();

    keepCopy('/app/goals', copy());
    expect(show('/app/goals', '/app', DAY, 'light')).toBe('outline');
    expect(show('/app/goals')).toBe('outline');
});

test('whoever leaves an account leaves no copies', () => {
    const replace = jest.fn();
    (globalThis as { window?: unknown }).window = { location: { replace } };
    keepCopy('/app/goals', copy());
    leaveFor('/login');
    expect(replace).toHaveBeenCalledWith('/login');
    expect(show('/app/goals')).toBe('outline');
    delete (globalThis as { window?: unknown }).window;
});

test('a page that is empty or still an outline is not copied', () => {
    const page = (childElementCount: number, skeleton: object | null) => ({ childElementCount, querySelector: () => skeleton }) as unknown as Element;
    expect(isLoading(page(0, null))).toBe(true);
    expect(isLoading(page(1, {}))).toBe(true);
    expect(isLoading(page(1, null))).toBe(false);
});

describe('work in pieces', () => {
    let time = 0;
    const now = () => time;
    function* work(steps: number) {
        for (let i = 0; i < steps; i++) {
            time += 3;
            yield;
        }
        return 'all of it';
    }
    beforeEach(() => { time = 0; });

    test('rests after every 8 ms and gives everything', async () => {
        const rested: number[] = [];
        expect(await inPieces(work(10), async () => { rested.push(time); }, () => true, now)).toBe('all of it');
        expect(rested).toEqual([9, 18, 27]);
    });

    test('gives nothing instead of a half when the page changed in between', async () => {
        let rests = 0;
        expect(await inPieces(work(10), async () => { rests++; }, () => rests < 2, now)).toBeNull();
        expect(rests).toBe(2);
    });
});
