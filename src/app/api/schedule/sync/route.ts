import { secureApiRoute, apiSuccess, apiError } from '@/lib/security/api-protection';
import { createClient } from '@/lib/supabase/server';
import { getUserToday } from '@/lib/timezone';
import { z } from 'zod';

const SyncSchema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    blocks: z.array(z.any()), // Loose validation here, strict on type mapping
});

export const POST = secureApiRoute(
    async (context, body) => {
        const result = SyncSchema.safeParse(body);
        if (!result.success) return apiError("Invalid format", 400);

        const { date, blocks } = result.data;
        const supabase = await createClient();

        if (date < await getUserToday(supabase, context.userId)) return apiError('Past days cannot be replaced', 400);

        // 1. What is replaced: everything on the day that is not done
        const { data: old, error: readError } = await supabase
            .from('schedule_blocks')
            .select('id')
            .eq('user_id', context.userId)
            .eq('date', date)
            .neq('status', 'done');
        if (readError) throw readError;
        const removeOld = async () => {
            if (!old?.length) return;
            const { error } = await supabase.from('schedule_blocks').delete()
                .eq('user_id', context.userId).in('id', old.map(b => b.id));
            if (error) throw error;
        };

        // 2. New blocks first, so a failure leaves the day as it was
        if (blocks.length > 0) {
            const cleanBlocks = blocks.map((b: any) => ({
                user_id: context.userId,
                date: date,
                start_time: b.start_time,
                end_time: b.end_time,
                title: b.title || b.context || 'Untitled',
                context: b.context || b.title,
                block_type: b.block_type || 'flex',
                status: b.status || 'planned',
                goal_id: b.goal_id
            }));

            const { data, error: insertError } = await supabase
                .from('schedule_blocks')
                .insert(cleanBlocks)
                .select();

            if (insertError) throw insertError;
            await removeOld();
            return apiSuccess({ success: true, blocks: data });
        }

        await removeOld();
        return apiSuccess({ success: true, blocks: [] });
    },
    { requireAuth: true, auditAction: 'schedule_sync' }
);
