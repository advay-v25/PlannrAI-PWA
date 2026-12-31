import { secureApiRoute, apiSuccess, apiError } from '@/lib/security/api-protection';
import { buildCalendarContext } from '@/lib/calendar/context-builder';
import { optimizeDayAI } from '@/lib/calendar/ai/optimize-day';
import { getUserToday } from '@/lib/timezone';
import { isDate } from '@/lib/valid';
import { addDays, format, parseISO, startOfWeek } from 'date-fns';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

export const POST = secureApiRoute(
    async (context, body) => {
        try {
            const { userId, supabase } = context;
            const { focus, date } = (body || {}) as { focus?: string; date?: string };
            const targetDate = date || await getUserToday(supabase, userId);

            if (!isDate(targetDate)) return apiError('Invalid date', 400);
            if (targetDate < await getUserToday(supabase, userId)) return apiError('That day is over.', 400);

            // 1. Build context, of the week that day is in
            const weekOf = (day: string) => format(startOfWeek(parseISO(day), { weekStartsOn: 1 }), 'yyyy-MM-dd');
            const isLater = weekOf(targetDate) > weekOf(await getUserToday(supabase, userId));
            const calendarCtx = await buildCalendarContext(userId, supabase, isLater ? weekOf(targetDate) : undefined);
            // Something can go to the day after it, and that can be in the next week
            const nextDate = format(addDays(parseISO(targetDate), 1), 'yyyy-MM-dd');
            if (weekOf(nextDate) !== weekOf(targetDate)) {
                const { data: next, error } = await supabase.from('schedule_blocks').select('*')
                    .eq('user_id', userId).eq('date', nextDate).neq('status', 'cancelled');
                if (error) throw error;
                calendarCtx.schedule.target_week = [...calendarCtx.schedule.target_week, ...(next || [])];
            }

            // 2. Run optimization
            const result = await optimizeDayAI(calendarCtx, focus, targetDate);

            // 3. Convert options to frontend format (add patch wrapper)
            // CRITICAL: inject target date into all create_event payloads
            const options = result.options.map(opt => ({
                id: opt.id,
                label: opt.label,
                description: opt.description,
                tradeoff: opt.tradeoff,
                plan: { kind: 'day' as const, date: targetDate },
                patch: {
                    ops: opt.ops.map(op => {
                        if (op.op === 'create_event' && op.payload) {
                            return { ...op, payload: { ...op.payload, date: targetDate } };
                        }
                        return op;
                    }),
                    undoable: true,
                    // Delta patch: applies only these ops — the day must NOT be
                    // cleared, so sleep/meals/anchors/routines are never wiped.
                    delta: true,
                    reason: `Optimize Day: ${opt.label}`,
                },
            }));

            return apiSuccess({
                analysis: result.analysis,
                options,
                warnings: [],
            });

        } catch (e: any) {
            console.error('[OptimizeDay] Error:', e);
            return apiError('Could not look at this day. Try again.', 500);
        }
    },
    { requireAuth: true, rateLimit: 'aiPlanDay' }
);
