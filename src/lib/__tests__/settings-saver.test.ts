/** Prompt 102, section 4: every setting is saved as it is changed, in order, and nothing gets lost. */
const post = jest.fn();
const updateProfile = jest.fn();
const refreshed = jest.fn();
jest.mock('@/lib/api-client', () => ({ apiClient: { post: (...a: any[]) => post(...a) } }));
jest.mock('@/stores', () => ({ useUserStore: { getState: () => ({ profile: { bio_data: { failure_modes: ['x'] } }, updateProfile }) } }));
jest.mock('@/lib/events', () => ({ dispatchAppEvent: (e: any) => refreshed(e.type) }));

import { CALM_AFTER, createSettingsSaver, SAVED_FOR } from '../settings-saver';

/** Requests that wait for an answer, in the order they were sent. */
let open: Array<{ body: any; options: any; ok: () => Promise<void>; fail: (status?: number, message?: string) => Promise<void> }>;
const quiet = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const all: any[] = [];
beforeEach(() => {
    jest.useFakeTimers();
    open = [];
    all.length = 0;
    for (const mock of [post, updateProfile, refreshed]) mock.mockReset();
    post.mockImplementation((_url: string, body: any, options: any) => new Promise<void>((resolve, reject) => {
        all.push(body);
        open.push({
            body, options,
            ok: () => { resolve(); return quiet(); },
            fail: (status, message = 'no') => { reject(Object.assign(new Error(message), { status })); return quiet(); },
        });
    }));
});
afterEach(() => { jest.useRealTimers(); });
const start = (prefs: any = { buffer_min: 10, wake_time: '07:00', sleep_start: '23:00' }) => {
    const saver = createSettingsSaver();
    saver.opened(prefs);
    return saver;
};

it('one after the other, with only what changed, and what comes meanwhile goes together', async () => {
    const saver = start();
    saver.change({ buffer_min: 15 });
    saver.change({ allow_weekend_work: false });
    saver.change({ buffer_min: 5 });
    saver.change({ wake_time: '06:30' });
    expect(all).toEqual([{ buffer_min: 15 }]);
    expect(saver.state()).toBe('idle');
    await open[0].ok();
    expect(all).toEqual([{ buffer_min: 15 }, { allow_weekend_work: false, buffer_min: 5, wake_time: '06:30' }]);
    expect(saver.state()).toBe('idle'); // not "Saved" while something is on its way
    await open[1].ok();
    expect(saver.state()).toBe('saved');
    jest.advanceTimersByTime(SAVED_FOR);
    expect(saver.state()).toBe('idle');
    expect(all).toHaveLength(2);
});

it('the calendar hears of it once, after the last change, and not at all about her name', async () => {
    const saver = start();
    for (const wake_time of ['06:00', '06:15', '06:30']) {
        saver.change({ wake_time });
        await open.at(-1)!.ok();
        jest.advanceTimersByTime(CALM_AFTER - 100);
    }
    expect(refreshed).not.toHaveBeenCalled();
    jest.advanceTimersByTime(CALM_AFTER);
    expect(refreshed).toHaveBeenCalledTimes(1);
    saver.change({ coach_name: 'Max', proactive_level: 'low' });
    await open.at(-1)!.ok();
    jest.advanceTimersByTime(CALM_AFTER * 2);
    expect(refreshed).toHaveBeenCalledTimes(1);
    expect(updateProfile).toHaveBeenCalledWith({ bio_data: { failure_modes: ['x'], coach_name: 'Max' } });
});

