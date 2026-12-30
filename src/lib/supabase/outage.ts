import { isAuthRetryableFetchError } from '@supabase/supabase-js';

/** "Who is this?" could not be asked: no connection, or Supabase itself is in trouble. That is not "signed out". */
export function couldNotAsk(error: unknown): boolean {
    if (!error) return false;
    if (isAuthRetryableFetchError(error)) return true;
    const status = (error as { status?: number }).status;
    return typeof status === 'number' && (status === 0 || status === 429 || status >= 500);
}

/** Someone was signed in on this device: sb-<project>-auth-token, cut in pieces when it is long. */
export const hasSession = (cookies: Array<{ name: string; value: string }>) =>
    cookies.some(c => /^sb-.+-auth-token(?:\.\d+)?$/.test(c.name) && !!c.value);
