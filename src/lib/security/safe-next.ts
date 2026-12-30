/**
 * Where to go after signing in, when that comes from the address bar.
 * Anyone can make a link, so only a page of our own site is accepted.
 */
export function safeNext(next: string | null | undefined, origin: string, fallback: string): string {
    if (!next || !next.startsWith('/')) return fallback;
    // "//x", "/\x" and their escaped forms can mean another site; browsers drop tabs and newlines
    if (/\/\/|\\|^\/%(2f|5c)|[\u0000-\u001f\u007f]/i.test(next)) return fallback;
    try {
        return new URL(next, origin).origin === new URL(origin).origin ? next : fallback;
    } catch {
        return fallback;
    }
}