it('leaving: what waits goes at once, kept alive, without waiting for the one before, and with what is still being typed', async () => {
    const saver = start();
    saver.field(() => saver.change({ workout_min_per_day: 45 }));
    saver.change({ buffer_min: 15 });
    saver.change({ wake_time: '06:00' });
    saver.leave();
    // The first may not have left yet, so it goes along
    expect(all).toEqual([{ buffer_min: 15 }, { buffer_min: 15, wake_time: '06:00', workout_min_per_day: 45 }]);
    saver.leave(); // hidden first, and then closed
    expect(all.slice(2)).toEqual([{ workout_min_per_day: 45 }]);
    expect(open.slice(0, 2).map(o => o.options)).toMatchObject([{ keepalive: true, hurry: false }, { keepalive: true, hurry: true, skipAuth: true }]);
    for (const request of [...open].reverse()) await request.ok();
    expect(saver.state()).toBe('saved');
    expect(all).toHaveLength(3);
});

it('closing while typing, with nothing else on its way: that too leaves at once', () => {
    const saver = start();
    saver.field(() => saver.change({ workout_min_per_day: 45 }));
    saver.leave();
    expect(open.map(o => [o.body, o.options.hurry, o.options.skipAuth])).toEqual([[{ workout_min_per_day: 45 }, true, true]]);
});

it('left for another page: that one hears of it as soon as it is saved', async () => {
    const saver = start();
    saver.change({ buffer_min: 15 });
    saver.left();
    await open[0].ok();
    expect(refreshed).toHaveBeenCalledTimes(1);
});

it('no network: "Not saved" stays, the choice is kept, and goes with the next one', async () => {
    const saver = start();
    saver.change({ buffer_min: 15 });
    await open[0].fail();
    expect(saver.state()).toBe('failed');
    jest.advanceTimersByTime(60_000);
    expect(saver.state()).toBe('failed');
    expect(saver.unsaved()).toEqual({ buffer_min: 15 });
    saver.retry();
    expect(saver.state()).toBe('failed'); // until it worked
    await open[1].fail(500);
    saver.change({ wake_time: '06:00' });
    expect(all.at(-1)).toEqual({ buffer_min: 15, wake_time: '06:00' });
    await open[2].ok();
    expect(saver.state()).toBe('saved');
    expect(saver.unsaved()).toEqual({});
});

it('one that failed does not come back over a newer choice', async () => {
    const saver = start();
    saver.change({ buffer_min: 15 });
    saver.change({ buffer_min: 5 });
    await open[0].fail();
    expect(saver.unsaved()).toEqual({ buffer_min: 5 });
    saver.retry();
    expect(all.at(-1)).toEqual({ buffer_min: 5 });
    // The same while the page is closing, when two are on their way at once
    saver.change({ buffer_min: 10 });
    saver.leave();
    await open[2].ok();
    await open[1].fail();
    expect(saver.unsaved()).toEqual({});
});

it('refused: back to the last good one, with the reason, and the others are saved', async () => {
    const saver = start();
    const refused = jest.fn();
    saver.onRefused(refused);
    saver.change({ buffer_min: 15 });
    saver.change({ wake_time: '99:00' as any });
    saver.change({ sleep_start: '22:00' });
    await open[0].ok();
    await open[1].fail(400, 'wake_time: no');
    await open[2].fail(400, 'wake_time: Invalid time format');
    await open[3].ok();
    expect(all.slice(2)).toEqual([{ wake_time: '99:00' }, { sleep_start: '22:00' }]);
    expect(refused.mock.calls).toEqual([[{ wake_time: '07:00' }, 'Invalid time format']]);
    expect(saver.unsaved()).toEqual({});
    // The last good one is what was saved here, also when an older answer arrives after it
    saver.loaded({ sleep_start: '23:00', wake_time: '07:00' });
    saver.change({ sleep_start: 'x' });
    await open[4].fail(400, 'sleep_start: no');
    expect(refused.mock.calls.at(-1)[0]).toEqual({ sleep_start: '22:00' });
});

it('something newer was chosen when the refusal came: that one stays', async () => {
    const saver = start();
    const refused = jest.fn();
    saver.onRefused(refused);
    saver.change({ wake_time: 'x' });
    saver.change({ wake_time: '06:00' });
    await open[0].fail(400);
    expect(refused).not.toHaveBeenCalled();
    expect(all.at(-1)).toEqual({ wake_time: '06:00' });
});
