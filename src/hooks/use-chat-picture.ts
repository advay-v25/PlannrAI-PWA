'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';
import { create } from 'zustand';
import { chatThemeKey, chooseChatTheme, currentChatTheme } from '@/hooks/use-chat-theme';
import { deletePicture, loadPicture, PictureError, preparePicture, storePicture } from '@/lib/chat-picture';

interface Picture {
    /** Undefined until this browser has been asked, null when there is none. */
    url?: string | null;
    preparing?: boolean;
    error?: string | null;
}

/** One per user: someone else signing in on this browser must never see the last one's. */
const usePictures = create<Record<string, Picture>>(() => ({}));
const NONE: Picture = {};
const update = (userId: string, changes: Picture) =>
    usePictures.setState(state => ({ [userId]: { ...state[userId], ...changes } }));

/** Counts choices, so that of two pictures chosen quickly the last one wins. */
let latest = 0;

/** Decoded first, so that it appears at once and not after a moment of the gradient. */
async function urlOf(picture: Blob): Promise<string> {
    const image = new Image();
    image.src = URL.createObjectURL(picture);
    await image.decode().catch(() => {});
    return image.src;
}

function show(userId: string, url: string | null) {
    const old = usePictures.getState()[userId]?.url;
    update(userId, { url });
    if (old) URL.revokeObjectURL(old);
}

async function load(userId: string) {
    const turn = latest;
    let url: string | null = null;
    try {
        const picture = await loadPicture(userId);
        url = picture && await urlOf(picture);
    } catch (err) {
        console.error('Failed to read the chat picture', err);
    }
    if (turn === latest && !usePictures.getState()[userId]?.url) show(userId, url);
    else if (url) URL.revokeObjectURL(url);
}

async function choose(userId: string, file: Blob) {
    const turn = ++latest;
    const before = currentChatTheme(userId).background;
    update(userId, { preparing: true, error: null });
    try {
        const picture = await preparePicture(file);
        const url = await urlOf(picture);
        if (turn !== latest) {
            URL.revokeObjectURL(url);
            return;
        }
        show(userId, url);
        const theme = currentChatTheme(userId);
        // Another background picked while waiting is the newer wish
        if (theme.background === before) chooseChatTheme(userId, { ...theme, background: 'picture' });
        await storePicture(userId, picture).catch(err => {
            console.error('Failed to store the chat picture', err);
            if (turn === latest) toast.error("This picture couldn't be saved on this device.");
        });
        // Another one was chosen or it was removed while this was being written
        if (turn !== latest && !usePictures.getState()[userId]?.url) await deletePicture(userId).catch(() => {});
    } catch (err) {
        if (turn !== latest) return;
        update(userId, { error: (err instanceof PictureError ? err : new PictureError('damaged')).message });
        // It may have been chosen before the old one was read
        if (usePictures.getState()[userId]?.url === undefined) void load(userId);
    } finally {
        if (turn === latest) update(userId, { preparing: false });
    }
}

async function remove(userId: string) {
    latest++;
    show(userId, null);
    update(userId, { preparing: false, error: null });
    const theme = currentChatTheme(userId);
    if (theme.background === 'picture') chooseChatTheme(userId, { color: theme.color, background: 'gradient' });
    await deletePicture(userId).catch(err => console.error('Failed to delete the chat picture', err));
}

/** The account is gone, so its look goes from this browser too. */
export async function forgetChatLook(userId: string) {
    localStorage.removeItem(chatThemeKey(userId));
    await deletePicture(userId).catch(err => console.error('Failed to delete the chat picture', err));
}

/** The user's own picture. `wanted` is whether the theme shows it. */
export function useChatPicture(userId: string | null | undefined, wanted: boolean) {
    const picture = usePictures(state => (userId && state[userId]) || NONE);

    // Asked again when the theme starts to want one: another tab may have added it
    useEffect(() => {
        if (userId && !usePictures.getState()[userId]?.url) void load(userId);
    }, [userId, wanted]);

    return {
        ...picture,
        choose: (file: Blob) => { if (userId) void choose(userId, file); },
        remove: () => { if (userId) void remove(userId); },
    };
}

export type ChatPicture = ReturnType<typeof useChatPicture>;
