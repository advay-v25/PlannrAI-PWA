/**
 * The security log: signing in and failing to, what was refused, export and deletion. Nothing for
 * ordinary requests. The table refuses everyone but the service role, so this writes with that key
 * and only runs on the server. A failure never stops the request.
 *
 * Signing in with a password happens between the browser and Supabase, so it is in Supabase's own
 * log and not here. This one sees Google and the links in emails.
 */
import { createClient } from '@supabase/supabase-js';
import { getClientIP } from '@/lib/security/rate-limiter';

export type AuditAction = 'login_success' | 'login_failed' | 'rate_limited' | 'suspicious_activity' | 'data_export' | 'account_deleted';

interface AuditEntry {
    action: AuditAction;
    userId?: string;
    /** Only for what was refused: then the address says where it came from. */
    refused?: Request;
    metadata?: Record<string, unknown>;
}

const WAIT_MS = 1500;

export async function logAuditEvent({ action, userId, refused, metadata }: AuditEntry): Promise<void> {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (process.env.AUDIT_LOG_ENABLED !== 'true' || !url || !key) return;
    try {
        const { error } = await createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
            .from('security_audit_log')
            .insert({
                user_id: userId || null,
                action,
                ip_address: refused ? getClientIP(refused) : null,
                user_agent: refused?.headers.get('user-agent')?.slice(0, 300) ?? null,
                metadata: { ...metadata, success: !refused },
            })
            .abortSignal(AbortSignal.timeout(WAIT_MS));
        if (error) console.error(`[Audit] not saved: ${action}`);
    } catch {
        console.error(`[Audit] not saved: ${action}`);
    }
}

export const logAuthEvent = (action: 'login_success' | 'login_failed', userId: string | undefined, request: Request, metadata?: Record<string, unknown>) =>
    logAuditEvent({ action, userId, metadata, refused: action === 'login_failed' ? request : undefined });

export const logRateLimited = (userId: string | undefined, endpoint: string, request: Request) =>
    logAuditEvent({ action: 'rate_limited', userId, refused: request, metadata: { endpoint } });

/** A refused origin, a failed CSRF check. */
export function logSuspiciousActivity(userId: string | undefined, reason: string, request: Request, metadata?: Record<string, unknown>) {
    console.warn(`[SECURITY] ${reason}`);
    return logAuditEvent({ action: 'suspicious_activity', userId, refused: request, metadata: { reason, ...metadata } });
}
