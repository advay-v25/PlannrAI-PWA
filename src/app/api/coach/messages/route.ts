import { secureApiRoute, apiSuccess, apiError } from '@/lib/security/api-protection';
import { z } from 'zod';

/** Stop: takes back one of the user's own messages. The rest of the day's chat stays. */
export const DELETE = secureApiRoute(async (context) => {
    const { supabase, user, request } = context;
    const id = request.nextUrl.searchParams.get('id');
    if (!z.string().uuid().safeParse(id).success) return apiError('Invalid message ID', 400, 'VALIDATION_ERROR');

    const { error } = await supabase
        .from('coach_messages')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id)
        .eq('role', 'user');
    if (error) {
        console.error('[Coach Messages] Delete failed:', error.message);
        return apiError('Could not take back the message', 500, 'DB_ERROR');
    }
    return apiSuccess({ deleted: true });
}, { requireAuth: true, requireCsrf: true, rateLimit: 'userStrict' });
