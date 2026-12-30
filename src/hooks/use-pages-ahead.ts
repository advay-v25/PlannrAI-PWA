import { useCallback, useEffect, useRef, useState } from 'react';
import type { DailyReviewResponse } from '@/app/api/daily-review/route';
import type { PastChat } from '@/components/coach/ChatList';
import { calendarAhead } from '@/hooks/use-calendar';
import { useCoach } from '@/hooks/use-coach';
import { useCoachName } from '@/hooks/use-coach-name';
import type { GoalCapacity } from '@/hooks/use-goals-manager';
import { useCalendarTheme } from '@/hooks/use-calendar-theme';
import { idle, today } from '@/hooks/use-page-copies';
import type { TodoItem } from '@/hooks/use-todos';
import { asking, changedAt, changedElsewhere, isFresh, isOutdated, keepAhead, lastAhead, STALE_MS, type Ahead, type AheadKey } from '@/lib/ahead';
import { apiClient } from '@/lib/api-client';
import { weekOf } from '@/lib/calendar/days';
import { useJourney } from '@/lib/logo-journey';
import { ALWAYS_DRAWN, copyOf, isLoading, keepCopy, type PageCopy } from '@/lib/page-copies';
import type { ProfilePreferences } from '@/lib/types/settings';
import type { Goal } from '@/types/database';

/** What each page shows, in the order in which they are fetched. `also` is asked for with it, but it can be drawn without. */
const PAGES: [href: string, needs: AheadKey[], also?: AheadKey[]][] = [
    // The time of waking up, for the shade of the night
    ['/app/calendar', ['calendar'], ['settings']],
    ['/app/tasks', ['notes']],
    ['/app/goals', ['goals']],
    ['/app/daily-review', ['review']],
    ['/app/coach', ['chat', 'chats']],
    ['/app/settings', ['settings', 'calendar']],
];

/** Every one of these only reads. Undefined: not now. */
const FETCH: { [K in AheadKey]: () => Promise<Ahead[K] | undefined> } = {
    calendar: async () => {
        const { start, end } = weekOf(new Date());
        return calendarAhead(start, await apiClient.schedule.summary(start, end));
    },
    notes: async () => {
        const notes = await apiClient.get<TodoItem[]>('/api/todos');
        return Array.isArray(notes) ? notes : undefined;
    },
    goals: async () => {
        const answer = await apiClient.get<{ goals: Goal[]; capacity: GoalCapacity }>('/api/goals');
        return answer?.goals && { goals: answer.goals, capacity: answer.capacity ?? null };
    },
    review: () => apiClient.get<DailyReviewResponse>('/api/daily-review'),
    chat: async () => {
        // Someone may be reading an old chat, or be waiting for an answer: that stays as it is
        const { isPast, isLoading: isAnswering, openToday } = useCoach.getState();
        if (isPast || isAnswering || !await openToday()) return undefined;
        const { conversationId, messages } = useCoach.getState();
        return JSON.stringify([conversationId, messages.map(m => [m.id, m.content, m.selected_option_id, m.undoToken, m.choice])]);
    },
    chats: async () => (await apiClient.get<{ conversations: PastChat[] }>('/api/coach/conversations'))?.conversations,
    settings: async () => {
        const answer = await apiClient.get<{ profile: any; preferences: ProfilePreferences }>('/api/profile/me?peek=1');
        return answer?.preferences && { profile: answer.profile, preferences: answer.preferences };
    },
};

/** The page itself comes first. How often it is looked at, and for how long at most. */
const LOOK_MS = 250, WAIT_MS = 15_000;
/** After it is there: whatever moves on it is done, and the first click has been made. */
const REST_MS = 600;
/** More changes may follow the first one. */
const CHANGE_MS = 4000;
const AGAIN_MS = 30_000;
/** A drawing that does not work out is tried again this often. */
const MOST_MISSES = 3;

const pause = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

