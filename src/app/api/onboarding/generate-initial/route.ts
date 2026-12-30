import { secureApiRoute, apiSuccess } from '@/lib/security/api-protection';
import { getUserToday } from '@/lib/timezone';
import { startOfWeek, format } from 'date-fns';

export const POST = secureApiRoute(
    async (context, body) => {
        const { selected_variant_id } = body as any;
        const supabase = context.supabase;
        const effectiveUserId = context.userId;

        const { buildCalendarContext } = await import('@/lib/calendar/context-builder');
        const { generateWeekPlan } = await import('@/lib/calendar/ai/plan-week');
        const { PatchService } = await import('@/lib/services/patch-service');
        
        const today = await getUserToday(supabase, effectiveUserId);
        // Anchor to Monday like the in-app Plan Week feature does (so the
        // underlying Mon..Sun generation loop lands on the right calendar
        // days), but bound the actual output to today..Sunday via
        // replanFromDate — the user's first plan shouldn't backfill days
        // before they started onboarding. From next Monday they generate a
        // fresh week normally via Plan Week.
        const weekStart = format(startOfWeek(new Date(`${today}T00:00:00`), { weekStartsOn: 1 }), 'yyyy-MM-dd');
        let blocksCreated = 0;

        try {
            const calendarCtx = await buildCalendarContext(effectiveUserId, supabase as any);
            
            // Map selected variant to generation mode
            const modeMap: Record<string, 'balanced' | 'momentum' | 'recovery'> = {
                balanced: 'balanced',
                intense: 'momentum',
                recovery: 'recovery',
            };
            const genMode = modeMap[selected_variant_id || 'balanced'] || 'balanced';
            
            const variants = await generateWeekPlan(calendarCtx, weekStart, genMode, true, undefined, today);

            if (variants.length > 0) {
                // Nothing is pushed along any more, so of two that overlap only one is saved: what is fixed first
                const fixed = (b: any) => ['anchor', 'sleep', 'routine', 'meal', 'wind_down'].includes(b.block_type);
                const at = (time: string) => String(time).slice(0, 5);
                const blocks = [...variants[0].blocks].sort((a: any, b: any) => Number(fixed(b)) - Number(fixed(a)))
                    .filter((b: any, i, all) => !all.slice(0, i).some((o: any) => o.date === b.date && at(o.start_time) < at(b.end_time) && at(o.end_time) > at(b.start_time)));
                
                const calendarPatch = {
                    ops: blocks.map((b: any) => ({
                        op: 'create_event' as const,
                        payload: {
                            date: b.date,
                            start_time: b.start_time,
                            end_time: b.end_time,
                            title: b.title,
                            block_type: b.block_type,
                            goal_id: b.goal_id || null,
                            pillar: b.pillar || null,
                            status: 'planned',
                            checklist: b.checklist || null,
                        }
                    })),
                    scope: 'week' as const,
                    reason: 'Onboarding initial schedule generation',
                };

                // Use 'coach' source to bypass standard user constraints during initial setup
                const patchResult = await PatchService.applyPatch(effectiveUserId, calendarPatch as any, supabase as any, 'coach');
                if (!patchResult.success) {
                    console.error('Initial schedule patch failed:', patchResult.errors);
                    throw new Error(`Schedule generation failed: ${patchResult.errors.join(', ')}`);
                }
                blocksCreated = blocks.length;
            } else {
                throw new Error('Failed to generate any schedule variants. Please check your constraints.');
            }
        } catch (genError: any) {
            console.error('Initial schedule generation failed:', genError);
            throw new Error(`AI Calendar Planning Error: ${genError.message}`);
        }

        return apiSuccess({
            success: true,
            message: 'Initial schedule generated successfully',
            blocksCreated
        });
    },
    { requireAuth: process.env.NODE_ENV !== 'development', rateLimit: 'aiPlanWeek' }
);
