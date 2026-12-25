'use client';

import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { toast } from 'sonner';
import { apiClient } from '@/lib/api-client';
import { createClient } from '@/lib/supabase/client';
import { useUserStore } from '@/stores';
import type { Json } from '@/types/database';

/** What every theme has. */
interface Look {
    color: string;
    background: string;
    dim?: number;
}

/** The copy in this browser. A null theme means the default. */
interface Copy<T> {
    theme: T | null;
    /** Chosen here and not on the server yet, so it wins over the profile. */
    unsaved: boolean;
    /** What the server had when it was chosen. If that has changed, another device chose later. */
    base?: T | null;
    /** What was on its way to the server when it was chosen, so finding that there is not a later choice. */
    sent?: T | null;
}

interface Options<T> {
    /** Where it is kept: in `profiles.bio_data` and in what /api/settings/update takes. */
    field: string;
    /** In this browser, followed by the user's id. */
    storageKey: string;
    /** In messages. */
    name: string;
    /** The theme, or null if it is not one. */
    clean: (input: unknown) => T | null;
}

const SAVE_AFTER = 500;

/**
 * Another tab may have signed in as someone else since. Requests go out as whoever is
 * signed in now, so this one's changes would end up on that account.
 */
export async function isSignedIn(userId: string): Promise<boolean> {
    const { data } = await createClient().auth.getSession();
    return data.session?.user?.id === userId;
}

/** Who is signed in. The browser knows before the profile has arrived. Undefined until then. */
function useUserId(): string | null | undefined {
    const profileId = useUserStore(state => state.profile?.id);
    const [sessionId, setSessionId] = useState<string | null>();
    useEffect(() => {
        if (profileId) return;
        let gone = false;
        // Offline, renewing an old session can take a while. The chat should not wait for its look.
        const timer = setTimeout(() => setSessionId(id => id ?? null), 1500);
        createClient().auth.getSession()
            .then(({ data }) => { if (!gone) setSessionId(data.session?.user?.id ?? null); })
            .catch(() => { if (!gone) setSessionId(null); });
        return () => {
            gone = true;
            clearTimeout(timer);
        };
    }, [profileId]);
    return profileId ?? sessionId;
}

/**
 * One kind of theme: chosen at once, kept in this browser per user and saved to the profile.
 * Each kind is saved by itself, so that changing one never holds up or undoes another.
 */
