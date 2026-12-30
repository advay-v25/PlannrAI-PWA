import { orLog } from '@/lib/or-log';
import { secureApiRoute, apiSuccess, apiError } from '@/lib/security/api-protection';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getUserToday } from '@/lib/timezone';
import { parseISO } from 'date-fns';
import { normalizeTravelMins } from '@/lib/calendar/travel';
import { isTimezone } from '@/lib/valid';

const TWO_MEALS = ['breakfast_lunch', 'lunch_dinner', 'breakfast_dinner'];

const onboardingSchema = z.object({
    full_name: z.string().min(1, 'Name is required'),
    // One this server does not know is left out: the account then keeps the default
    timezone: z.string().optional().transform(zone => (isTimezone(zone) ? zone : undefined)),
    sleep_start: z.string().min(1, 'Sleep start is required'),
    sleep_end: z.string().min(1, 'Sleep end is required'),
    wind_down_mins: z.number().optional().default(30),
    morning_routine_mins: z.number().optional().default(0),
    meals_per_day: z.number().optional().default(3),
    meal_timing: z.string().optional(),
    default_buffer_duration: z.number().optional().default(10),
    two_meals_selection: z.string().nullable().optional(),
    custom_meal_times: z.record(z.string(), z.string()).optional(),
    // Only the travel fields are validated here; the rest of each commitment
    // is passed through as before.
    commitments: z.array(z.object({
        travel_time_before: z.number().int().min(0).max(60).optional().default(0),
        travel_time_after: z.number().int().min(0).max(60).optional().default(0),
    }).passthrough()).optional().default([]),
    goals: z.array(z.any()).optional().default([]),
    failure_modes: z.array(z.string()).optional().default([]),
    selected_variant_id: z.string().nullable().optional(),
    chronotype: z.enum(['lark', 'bear', 'owl', 'wolf']).optional().default('bear'),
});

export const maxDuration = 60; // Allow 60s for AI processing

