/**
 * "Not now" holds until the app is opened again, for one person and one day. It is kept
 * for the tab, so a page inside the app that loads in full does not ask again.
 */
const KEY = 'plannr:daily-review:not-now';

/** Coming back after this long in the background counts as opening the app. */
export const AWAY_MS = 30 * 60_000;

export interface PutOff { user: string; date: string }
const valueOf = ({ user, date }: PutOff) => `${user} ${date}`;

export function putOff(review: PutOff) {
    try { sessionStorage.setItem(KEY, valueOf(review)); } catch { /* storage is blocked: the page itself remembers it */ }
}

export function isPutOff(review: PutOff): boolean {
    try { return sessionStorage.getItem(KEY) === valueOf(review); } catch { return false; }
}

export function forgetPutOff() {
    try { sessionStorage.removeItem(KEY); } catch { /* nothing was kept */ }
}

/** Did this page load come from a link inside the app? A reload, a new tab or signing in did not. */
export function cameFromInside(navigationType: string | undefined, referrer: string, origin: string): boolean {
    if (navigationType !== 'navigate' || !referrer) return false;
    const from = new URL(referrer);
    return from.origin === origin && /^\/app(\/|$)/.test(from.pathname);
}
