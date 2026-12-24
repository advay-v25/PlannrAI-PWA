'use client';

import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { toast } from 'sonner';
import { apiClient } from '@/lib/api-client';
import { cleanChatTheme, DEFAULT_CHAT_THEME, getChatTheme, type ChatTheme } from '@/lib/chat-themes';
import { createClient } from '@/lib/supabase/client';
import { useUserStore } from '@/stores';
import type { Json } from '@/types/database';

/** The copy in this browser. A null theme means the default. */
interface Copy {
    theme: ChatTheme | null;
    /** Chosen here and not on the server yet, so it wins over the profile. */
    unsaved: boolean;
    /** What the server had when it was chosen. If that has changed, another device chose later. */
    base?: ChatTheme | null;
}

const SAVE_AFTER = 500;
export const chatThemeKey = (userId: string) => `plannrai-chat-theme:${userId}`;

function readCopy(userId: string): Copy | null {
    try {
        const saved = JSON.parse(localStorage.getItem(chatThemeKey(userId)) || 'null');
        return saved && { theme: cleanChatTheme(saved.theme), unsaved: saved.unsaved === true, base: cleanChatTheme(saved.base) };
    } catch {
        return null;
    }
}

/** One per user: someone else signing in on this browser must not see the last one's. */
const useCopies = create<Record<string, Copy | null>>(() => ({}));

function setCopy(userId: string, copy: Copy) {
    useCopies.setState({ [userId]: copy });
    try {
        localStorage.setItem(chatThemeKey(userId), JSON.stringify(copy));
    } catch {
        // Only costs the head start on the next visit
    }
}

function loadCopy(userId: string): Copy | null {
    const known = useCopies.getState();
    if (!(userId in known)) useCopies.setState({ [userId]: readCopy(userId) });
    return useCopies.getState()[userId];
}

const themeOf = (copy: Copy | null, profile: Parameters<typeof getChatTheme>[0]): ChatTheme =>
    (profile && !copy?.unsaved ? getChatTheme(profile) : copy?.theme ?? DEFAULT_CHAT_THEME);

const savedTheme = (profile: { bio_data?: unknown } | null) =>
    cleanChatTheme((profile?.bio_data as { chat_theme?: unknown } | null | undefined)?.chat_theme);
const same = (a: ChatTheme | null | undefined, b: ChatTheme | null | undefined) =>
    a?.color === b?.color && a?.background === b?.background && a?.dim === b?.dim;

function setOnProfile(userId: string, theme: ChatTheme | null) {
    const { profile, updateProfile } = useUserStore.getState();
    if (profile?.id !== userId) return;
    const bioData = { ...(profile.bio_data as Record<string, Json> | null | undefined), chat_theme: theme && { ...theme } };
    updateProfile({ bio_data: bioData });
}

/**
 * Another tab may have signed in as someone else since. Requests go out as whoever is
 * signed in now, so this one's changes would end up on that account.
 */
export async function isSignedIn(userId: string): Promise<boolean> {
    const { data } = await createClient().auth.getSession();
    return data.session?.user?.id === userId;
}

let timer: ReturnType<typeof setTimeout> | undefined;
let saving = false;
let toldAboutFailure = false;

async function save(userId: string) {
    const copy = useCopies.getState()[userId];
    if (saving || !copy?.unsaved || useUserStore.getState().profile?.id !== userId) return;
    saving = true;
    let saved = false;
    try {
        if (!await isSignedIn(userId)) return;
        await apiClient.post('/api/settings/update', { chat_theme: copy.theme });
        saved = true;
        toldAboutFailure = false;
    } catch (err) {
        console.error('Failed to save the chat theme', err);
        if (!toldAboutFailure) toast.error("Couldn't save your chat theme. For now it's only kept on this device.");
        toldAboutFailure = true;
    } finally {
        saving = false;
    }
    const now = useCopies.getState()[userId];
    if (now !== copy) {
        // Changed again in the meantime
        if (now?.unsaved && saved) setCopy(userId, { ...now, base: copy.theme });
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
export function currentChatTheme(userId: string): ChatTheme {
    const { profile } = useUserStore.getState();
    return themeOf(loadCopy(userId), profile?.id === userId ? profile : null);
}

/** Null goes back to the default. */
export function chooseChatTheme(userId: string, theme: ChatTheme | null) {
    const { profile } = useUserStore.getState();
    const copy = loadCopy(userId);
    const base = copy?.unsaved ? copy.base : profile?.id === userId ? savedTheme(profile) : copy?.theme;
    setCopy(userId, { theme, unsaved: true, base });
    saveSoon(userId);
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

/** The look of the coach chat. `ready` is false until it is known whose chat this is. */
export function useChatTheme() {
    const userId = useUserId();
    const profile = useUserStore(state => state.profile);
    const held = useCopies(state => (userId ? state[userId] : null));
    const copy = held === undefined && userId ? readCopy(userId) : held;
    const theme = themeOf(copy, profile);

    // One that never reached the server gets another try, unless another device has chosen since
    const hasProfile = !!profile;
    useEffect(() => {
        if (!userId || !hasProfile) return;
        const fromLastVisit = !(userId in useCopies.getState());
        const waiting = loadCopy(userId);
        if (!waiting?.unsaved) return;
        const onServer = savedTheme(useUserStore.getState().profile);
        if (fromLastVisit && !same(waiting.base, onServer)) setCopy(userId, { theme: onServer, unsaved: false });
        else saveSoon(userId);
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
            if (e.key !== chatThemeKey(userId)) return;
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
        choose: (next: ChatTheme | null) => { if (userId) chooseChatTheme(userId, next); },
    };
}
