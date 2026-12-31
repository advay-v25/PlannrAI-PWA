/** The part of push notifications that is on this device. */

/** What was sent to the server last and for whom, so a relaunch doesn't send the same again. */
const NOTE = 'plannrai_push_endpoint';

export const hasNote = (userId: string, endpoint: string) => {
    try { return window.localStorage.getItem(NOTE) === `${userId} ${endpoint}`; } catch { return false; }
};
export const writeNote = (note: { userId: string; endpoint: string } | null) => {
    try {
        if (note) window.localStorage.setItem(NOTE, `${note.userId} ${note.endpoint}`);
        else window.localStorage.removeItem(NOTE);
    } catch { /* private mode: it is sent again next launch, which changes nothing */ }
};

export function isPushSupported(): boolean {
    return (
        typeof window !== 'undefined' && typeof navigator !== 'undefined' &&
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window
    );
}

export const within = <T,>(ms: number, what: Promise<T>): Promise<T | null> => {
    let timer: ReturnType<typeof setTimeout>;
    return Promise.race([what, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), ms); })]).finally(() => clearTimeout(timer));
};

/**
 * `navigator.serviceWorker.ready` never rejects — it simply never settles if the
 * worker fails to activate. Left unbounded that would pin pushStatus on
 * 'checking' forever, which silently disables the in-app fallback scheduler, so
 * we give up after a few seconds and treat the device as push-less.
 */
export const serviceWorkerReady = (timeoutMs = 5000) => within(timeoutMs, navigator.serviceWorker.ready);

export const mayHavePush = () => isPushSupported() && Notification.permission === 'granted';

/** The address is dead after this. The sender removes dead ones, so it also helps without a session or a network. */
export async function unsubscribeHere(): Promise<void> {
    if (!mayHavePush()) return;
    try {
        const registration = await serviceWorkerReady(1000);
        await (await registration?.pushManager.getSubscription())?.unsubscribe();
        writeNote(null);
    } catch (err) {
        console.warn('[Push] unsubscribe failed:', err);
    }
}
