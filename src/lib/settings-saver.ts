import { apiClient } from '@/lib/api-client';
import { cleanCoachName } from '@/lib/coach/coach-name';
import { dispatchAppEvent } from '@/lib/events';
import type { ProfilePreferences } from '@/lib/types/settings';
import { useUserStore } from '@/stores';

export type Changes = Partial<ProfilePreferences>;
export type SaveState = 'idle' | 'saved' | 'failed';

/** These change nothing on the calendar. */
const NOT_THE_PLAN = ['coach_name', 'proactive_level', 'diet_type'];
export const SAVED_FOR = 2000;
/** The calendar hears of it this long after the last change, and not after each one. */
export const CALM_AFTER = 1500;

const isEmpty = (changes: Changes) => Object.keys(changes).length === 0;
const own = (changes: object, key: string) => Object.prototype.hasOwnProperty.call(changes, key);

/**
 * Saves each setting as it is changed: one request after the other, with only what changed.
 * What comes while one is on its way goes together in the next. It outlives the page, so
 * leaving Settings loses nothing, and what could not be saved is still there on the way back.
 */
export function createSettingsSaver() {
    /** Chosen, and not sent yet or not arrived. */
    let waiting: Changes = {};
    /** True for one that was sent as the page was closing: that one has left for certain. */
    const onTheirWay = new Map<Changes, boolean>();
    let isHandingOver = false;
    /** The last choice for each setting. */
    let latest: Changes = {};
    /** What the server has. */
    let good: Changes = {};
    /** Saved since the page opened. An answer that was asked for before may not have it. */
    let savedHere: Changes = {};
    let isOpen = false;
    let state: SaveState = 'idle';
    let touchedPlan = false;
    let fade: ReturnType<typeof setTimeout> | undefined;
    let calm: ReturnType<typeof setTimeout> | undefined;
    const listeners = new Set<() => void>();
    const refusals = new Set<(back: Changes, reason: string) => void>();
    /** Fields somebody is typing in: they hand over what they have when the page goes. */
    const fields = new Set<() => void>();

    const show = (next: SaveState) => {
        clearTimeout(fade);
        if (next === 'saved') fade = setTimeout(() => show('idle'), SAVED_FOR);
        if (next === state) return;
        state = next;
        listeners.forEach(tell => tell());
    };

    const tellCalendar = () => {
        clearTimeout(calm);
        if (!touchedPlan) return;
        touchedPlan = false;
        dispatchAppEvent({ type: 'calendar-refresh' });
    };

    const arrived = (sent: Changes) => {
        good = { ...good, ...sent };
        savedHere = { ...savedHere, ...sent };
        if (own(sent, 'coach_name')) {
            // Everything showing the name reads this profile, so it changes without a reload
            const { profile, updateProfile } = useUserStore.getState();
            const bioData = { ...((profile?.bio_data as Record<string, any> | null) || {}) };
            const name = cleanCoachName(sent.coach_name);
            if (name) bioData.coach_name = name;
            else delete bioData.coach_name;
            updateProfile({ bio_data: bioData });
        }
        if (Object.keys(sent).some(key => !NOT_THE_PLAN.includes(key))) {
            touchedPlan = true;
            clearTimeout(calm);
            if (isOpen) calm = setTimeout(tellCalendar, CALM_AFTER);
            else tellCalendar();
        }
    };

    /** Only what is still the last choice: something newer is in a request of its own. */
    const stillWanted = (sent: Changes): Changes => Object.fromEntries(Object.entries(sent)
        .filter(([key, value]) => latest[key as keyof Changes] === value && !own(waiting, key)));

    /** 'refused': sending it again will not help. */
    async function send(changes: Changes, isLeaving: boolean): Promise<'saved' | 'failed' | 'refused'> {
        onTheirWay.set(changes, isLeaving);
        try {
            // `keepalive`: closing the page does not stop it. When it is closing there is no time to wait
            // for the one before it, or to ask who is signed in: the cookie says that too.
            await apiClient.post('/api/settings/update', changes, { keepalive: true, hurry: isLeaving, skipAuth: isLeaving, timeout: 20_000 });
            arrived(changes);
            return 'saved';
        } catch (error: any) {
            if (error?.status !== 400 && error?.status !== 422) {
                waiting = { ...stillWanted(changes), ...waiting };
                return 'failed';
            }
            const entries = Object.entries(changes);
            if (entries.length > 1) {
                // One of them is wrong. The others are not to blame for it
                let worst: 'saved' | 'failed' | 'refused' = 'saved';
                for (const [key, value] of entries) {
                    const result = await send({ [key]: value }, isLeaving);
                    if (result !== 'saved' && worst !== 'failed') worst = result;
                }
                return worst;
            }
            const undone = stillWanted(changes);
            const back = Object.fromEntries(Object.keys(undone).map(key => [key, good[key as keyof Changes]])) as Changes;
            if (!isEmpty(back)) {
                latest = { ...latest, ...back };
                const [key] = entries[0];
                const words = String(error.message || '').replace(new RegExp(`^${key}[\\w.]*: `), '');
                refusals.forEach(tell => tell(back, words));
            }
            return 'refused';
        } finally {
            onTheirWay.delete(changes);
        }
    }

    /** What is in the fields somebody is still typing in. It waits, and is not sent by itself. */
    const handOver = () => {
        isHandingOver = true;
        fields.forEach(field => field());
        isHandingOver = false;
    };

    async function go(isLeaving = false): Promise<void> {
        if (isEmpty(waiting) || (onTheirWay.size > 0 && !isLeaving)) return;
        const changes = waiting;
        waiting = {};
        const result = await send(changes, isLeaving);
        if (result === 'failed') return show('failed');
        if (!isEmpty(waiting)) return go();
        if (onTheirWay.size === 0) show(result === 'saved' ? 'saved' : 'idle');
    }

    return {
        change(patch: Changes) {
            latest = { ...latest, ...patch };
            waiting = { ...waiting, ...patch };
            if (!isHandingOver) void go();
        },
        retry: () => void go(),
        /** The page is closing, or hidden, and may never come back. */
        leave() {
            handOver();
            // One that has only just begun may still be asking who is signed in, and would never leave: once more, to be sure
            for (const [sent, hasLeft] of onTheirWay) {
                if (hasLeft) continue;
                waiting = { ...stillWanted(sent), ...waiting };
                onTheirWay.set(sent, true);
            }
            void go(true);
        },
        /** The page is left for another one of the app: that one should show what was changed. */
        left() {
            handOver();
            void go();
            isOpen = false;
            tellCalendar();
        },
        /** The page is there. `preferences` is what it starts with, if it has them already. */
        opened(preferences?: Changes) {
            isOpen = true;
            savedHere = {};
            good = { ...good, ...preferences };
        },
        /** What the server says now. */
        loaded(preferences: Changes) { good = { ...preferences, ...savedHere }; },
        /** What was chosen here and is not on the server, as far as is known. */
        unsaved: (): Changes => Object.assign({}, ...onTheirWay.keys(), waiting),
        /** When nothing is on its way any more. */
        async settled() {
            handOver();
            void go();
            for (let i = 0; i < 40 && onTheirWay.size > 0; i++) await new Promise(done => setTimeout(done, 50));
        },
        field(give: () => void) { fields.add(give); return () => { fields.delete(give); }; },
        onRefused(tell: (back: Changes, reason: string) => void) { refusals.add(tell); return () => { refusals.delete(tell); }; },
        subscribe(tell: () => void) { listeners.add(tell); return () => { listeners.delete(tell); }; },
        state: () => state,
    };
}

export const settingsSaver = createSettingsSaver();
