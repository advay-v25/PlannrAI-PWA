import { leaveFor } from '@/hooks/use-account-watch';
import { asking, changedAt, changedAtAddress, freshAhead, isFresh, isOutdated, keepAhead, forgetAhead, lastAhead, STALE_MS, type Ahead } from '../ahead';

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }));

const notes = (...titles: string[]) => titles.map(title => ({ id: title, title })) as unknown as Ahead['notes'];
const keep = (...titles: string[]) => keepAhead('notes', notes(...titles), asking('notes'));
let now = 1000;

beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-30T10:00:00'), doNotFake: ['performance'] });
    jest.spyOn(performance, 'now').mockImplementation(() => now);
    forgetAhead();
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

test('a page can open with it for five minutes, and a picture can be made of it after that too', () => {
    keep('Milk');
    expect(freshAhead('notes')).toEqual(notes('Milk'));
    now += STALE_MS;
    expect(freshAhead('notes')).toBeUndefined();
    expect(lastAhead('notes')).toEqual(notes('Milk'));
});

test('one of yesterday is worth nothing', () => {
    keep('Milk');
    jest.setSystemTime(new Date('2026-12-31T00:01:00'));
    expect(lastAhead('notes')).toBeUndefined();
    expect(isFresh('notes')).toBe(false);
});

test('the same answer again is no reason for another picture', () => {
    keep('Milk');
    const first = changedAt('notes');
    now += 100;
    keep('Milk');
    expect(changedAt('notes')).toBe(first);
    keep('Milk', 'Eggs');
    expect(changedAt('notes')).toBe(now);
});

test('a change makes what it can show up in old, and nothing else', () => {
    keep('Milk');
    keepAhead('chats', [], asking('chats'));
    changedAtAddress('/api/todos');
    expect(isOutdated('notes')).toBe(true);
    expect(isOutdated('chats')).toBe(false);
    // Remembering that a review was opened, or how a page is used
    changedAtAddress('/api/daily-review/opened');
    expect(isOutdated('chats')).toBe(false);
});

test('an answer that was on its way during a change may not have it in it', () => {
    const asked = asking('notes');
    changedAtAddress('/api/todos');
    keepAhead('notes', notes('Milk'), asked);
    expect(lastAhead('notes')).toEqual(notes('Milk'));
    expect(freshAhead('notes')).toBeUndefined();
});

test('nothing is left for the next account, and an answer for the last one is not kept', () => {
    const replace = jest.fn();
    (globalThis as { window?: unknown }).window = { location: { replace } };
    keep('Milk');
    const asked = asking('notes');
    leaveFor('/login');
    expect(replace).toHaveBeenCalledWith('/login');
    expect(lastAhead('notes')).toBeUndefined();
    keepAhead('notes', notes('Milk'), asked);
    expect(lastAhead('notes')).toBeUndefined();
    delete (globalThis as { window?: unknown }).window;
});
