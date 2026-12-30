/**
 * 🎯 Apply Schedule Changes
 *
 * The HTTP surface. Every rule about how a week reaches the database now lives
 * in `week-writer.ts`, shared with the weekly review's `plan_next_week` — the
 * two used to be separate implementations, and only this one knew the rules.
 */

import { secureApiRoute, apiSuccess, apiError } from '@/lib/security/api-protection';
import { z } from 'zod';
import { writeWeek, addDaysIso } from '@/lib/services/week-writer';
import { getUserToday } from '@/lib/timezone';
import { isDate } from '@/lib/valid';
import { mondayOfIso } from '@/lib/weekly-review/window';
import { clearNeedsRescheduling } from '@/lib/bio-data';

const ApplyScheduleSchema = z.object({
    action: z.enum(['plan_week', 'optimize_day', 'manual']).default('manual'),
    variant_id: z.string().optional(),
    clear_week: z.boolean().default(false),
    clear_date: z.string().optional(), // Clear only a single date (yyyy-MM-dd)
    week_start: z.string().optional(),
    patch: z.object({
        add: z.array(z.any()).optional(),
        update: z.array(z.object({
            id: z.string(),
            changes: z.record(z.string(), z.any()),
        })).optional(),
        remove: z.array(z.string()).optional(),
    }),
});

export const POST = secureApiRoute(
    async (context, body) => {
        const { userId, supabase } = context;

        const validation = ApplyScheduleSchema.safeParse(body);
        if (!validation.success) {
            return apiError(`Invalid input: ${validation.error.message}`, 400);
        }

        const { action, patch, clear_week, clear_date, week_start } = validation.data;

        if (!patch.add?.length && !patch.update?.length && !patch.remove?.length && !clear_week && !clear_date) {
            return apiError('No changes to apply', 400);
        }

        // Clearing from any other day on would reach into the next week
        if (clear_week && !(isDate(week_start) && mondayOfIso(week_start) === week_start)) {
            return apiError('week_start must be a Monday (YYYY-MM-DD)', 400);
        }
        if (clear_date !== undefined && !isDate(clear_date)) return apiError('Invalid date', 400);

        try {
            const today = await getUserToday(supabase, userId);
            const lastDay = clear_week ? addDaysIso(week_start!, 6) : clear_date;
            if (action !== 'manual' && lastDay && lastDay < today) {
                return apiError(clear_week ? 'That week is over.' : 'That day is over.', 400);
            }

            // clear_week and clear_date are the same operation over different
            // windows, so they collapse into one range for the writer.
            const clearRange = clear_week && week_start
                ? { start: week_start, end: addDaysIso(week_start, 6) }
                : clear_date
                  ? { start: clear_date, end: clear_date }
                  : null;

            const result = await writeWeek({
                userId,
                supabase,
                action,
                clearRange,
                add: patch.add || [],
                update: patch.update || [],
                remove: patch.remove || [],
                markCutoffDate: today,
            });

            // Clear needs_rescheduling once an AI-generated day/week plan has
            // actually been applied (not merely previewed/generated) — matches
            // the flag's intent: "there's a pending plan the user hasn't acted on".
            if ((action === 'optimize_day' || action === 'plan_week') && result.added > 0) {
                await clearNeedsRescheduling(supabase, userId);
            }

            return apiSuccess({
                added: result.added,
                updated: result.updated,
                removed: result.removed,
                // Previously console.log only, so the route reported success
                // while silently dropping blocks the user expected to see.
                skipped: result.skipped,
                failed: result.failed,
                version_id: result.version_id,
            });

        } catch (e: any) {
            console.error('[ApplySchedule] Error:', e);
            return apiError("Couldn't save this plan. Try again.", 500);
        }
    },
    { requireAuth: true }
);