export function createSavedTheme<T extends Look>({ field, storageKey, name, clean }: Options<T>) {
    const keyOf = (userId: string) => `${storageKey}:${userId}`;

    function readCopy(userId: string): Copy<T> | null {
        try {
            const saved = JSON.parse(localStorage.getItem(keyOf(userId)) || 'null');
            return saved && { theme: clean(saved.theme), unsaved: saved.unsaved === true, base: clean(saved.base), ...('sent' in saved && { sent: clean(saved.sent) }) };
        } catch {
            return null;
        }
    }

    /** One per user: someone else signing in on this browser must not see the last one's. */
    const useCopies = create<Record<string, Copy<T> | null>>(() => ({}));

    function setCopy(userId: string, copy: Copy<T>) {
        useCopies.setState({ [userId]: copy });
        try {
            localStorage.setItem(keyOf(userId), JSON.stringify(copy));
        } catch {
            // Only costs the head start on the next visit
        }
    }

    function loadCopy(userId: string): Copy<T> | null {
        const known = useCopies.getState();
        if (!(userId in known)) useCopies.setState({ [userId]: readCopy(userId) });
        return useCopies.getState()[userId];
    }

    const savedTheme = (profile: { bio_data?: unknown } | null) =>
        clean((profile?.bio_data as Record<string, unknown> | null | undefined)?.[field]);
    const themeOf = (copy: Copy<T> | null, profile: { bio_data?: unknown } | null): T | null =>
        (profile && !copy?.unsaved ? savedTheme(profile) : copy?.theme ?? null);
    const same = (a: T | null | undefined, b: T | null | undefined) =>
        a?.color === b?.color && a?.background === b?.background && a?.dim === b?.dim;

    function setOnProfile(userId: string, theme: T | null) {
        const { profile, updateProfile } = useUserStore.getState();
        if (profile?.id !== userId) return;
        const bioData: Record<string, unknown> = { ...(profile.bio_data as object | null), [field]: theme && { ...theme } };
        updateProfile({ bio_data: bioData as Json });
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    let saving = false;
    let sending: { userId: string; theme: T | null } | null = null;
    let toldAboutFailure = false;

    async function save(userId: string) {
        const copy = useCopies.getState()[userId];
        if (saving || !copy?.unsaved || useUserStore.getState().profile?.id !== userId) return;
        saving = true;
        let saved = false;
        try {
            if (!await isSignedIn(userId)) return;
            sending = { userId, theme: copy.theme };
            await apiClient.post('/api/settings/update', { [field]: copy.theme });
            saved = true;
            toldAboutFailure = false;
        } catch (err) {
            console.error(`Failed to save the ${name}`, err);
            if (!toldAboutFailure) toast.error(`Couldn't save your ${name}. For now it's only kept on this device.`);
            toldAboutFailure = true;
        } finally {
            saving = false;
            sending = null;
        }
        const now = useCopies.getState()[userId];
        if (now !== copy) {
            // Changed again in the meantime
            if (now?.unsaved && saved) setCopy(userId, { theme: now.theme, unsaved: true, base: copy.theme });
            saveSoon(userId);
        } else if (saved) {
            setOnProfile(userId, copy.theme);
            setCopy(userId, { theme: copy.theme, unsaved: false });
        }
    }

    function saveSoon(userId: string) {
        clearTimeout(timer);
        timer = setTimeout(() => void save(userId), SAVE_AFTER);
    }

    /** As it is now, for something that took a while. */
    function current(userId: string): T | null {
        const { profile } = useUserStore.getState();
        return themeOf(loadCopy(userId), profile?.id === userId ? profile : null);
    }

    /** Null goes back to the default. */
    function choose(userId: string, theme: T | null) {
        const { profile } = useUserStore.getState();
        const copy = loadCopy(userId);
        const base = copy?.unsaved ? copy.base : profile?.id === userId ? savedTheme(profile) : copy?.theme;
        // An answer that never came does not mean that it did not arrive
        const sent = sending?.userId === userId ? sending.theme : copy?.unsaved ? copy.sent : undefined;
        setCopy(userId, { theme, unsaved: true, base, ...(sent !== undefined && { sent }) });
        saveSoon(userId);
    }

    /** One that never reached the server gets another try, unless another device has chosen since. */
    function resume(userId: string) {
        const fromLastVisit = !(userId in useCopies.getState());
        const waiting = loadCopy(userId);
        if (!waiting?.unsaved) return;
        const onServer = savedTheme(useUserStore.getState().profile);
        const isOurs = same(waiting.base, onServer) || (waiting.sent !== undefined && same(waiting.sent, onServer));
        if (fromLastVisit && !isOurs) setCopy(userId, { theme: onServer, unsaved: false });
        else saveSoon(userId);
    }

    /** `ready` is false until it is known whose theme this is. Null is the default. */
    function useSaved() {
        const userId = useUserId();
        const profile = useUserStore(state => state.profile);
        const held = useCopies(state => (userId ? state[userId] : null));
        const copy = held === undefined && userId ? readCopy(userId) : held;
        const theme = themeOf(copy, profile);

        // On every visit, and when the connection is back
        const hasProfile = !!profile;
        useEffect(() => {
            if (!userId || !hasProfile) return;
            const again = () => resume(userId);
            again();
            window.addEventListener('online', again);
            return () => window.removeEventListener('online', again);
        }, [userId, hasProfile]);

        // Keep the copy up to date for the next visit
        useEffect(() => {
            if (!userId || !profile) return;
            const now = loadCopy(userId);
            const saved = savedTheme(profile);
            if (!now || (!now.unsaved && !same(now.theme, saved))) setCopy(userId, { theme: saved, unsaved: false });
        }, [userId, profile]);

        // Changed in another tab, which does the saving
        useEffect(() => {
            if (!userId) return;
            const onStorage = (e: StorageEvent) => {
                if (e.key !== keyOf(userId)) return;
                const theirs = readCopy(userId);
                if (theirs && !theirs.unsaved) setOnProfile(userId, theirs.theme);
                useCopies.setState({ [userId]: theirs });
            };
            window.addEventListener('storage', onStorage);
            return () => window.removeEventListener('storage', onStorage);
        }, [userId]);

        return {
            userId,
            theme,
            ready: userId !== undefined,
            choose: (next: T | null) => { if (userId) choose(userId, next); },
        };
    }

    return { keyOf, current, choose, resume, useSaved };
}
