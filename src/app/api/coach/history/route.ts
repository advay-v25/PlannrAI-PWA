import { secureApiRoute, apiSuccess, apiError } from '@/lib/security/api-protection';
import { findDayConversation, getCoachDay } from '@/lib/coach/day-conversation';
import { changedBlocks } from '@/lib/coach/messages';
import { NO_AI_INTENT } from '@/lib/coach/no-ai';
import { z } from 'zod';

const PAGE = 50;

/** Today's chat, or the one in `?id=`. `?before=` is the time of the oldest message already shown. */
export const GET = secureApiRoute(async (context) => {
    const { supabase, user, request } = context;
    const params = request.nextUrl.searchParams;
    const requestedId = params.get('id');
    const before = params.get('before');
    if (requestedId && !z.string().uuid().safeParse(requestedId).success) {
        return apiError('Invalid conversation ID format', 400, 'VALIDATION_ERROR');
    }
    if (before && Number.isNaN(Date.parse(before))) {
        return apiError('Invalid "before" time', 400, 'VALIDATION_ERROR');
    }

    const { day: today } = await getCoachDay(supabase, user.id, params.get('tz'));

    let conversation: { id: string; metadata?: any; created_at?: string } | null;
    if (requestedId) {
        const { data } = await supabase
            .from('coach_conversations')
            .select('id, metadata, created_at')
            .eq('id', requestedId)
            .eq('user_id', user.id)
            .maybeSingle();
        if (!data) return apiError('Conversation not found', 404, 'NOT_FOUND');
        conversation = data;
    } else {
        conversation = await findDayConversation(supabase, user.id, today);
    }

    const base = { user_id: user.id, today };
    if (!conversation) return apiSuccess({ ...base, conversation_id: null, day: today, messages: [], has_more: false });

    // Newest first to get the latest page, then back into reading order
    let query = supabase
        .from('coach_messages')
        .select('id, role, content, mode, options, selected_option_id, patch_applied, intent, created_at')
        .eq('conversation_id', conversation.id)
        .order('created_at', { ascending: false })
        .limit(PAGE + 1);
    if (before) query = query.lt('created_at', before);
    const { data, error } = await query;
    if (error) {
        console.error('[Coach History] Messages query failed:', error.message);
        return apiError('Could not load the chat', 500, 'DB_ERROR');
    }

    return apiSuccess({
        ...base,
        conversation_id: conversation.id,
        // Chats from before there was one per day have no day of their own
        day: conversation.metadata?.day ?? null,
        has_more: (data || []).length > PAGE,
        messages: (data || []).slice(0, PAGE).reverse().map(({ patch_applied, intent, ...message }: any) => ({
            ...message,
            unreachable: intent === NO_AI_INTENT,
            choice: patch_applied?.choice ?? null,
            changed: changedBlocks(patch_applied),
            undo_token: patch_applied?.undone ? null : patch_applied?.undo_token ?? null,
        })),
    });
}, { requireAuth: true, rateLimit: 'userStrict' });
