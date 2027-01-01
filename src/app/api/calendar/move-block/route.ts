import { secureApiRoute, apiSuccess, apiError } from '@/lib/security/api-protection';
import { PatchService } from '@/lib/services/patch-service';
import { getUserToday } from '@/lib/timezone';

export const POST = secureApiRoute(
    async (context, body) => {
        const { userId, supabase } = context;
        const { block_id, new_start_time, new_end_time, new_date } = body as {
            block_id: string;
            new_start_time: string;
            new_end_time: string;
            new_date?: string;
        };

        if (!block_id || !new_start_time || !new_end_time) {
            return apiError('Invalid move data', 400);
        }

        const targetDate = new_date || await getUserToday(supabase, userId);

        // Route the move through the deterministic engine
        const patchResult = await PatchService.applyPatch(
            userId,
            {
                ops: [{
                    op: 'move_event',
                    event_id: block_id,
                    to_start: new_start_time,
                    to_end: new_end_time,
                    date: targetDate
                }],
                reason: 'Manual drag and drop move',
                undoable: true,
                scope: 'day'
            },
            supabase,
            'manual_move'
        );

        if (!patchResult.success) {
            // The calendar puts it back and says what is there already (`refusal`)
            return apiError('That block could not be moved.', 409, 'CONFLICT', { errors: patchResult.errors });
        }

        return apiSuccess({ success: true, undo_token: patchResult.undo_token });
    },
    { requireAuth: true }
);