/** Failed ones are asked for once more, later. After that not before they would be too old anyway. */
const failed = new Map<AheadKey, { times: number; at: number }>();
const mayAsk = (key: AheadKey) => {
    const f = failed.get(key);
    if (!f) return true;
    const since = performance.now() - f.at;
    return since > (f.times > 1 ? STALE_MS : AGAIN_MS - 1000);
};

async function get<K extends AheadKey>(key: K) {
    const asked = asking(key);
    try {
        const value = await FETCH[key]();
        failed.delete(key);
        if (value !== undefined) keepAhead(key, value, asked);
        return true;
    } catch {
        // Nobody asked for this, so nobody hears of it: the preview stays an outline
        failed.set(key, { times: (failed.get(key)?.times ?? 0) + 1, at: performance.now() });
        return false;
    }
}

/** When the coach was given another name, which two of the pages say. */
let named = { name: '', at: 0 };
const NAMED = ['/app/daily-review', '/app/coach'];
/** When the calendar was given another look. No answer says that. */
let dressed = { theme: '', at: 0 };

/** Is there something newer to show of this page than the last look of it? */
function isDrawingDue(href: string, needs: AheadKey[], look: string, also: AheadKey[] = []) {
    if (needs.some(key => lastAhead(key) === undefined)) return false;
    const copy = copyOf(href, today(), look), page = document.querySelector('.page-scroll');
    if (!copy || !page) return !!page;
    // Drawn with a line for now, which goes on
    if (href === ALWAYS_DRAWN && Math.max(performance.now() - STALE_MS, dressed.at) > copy.at) return true;
    // One page can have a scroll bar where another has none
    if (Math.abs(copy.width - page.clientWidth) > 20 || copy.height !== page.clientHeight) return true;
    return Math.max(...[...needs, ...also].map(changedAt), NAMED.includes(href) ? named.at : 0) > copy.at;
}

/**
 * Fetches what the other pages show and has them drawn, one after the other, once the page that is open is there and
 * the browser has nothing else to do. `first` is for the word the mouse is on, `refresh` for when it comes into the menu.
 */
