// The same file is in supabase/functions/send-notifications, which cannot import from src.
// A test compares them.

/** The push services of the browsers. Anything else is an address somebody made up. */
const HOSTS = /^(?:fcm\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;

export function isPushService(address: string): boolean {
    try {
        const { protocol, hostname, port, username } = new URL(address);
        return protocol === 'https:' && port === '' && username === '' && HOSTS.test(hostname);
    } catch {
        return false;
    }
}
