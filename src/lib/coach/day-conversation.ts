import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_TIMEZONE, nowInTimezone } from '@/lib/timezone';
import { orLog } from '@/lib/or-log';
import { getCoachName } from './coach-name';

export interface CoachDay {
    /** The day this chat belongs to. Until 06:00 it is still yesterday, unless the user has ended it. */
    day: string;
    timezone: string;
    /** Wall-clock HH:MM */
    time: string;
    inActiveWakeCycle: boolean;
    /** From the same profile query */
    coachName: string;
}

/**
 * The coach's current day. Opening the page and sending a message both ask here,
 * so they can never land in different chats.
 */
export async function getCoachDay(
    supabase: SupabaseClient, userId: string, clientTimezone?: string | null, now = new Date()
): Promise<CoachDay> {
    const { data: profile, error } = await supabase.from('profiles').select('timezone, bio_data').eq('id', userId).maybeSingle();
    if (error) console.error('[Coach] Timezone query failed:', error.message);

    const coachName = getCoachName(profile);
    let timezone = profile?.timezone || clientTimezone || DEFAULT_TIMEZONE;
    let local;
    try {
        local = nowInTimezone(timezone, now);
    } catch {
        timezone = DEFAULT_TIMEZONE;
        local = nowInTimezone(timezone, now);
    }

    if (local.time < '06:00') {
        const { data: ended } = await supabase
            .from('daily_logs')
            .select('id')
            .eq('user_id', userId)
            .gte('created_at', new Date(now.getTime() - 12 * 3600000).toISOString())
            .limit(1)
            .maybeSingle();
        if (!ended) {
            const yesterday = new Date(`${local.date}T12:00:00Z`);
            yesterday.setUTCDate(yesterday.getUTCDate() - 1);
            return { day: yesterday.toISOString().slice(0, 10), timezone, time: local.time, inActiveWakeCycle: true, coachName };
        }
    }
    return { day: local.date, timezone, time: local.time, inActiveWakeCycle: false, coachName };
}

export interface DayConversation { id: string; metadata: Record<string, any> }

/** That day's chat, or null if nothing has been said yet. If two exist, the earliest is the chat. */
export async function findDayConversation(
    supabase: SupabaseClient, userId: string, day: string
): Promise<DayConversation | null> {
    const { data, error } = await supabase
        .from('coach_conversations')
        .select('id, metadata')
        .eq('user_id', userId)
        .eq('metadata->>day', day)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(1);
    if (error) throw new Error(`Could not look up the day's chat: ${error.message}`);
    return data?.[0] ? { id: data[0].id, metadata: data[0].metadata || {} } : null;
}

export async function getOrCreateDayConversation(
    supabase: SupabaseClient, userId: string, day: string
): Promise<DayConversation> {
    const existing = await findDayConversation(supabase, userId, day);
    if (existing) return existing;

    const now = new Date().toISOString();
    const { data: created, error } = await supabase
        .from('coach_conversations')
        .insert({ user_id: userId, status: 'active', started_at: now, created_at: now, last_message_at: now, metadata: { day } })
        .select('id')
        .single();
    if (error || !created) throw new Error(`Failed to start conversation: ${error?.message}`);

    // Two first messages at once create two chats. Both requests then pick the earliest.
    const winner = await findDayConversation(supabase, userId, day);
    if (winner && winner.id !== created.id) {
        await orLog(supabase.from('coach_conversations').delete().eq('id', created.id).eq('user_id', userId), 'the removal of a duplicate chat');
        return winner;
    }
    return { id: created.id, metadata: { day } };
}
