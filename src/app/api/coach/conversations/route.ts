import { secureApiRoute, apiSuccess, apiError } from '@/lib/security/api-protection';
import { isUuid } from '@/lib/valid';

export const GET = secureApiRoute(async (context) => {
    const { supabase, user } = context;

    const { data, error } = await supabase
        .from('coach_conversations')
        .select('id, primary_topic, metadata, last_message_at, created_at, coach_messages(content)')
        .eq('user_id', user.id)
        .gte('last_message_at', new Date(Date.now() - 30 * 86400000).toISOString())
        .eq('coach_messages.role', 'user')
        .order('last_message_at', { ascending: false })
        .order('created_at', { referencedTable: 'coach_messages', ascending: true })
        .limit(1, { referencedTable: 'coach_messages' })
        .limit(100);

    if (error) {
        console.error('[Coach Conversations] DB Error:', error);
        throw error;
    }

    return apiSuccess({
        conversations: (data || []).map(({ metadata, coach_messages, ...conversation }: any) => ({
            ...conversation,
            // Missing on chats from before there was one per day; those keep their old title
            day: metadata?.day ?? null,
            first_message: coach_messages?.[0]?.content ?? null,
        })),
    });
}, { requireAuth: true, rateLimit: 'userStrict', auditAction: 'fetch_coach_conversations' });

export const DELETE = secureApiRoute(async (context) => {
    const { supabase, user, request } = context;
    const searchParams = request.nextUrl.searchParams;
    const id = searchParams.get('id');

    if (!id) {
        return apiError('Missing conversation ID', 400, 'MISSING_ID');
    }
    if (!isUuid(id)) return apiError('Invalid conversation ID', 400);

    // Delete the conversation
    const { error } = await supabase
        .from('coach_conversations')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id);

    if (error) {
        console.error('[Coach Conversations] Delete Error:', error);
        throw error;
    }

    return apiSuccess({ deleted: true });
}, { requireAuth: true, requireCsrf: true, rateLimit: 'userStrict', auditAction: 'delete_coach_conversation' });
