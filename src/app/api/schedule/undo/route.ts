import { secureApiRoute, apiSuccess, apiError } from '@/lib/security/api-protection';
import { createClient } from '@/lib/supabase/server';
import { getUserToday } from '@/lib/timezone';
import { addDays, format, parseISO, startOfWeek } from 'date-fns';

/**
 * POST /api/schedule/undo
 * Restores the previous schedule version for the current week.
 */
export const POST = secureApiRoute(
    async (context) => {
        const supabase = await createClient();
        const userId = context.userId;

        // 1. Find the current week start (Monday), in the user's timezone
        const today = await getUserToday(supabase, userId);
        const monday = startOfWeek(parseISO(today), { weekStartsOn: 1 });
        const weekStart = format(monday, 'yyyy-MM-dd');

        // 2. Find the most recent version for this week
        const { data: versions, error: fetchErr } = await supabase
            .from('schedule_versions')
            .select('*')
            .eq('user_id', userId)
            .eq('week_start', weekStart)
            .order('created_at', { ascending: false })
            .limit(2);

        if (fetchErr) throw fetchErr;

        if (!versions || versions.length === 0) {
            return apiError('No previous version to undo to', 404);
        }

        // The most recent version is the snapshot before the current schedule.
        // If there's only 1 version, that's the one to restore.
        const restoreVersion = versions[0];
        const snapshot = restoreVersion.snapshot as any[];

        if (!snapshot || snapshot.length === 0) {
            return apiError('Previous version snapshot is empty', 400);
        }

        // 3. Snapshot current state before undo (so user can re-do)
        const endDateStr = format(addDays(monday, 6), 'yyyy-MM-dd');

        const { data: currentBlocks, error: readErr } = await supabase
            .from('schedule_blocks')
            .select('*')
            .eq('user_id', userId)
            .gte('date', weekStart)
            .lte('date', endDateStr);
        if (readErr) throw readErr;

        if (currentBlocks && currentBlocks.length > 0) {
            const { error: snapshotErr } = await supabase
                .from('schedule_versions')
                .insert({
                    user_id: userId,
                    week_start: weekStart,
                    source: 'undo',
                    snapshot: currentBlocks,
                    snapshot_before: currentBlocks,
                });
            if (snapshotErr) throw snapshotErr;
        }

        // 4. Restore from snapshot, from today on. New rows first, so a failure loses nothing
        const blocksToRestore = snapshot
            .filter((b: any) => b.status === 'planned' && b.date >= today)
            .map(({ id, created_at, ...b }: any) => ({ ...b, user_id: userId }));

        let restoredCount = 0;
        if (blocksToRestore.length > 0) {
            const { data: restored, error: insertErr } = await supabase
                .from('schedule_blocks')
                .insert(blocksToRestore)
                .select();

            if (insertErr) throw insertErr;
            restoredCount = restored?.length || 0;
        }

        // 5. Take off what was planned until now
        const replaced = (currentBlocks || []).filter((b: any) => b.status === 'planned' && b.date >= today).map((b: any) => b.id);
        if (replaced.length > 0) {
            const { error: deleteErr } = await supabase
                .from('schedule_blocks').delete().eq('user_id', userId).in('id', replaced);
            if (deleteErr) throw deleteErr;
        }

        // 6. Mark the restored version as inactive
        await supabase
            .from('schedule_versions')
            .update({ is_active: false })
            .eq('id', restoreVersion.id)
            .eq('user_id', userId);

        return apiSuccess({
            success: true,
            restored: restoredCount,
            message: `Restored ${restoredCount} blocks from previous version`,
        });
    },
    { requireAuth: true, auditAction: 'schedule_undo' }
);
