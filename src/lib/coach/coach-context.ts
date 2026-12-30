
import { SupabaseClient } from '@supabase/supabase-js';
import { startOfDay, endOfDay, addDays, format, subDays } from 'date-fns';
import { orLog } from '@/lib/or-log';

export async function buildCoachContext(userId: string, supabase: SupabaseClient) {
    const today = startOfDay(new Date());
    const threeDaysLater = addDays(today, 3);
    const startStr = format(today, 'yyyy-MM-dd');
    const endStr = format(threeDaysLater, 'yyyy-MM-dd');

    const [
        scheduleRes,
        goalsRes,
        anchorsRes,
        logsRes,
        profileRes,
        proposalsRes
    ] = await Promise.all([
        // 1. Schedule (Next 3 days)
        supabase.from('schedule_blocks')
            .select('id, title, start_time, end_time, pillar, date, block_type')
            .eq('user_id', userId)
            .gte('date', startStr)
            .lte('date', endStr)
            .neq('status', 'cancelled')
            .limit(50),

        // 2. Goals (Active)
        supabase.from('goals')
            .select('id, title, category, importance')
            .eq('user_id', userId)
            .eq('status', 'active') // Ensure we only get active goals
            .limit(10),

        // 3. Anchors (Commitments)
        supabase.from('commitments')
            .select('id, title, start_time, end_time, days_of_week')
            .eq('user_id', userId)
            .eq('is_active', true)
            .limit(20),

        // 4. Recent Logs (Last 3 days for context)
        supabase.from('daily_logs')
            .select('date:log_date, energy_level, mood, challenges')
            .eq('user_id', userId)
            .gte('log_date', format(subDays(today, 3), 'yyyy-MM-dd'))
            .order('log_date', { ascending: false })
            .limit(3),

        // 5. User Profile (Preferences)
        supabase.from('profile_preferences')
            .select('*')
            .eq('user_id', userId)
            .single(),

        // 6. Active Conversation & History
        supabase.from('coach_conversations')
            .select('id, coach_messages(role, content, created_at)')
            .eq('user_id', userId)
            .eq('status', 'active')
            .order('last_message_at', { ascending: false })
            .limit(1)
            .single(),

        // 7. Pending Proactive Proposals
        supabase.from('ai_proposals')
            .select('id, title, description, proposal_type, priority, action_data')
            .eq('user_id', userId)
            .eq('status', 'pending')
            .order('priority', { ascending: false })
            .limit(3)
    ]);

    const thread = (profileRes as any)?.error ? null : (await Promise.resolve(profileRes)).data; // Fix type if needed, but array destructuring handles it
    // Actually, Promise.all returns array. 
    // const threadData = results[5].data; // Wait, I need to handle the array properly.

    // Let's rely on the array index.
    const threadData = (await Promise.resolve(profileRes)).data; // This is actually index 4
    // Wait, I am adding a 6th element to Promise.all.
    // Let me rewrite the destructuring to be safe.

    const activeThread = (await supabase.from('coach_conversations')
        .select('id, coach_messages(role, content, created_at)')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('last_message_at', { ascending: false })
        .limit(1)
        .maybeSingle()).data;

    const history = activeThread?.coach_messages
        ? (activeThread.coach_messages as any[]).sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()).slice(-6)
        : [];

    // Construct simple context object
    return {
        now: new Date().toISOString(),
        schedule: scheduleRes.data || [],
        anchors: anchorsRes.data || [],
        goals: goalsRes.data || [],
        recentLogs: logsRes.data || [],
        userState: {
            preferences: profileRes.data || {},
        },
        proposals: proposalsRes.data || [],
        chatHistory: history.map(m => ({ role: m.role, content: m.content }))
    };
}

export async function saveCoachMessage(
    userId: string,
    role: 'user' | 'assistant' | 'system',
    content: string,
    supabase: SupabaseClient,
    aiData?: any
) {
    // 1. Find or Create today's Active Conversation
    const { data: convs } = await supabase
        .from('coach_conversations')
        .select('id')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('last_message_at', { ascending: false })
        .limit(1);

    let conversationId;
    if (convs && convs.length > 0) {
        conversationId = convs[0].id;
    } else {
        const { data: newConv, error } = await supabase
            .from('coach_conversations')
            .insert({ user_id: userId, initial_intent: 'general', primary_topic: 'general' })
            .select()
            .single();
            
        if (error || !newConv) {
            console.error('[CoachContext] Failed to create new conversation:', error);
            throw new Error('Failed to create coach conversation');
        }
        conversationId = newConv.id;
    }

    // 2. Insert Message
    const { error: messageError } = await supabase.from('coach_messages').insert({
        conversation_id: conversationId,
        user_id: userId,
        role,
        content,
        mode: aiData?.mode || null,
        options: aiData?.options ? aiData.options : null,
        intent: aiData?.summary || null
    });
    if (messageError) throw new Error(`Could not save the message: ${messageError.message}`);

    // 3. Touch Conversation
    await orLog(supabase.from('coach_conversations').update({ last_message_at: new Date().toISOString() }).eq('id', conversationId).eq('user_id', userId), 'when the chat was last used');
}