export function usePagesAhead(look: string, pathname: string | null, onCopy: (href: string, copy: PageCopy) => void) {
    const [drawing, setDrawing] = useState<string | null>(null);
    const drawn = useRef<((copy: PageCopy | null) => void) | null>(null);
    const wanted = useRef<string | null>(null);
    /** Also what is only getting old. */
    const isRefreshing = useRef(false);
    const work = useRef<{ start: () => void } | null>(null);
    const news = useRef(onCopy);
    useEffect(() => { news.current = onCopy; }, [onCopy]);

    const name = useCoachName();
    useEffect(() => {
        if (named.name && named.name !== name) named = { name, at: performance.now() };
        else named.name = name;
        work.current?.start();
    }, [name]);

    const { theme, ready } = useCalendarTheme();
    const dress = ready ? JSON.stringify(theme) : '';
    useEffect(() => {
        if (!dress) return;
        if (dressed.theme && dressed.theme !== dress) dressed = { theme: dress, at: performance.now() };
        else dressed.theme = dress;
        work.current?.start();
    }, [dress]);

    useEffect(() => {
        if (!look) return;
        let isGone = false, isBusy = false, isThere = false, again = false;
        const timers = new Set<ReturnType<typeof setTimeout>>();
        const later = (ms: number) => {
            const timer = setTimeout(() => { timers.delete(timer); start(); }, ms);
            timers.add(timer);
        };

        const pageIsThere = async () => {
            const since = performance.now();
            while (!isGone && !isAwaited() && performance.now() - since < WAIT_MS) {
                const page = document.querySelector('.page-scroll');
                if (useJourney.getState().phase === 'idle' && document.readyState === 'complete' && page && !isLoading(page)) break;
                await pause(LOOK_MS);
            }
            for (let waited = 0; waited < REST_MS && !isAwaited(); waited += 100) await pause(100);
            // Someone waits for a picture. The rest of them still wait for the page
            isThere = !isAwaited();
        };

        const isNeeded = (key: AheadKey) => (isRefreshing.current ? !isFresh(key) : lastAhead(key) === undefined || isOutdated(key)) && mayAsk(key);
        const tried = new Set<string>();
        const misses = new Map<string, number>();
        /** The next page something can be done for. The open one looks after itself. */
        const next = () => {
            const due = PAGES.filter(([href, needs, also]) => {
                const canDraw = isDrawingDue(href, needs, look, also) && !tried.has(`drawing ${href}`);
                // It leaves no copy of itself, so that there is one for whoever leaves it, it is drawn once while it is open
                if (href === location.pathname) return href === ALWAYS_DRAWN && canDraw && !copyOf(href, today(), look);
                return canDraw || (needs.some(isNeeded) && !tried.has(href));
            });
            return due.find(([href]) => href === wanted.current) ?? due[0];
        };

        /** The mouse is on a word whose picture is not there yet. */
        const isAwaited = () => wanted.current !== null && next()?.[0] === wanted.current;

        const run = async () => {
            for (;;) {
                if (!isThere && !isAwaited()) await pageIsThere();
                if (wanted.current === null) await idle();
                if (isGone || document.visibilityState === 'hidden') return;
                const page = next();
                if (!page) return;
                const [href, needs, also = []] = page;
                if (href !== location.pathname && needs.some(isNeeded) && !tried.has(href)) {
                    tried.add(href);
                    const more = Promise.all(also.filter(isNeeded).map(get));
                    for (const key of needs) if (!isGone && isNeeded(key) && !await get(key) && failed.get(key)?.times === 1) later(AGAIN_MS);
                    await more;
                    continue;
                }
                tried.add(`drawing ${href}`);
                const copy = await new Promise<PageCopy | null>(resolve => {
                    drawn.current = resolve;
                    setDrawing(href);
                });
                drawn.current = null;
                setDrawing(null);
                if (isGone) return;
                if (copy) {
                    keepCopy(href, copy);
                    news.current(href, copy);
                    misses.delete(href);
                } else {
                    // It changed all the time, or could not be drawn
                    misses.set(href, (misses.get(href) ?? 0) + 1);
                    if (misses.get(href)! <= MOST_MISSES) later(CHANGE_MS);
                }
            }
        };
        const start = () => {
            if (isGone) return;
            if (isBusy) { again = true; return; }
            isBusy = true;
            tried.clear();
            void run().finally(() => {
                isBusy = false;
                isRefreshing.current = false;
                if (again) { again = false; start(); }
            });
        };
        work.current = { start };
        start();

        // After a change, wherever it was made
        let changing: ReturnType<typeof setTimeout> | undefined;
        const soon = () => {
            clearTimeout(changing);
            changing = setTimeout(start, CHANGE_MS);
        };
        const heard = () => {
            changedElsewhere();
            soon();
        };
        const EVENTS = ['calendar-refresh', 'goals-refresh', 'coach-refresh'];
        EVENTS.forEach(event => window.addEventListener(event, heard));
        window.addEventListener('plannrai-changed', soon);
        document.addEventListener('visibilitychange', start);
        return () => {
            isGone = true;
            work.current = null;
            drawn.current?.(null);
            timers.forEach(clearTimeout);
            clearTimeout(changing);
            EVENTS.forEach(event => window.removeEventListener(event, heard));
            window.removeEventListener('plannrai-changed', soon);
            document.removeEventListener('visibilitychange', start);
            setDrawing(null);
        };
    }, [look, pathname]);

    const first = useCallback((href: string | null) => {
        wanted.current = href;
        if (href) work.current?.start();
    }, []);
    const refresh = useCallback(() => {
        isRefreshing.current = true;
        work.current?.start();
    }, []);
    const onDrawn = useCallback((copy: PageCopy | null) => drawn.current?.(copy), []);
    return { drawing, onDrawn, first, refresh };
}
