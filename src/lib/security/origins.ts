const OURS = ['https://plannrai.in', 'https://www.plannrai.in', 'https://plannrai.com', 'https://www.plannrai.com'];
const isLocal = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';

/**
 * May a page at `origin` call this app? Our own addresses, the one this request came in on, and
 * those Vercel gives this very deployment. Not "any address that looks like ours": anyone can
 * take the name plannr-ai-something.vercel.app.
 */
export function isAllowedOrigin(origin: string, host: string | null): boolean {
    let from: URL;
    try { from = new URL(origin); } catch { return false; }
    if (host && from.host === host) return true;
    const { NEXT_PUBLIC_APP_URL, VERCEL_URL, VERCEL_BRANCH_URL } = process.env;
    if ([...OURS, NEXT_PUBLIC_APP_URL, VERCEL_URL && `https://${VERCEL_URL}`, VERCEL_BRANCH_URL && `https://${VERCEL_BRANCH_URL}`].includes(origin)) return true;
    // The production build on this computer, asked from another port of it
    return !!host && isLocal(host.replace(/:\d+$/, '')) && isLocal(from.hostname);
}