export const POST = secureApiRoute(
    async (context, body) => {
        const parsed = onboardingSchema.safeParse(body);
        if (!parsed.success) {
            return apiError('Validation failed: ' + (parsed.error as any).issues.map((e: any) => e.message).join(', '), 400);
        }

        const {
            full_name, timezone,
            sleep_start, sleep_end, wind_down_mins, morning_routine_mins,
            meals_per_day, meal_timing, default_buffer_duration,
            two_meals_selection, custom_meal_times,
            commitments, goals, failure_modes,
            selected_variant_id, chronotype
        } = parsed.data as any;

        const addMinsToTime = (timeStr: string, mins: number) => {
            if (!timeStr) return '';
            const [h, m] = timeStr.split(':').map(Number);
            const totalMins = h * 60 + m + mins;
            const newH = Math.floor(totalMins / 60) % 24;
            const newM = totalMins % 60;
            return `${newH.toString().padStart(2, '0')}:${newM.toString().padStart(2, '0')}`;
        };

        let supabase = context.supabase;
        const userId = context.userId;

        // Use Service Role in development if auth context is missing (for local testing)
        if (process.env.NODE_ENV === 'development' && !userId) {
            supabase = createClient(
                process.env.NEXT_PUBLIC_SUPABASE_URL!,
                process.env.SUPABASE_SERVICE_ROLE_KEY!
            );
        }

        const effectiveUserId = userId;
        if (!effectiveUserId) {
             return apiError('User ID not found in session', 401);
        }
        console.log(`[API] Completing Onboarding for ${effectiveUserId}`);

        // bio_data is saved whole: keep what is already there, such as the coach's name
        const { data: existing, error: existingError } = await supabase
            .from('profiles').select('bio_data').eq('id', effectiveUserId).maybeSingle();
        if (existingError) throw new Error(`Profile read failed: ${existingError.message}`);

        // 1. Update Profile (Identity + Rhythm + Failure Modes)
        const { error: profileError } = await supabase
            .from('profiles')
            .upsert({
                id: effectiveUserId,
                full_name,
                timezone,
                sleep_start,
                sleep_end,
                wind_down_mins,
                morning_routine_mins: morning_routine_mins || 0,
                meals_per_day,
                // failure_modes and other rhythm metadata stored in bio_data
                bio_data: {
                    ...((existing?.bio_data as any) || {}),
                    failure_modes: failure_modes || [],
                    meal_timing: meal_timing || 'normal',
                    default_buffer_duration: default_buffer_duration || 10,
                    initialized_at: new Date().toISOString()
                },
                body_preferences: { chronotype: chronotype || 'bear' },
                updated_at: new Date().toISOString()
            });

        if (profileError) {
            console.error('Profile update failed:', profileError);
            throw new Error(`Profile update failed: ${profileError.message}`);
        }

        let safeBufferMin = default_buffer_duration || 10;
        if (![5, 10, 15].includes(safeBufferMin)) safeBufferMin = 15;

        // Build explicit meal windows based on UI selections
        const meal_windows: Record<string, any> = {};
        const isTwoMeals = meals_per_day === 2;
        if (!isTwoMeals || (isTwoMeals && two_meals_selection?.includes('breakfast'))) {
            meal_windows.breakfast = {
                start: custom_meal_times?.breakfast || '08:00',
                end: custom_meal_times?.breakfast ? addMinsToTime(custom_meal_times.breakfast, 30) : '08:30'
            };
        }
        if (!isTwoMeals || (isTwoMeals && two_meals_selection?.includes('lunch'))) {
            meal_windows.lunch = {
                start: custom_meal_times?.lunch || '13:00',
                end: custom_meal_times?.lunch ? addMinsToTime(custom_meal_times.lunch, 45) : '13:45'
            };
        }
        if (!isTwoMeals || (isTwoMeals && two_meals_selection?.includes('dinner'))) {
            meal_windows.dinner = {
                start: custom_meal_times?.dinner || '19:00',
                end: custom_meal_times?.dinner ? addMinsToTime(custom_meal_times.dinner, 45) : '19:45'
            };
        }

        // 1.5 Update Profile Preferences
        const { error: prefError } = await supabase
            .from('profile_preferences')
            .upsert({
                user_id: effectiveUserId,
                sleep_start,
                wake_time: sleep_end,
                wind_down_min: wind_down_mins,
                morning_routine_min: morning_routine_mins || 0,
                meals_per_day,
                meal_windows,
                buffer_min: safeBufferMin,
                updated_at: new Date().toISOString()
            });

        if (prefError) {
            throw new Error(`Preferences could not be saved: ${prefError.message}`);
        }
        // On its own: without it the planner takes breakfast and dinner, and that is no reason to stop here
        if (isTwoMeals && TWO_MEALS.includes(two_meals_selection)) {
            await orLog(supabase.from('profile_preferences').update({ two_meals_selection })
                .eq('user_id', effectiveUserId), 'which two meals were chosen');
        }

        // Onboarding is only complete once all of it is saved. If a later step fails, what
        // the earlier ones added is taken out again, so that trying again adds nothing twice.
        const added: Array<{ table: 'commitments' | 'goals'; ids: string[] }> = [];
        const fail = async (what: string, message: string) => {
            for (const { table, ids } of added) {
                await orLog(supabase.from(table).delete().eq('user_id', effectiveUserId).in('id', ids), `the removal of ${table} after a failed onboarding`);
            }
            throw new Error(`${what} could not be saved: ${message}`);
        };
        let savedCommitments: any[] = [];

        // 2. Insert Commitments (Anchors)
        if (commitments && commitments.length > 0) {
            const { error: commitmentsError, data: insertedComms } = await supabase
                .from('commitments')
                .insert(commitments.map((c: any) => ({
                    user_id: effectiveUserId,
                    title: c.title,
                    start_time: c.start_time,
                    end_time: c.end_time,
                    days_of_week: c.days_of_week,
                    travel_time_before: normalizeTravelMins(c.travel_time_before),
                    travel_time_after: normalizeTravelMins(c.travel_time_after),
                    is_active: true
                })))
                .select();

            if (commitmentsError) await fail('Commitments', commitmentsError.message);
            savedCommitments = insertedComms || [];
            added.push({ table: 'commitments', ids: savedCommitments.map(c => c.id) });
        }

        // 3. Insert Goals
        if (goals && goals.length > 0) {
            const { error: goalsError, data: insertedGoals } = await supabase
                .from('goals')
                .insert(goals.map((g: any) => ({
                    user_id: effectiveUserId,
                    title: g.title,
                    pillar: g.pillar,
                    category: g.pillar, // sync for legacy
                    importance: g.importance || 'high',
                    days_per_week: g.days_per_week || 7,
                    minutes_per_day: g.target_minutes_per_day,
                    energy_demand: g.energy_demand || 'medium',
                    weekly_target_minutes: g.target_minutes_per_day * (g.days_per_week || 7),
                    preferred_windows: g.preferred_time_of_day && g.preferred_time_of_day !== 'flexible'
                        ? { time_of_day: g.preferred_time_of_day }
                        : null,
                    status: 'active'
                })))
                .select('id');

            if (goalsError) await fail('Goals', goalsError.message);
            added.push({ table: 'goals', ids: (insertedGoals || []).map((g: any) => g.id) });
        }

        const { error: completeError } = await supabase
            .from('profiles').update({ onboarding_complete: true }).eq('id', effectiveUserId);
        if (completeError) await fail('Your setup', completeError.message);

        // 4. Put the commitments on the calendar for the next 21 days, so the first week sees them.
        // Planning a week does this again, so a failure here repairs itself.
        const { AnchorService } = await import('@/lib/calendar/anchor-service');
        const startDate = parseISO(await getUserToday(supabase, effectiveUserId));
        const endDate = new Date(startDate);
        endDate.setDate(endDate.getDate() + 21);
        for (const commitment of savedCommitments) {
            try {
                await AnchorService.materialize(effectiveUserId, commitment, startDate, endDate, supabase as any);
            } catch (e) {
                console.error(`Failed to materialize commitment ${commitment.id}:`, e);
            }
        }

        return apiSuccess({
            success: true,
            message: 'Onboarding completed successfully'
        });
    },
    { requireAuth: process.env.NODE_ENV !== 'development', auditAction: 'onboarding_complete' }
);
