import { secureApiRoute, apiSuccess, apiError } from '@/lib/security/api-protection';
import { ProfilePreferences } from '@/lib/types/settings';
import { cleanCalendarTheme } from '@/lib/calendar-themes';
import { cleanChatTheme } from '@/lib/chat-themes';
import { cleanCoachName, COACH_NAME_HELP } from '@/lib/coach/coach-name';
import { getUserToday } from '@/lib/timezone';
import { updateBioData, updateProfileRow } from '@/lib/bio-data';
import { z } from 'zod';
import { validateWithZod } from '@/lib/security/zod-validator';
import { orLog } from '@/lib/or-log';

// Fields that should trigger schedule regeneration when changed
const SCHEDULE_AFFECTING_FIELDS = [
    'sleep_start', 'sleep_end', 'wake_time', 'scheduling_strategy',
    'focus_hours_start', 'focus_hours_end', 'meals_per_day', 'two_meals_selection', 'meal_windows',
    'work_start', 'work_end', 'wind_down_min', 'morning_routine_min', 'chronotype'
];

const TimeStringSchema = z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, {
    message: "Invalid time format (HH:MM required)"
});

const MealWindowSchema = z.object({
    start: TimeStringSchema,
    end: TimeStringSchema
});

const PreferencesUpdateSchema = z.object({
    sleep_start: TimeStringSchema.optional(),
    wake_time: TimeStringSchema.optional(),
    chronotype: z.enum(['lark', 'bear', 'owl', 'wolf']).optional(),
    wind_down_min: z.number().min(0).max(180).optional(),
    morning_routine_min: z.number().min(0).max(120).optional(),
    meals_per_day: z.union([z.literal(2), z.literal(3)]).optional(),
    two_meals_selection: z.enum(['breakfast_lunch', 'lunch_dinner', 'breakfast_dinner']).nullable().optional(),
    meal_windows: z.object({
        breakfast: MealWindowSchema.optional(),
        lunch: MealWindowSchema.optional(),
        dinner: MealWindowSchema.optional()
    }).optional(),
    buffer_min: z.union([z.literal(5), z.literal(10), z.literal(15)]).optional(),
    allow_weekend_work: z.boolean().optional(),
    weekend_intensity: z.enum(['off', 'light', 'normal']).optional(),
    preferred_windows: z.object({
        mind: z.array(z.string()).optional(),
        body: z.array(z.string()).optional(),
        craft: z.array(z.string()).optional()
    }).optional(),
    pillar_spacing_preference: z.enum(['alternate', 'cluster_ok']).optional(),
    max_daily_load_min: z.number().min(0).max(1440).optional(),
    coach_name: z.string().optional(),
    chat_theme: z.unknown(), // checked by cleanChatTheme
    calendar_theme: z.unknown(), // checked by cleanCalendarTheme
    proactive_level: z.enum(['off', 'low', 'standard']).optional(),
    ask_before_changes: z.boolean().optional(),
    max_ai_options: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    low_energy_mode: z.boolean().optional(),
    overwhelm_mode: z.boolean().optional(),
    weekly_review_enabled: z.boolean().optional(),
    calendar_integration_enabled: z.boolean().optional(),
    notifications_enabled: z.boolean().optional(),
    notification_times: z.array(z.string()).optional(),
    diet_type: z.enum(['veg', 'vegan', 'eggetarian', 'other']).optional(),
    allergies: z.array(z.string()).optional(),
    workout_preference: z.enum(['gym', 'sports', 'walk', 'mixed']).optional(),
    workout_min_per_day: z.number().min(0).max(180).optional(),
    is_workout_protected: z.boolean().optional(),
    default_morning_stack_id: z.string().uuid().nullable().optional(),
    default_night_stack_id: z.string().uuid().nullable().optional(),
});

export const POST = secureApiRoute(
    async (context, body) => {
        const { userId, supabase } = context;

        // 1. Check for schedule reset action first
        if (body && typeof body === 'object' && 'reset_schedule' in body && (body as any).reset_schedule === true) {
            const today = await getUserToday(supabase, userId);

            // Past days are the weekly review's data, and today's finished work is
            // history too. Only what is still ahead gets cleared.
            const { error: deleteError } = await supabase
                .from('schedule_blocks')
                .delete()
                .eq('user_id', userId)
                .gte('date', today)
                .neq('block_type', 'anchor')
                .neq('status', 'done');

            if (deleteError) {
                console.error("[Settings Reset] Failed to clear schedule:", deleteError.message);
                return apiError('Failed to clear schedule', 500);
            }

            // Flag needs_rescheduling in profiles table bio_data
            await updateBioData(supabase, userId, () => ({
                needs_rescheduling: true,
                pending_goal_update: 'your cleared calendar',
            }));

            console.log(`[Settings] Cleared schedule and flagged needs_rescheduling for user ${userId}`);
            return apiSuccess({ success: true, message: 'Schedule cleared' });
        }

        // 2. Validate Settings Update Payload
        const validation = validateWithZod(PreferencesUpdateSchema, body);
        if (!validation.valid) {
            return apiError(validation.errors, 400);
        }

        const patch = validation.data;

        // Remove protected fields (handled by Zod but double-checking)
        delete (patch as any).user_id;
        delete (patch as any).updated_at;

        // chronotype lives on profiles.body_preferences, not profile_preferences —
        // pull it out before the profile_preferences update below so it doesn't
        // error on an unknown column, but keep it for the affectsSchedule check.
        const chronotypePatch = (patch as any).chronotype as ('lark' | 'bear' | 'owl' | 'wolf') | undefined;
        delete (patch as any).chronotype;

        // The coach's name lives on profiles.bio_data. Empty resets it. It is not a schedule change.
        const coachNameInput = patch.coach_name?.trim();
        delete patch.coach_name;
        const coachName = coachNameInput ? cleanCoachName(coachNameInput) : null;
        if (coachNameInput && !coachName) return apiError(COACH_NAME_HELP, 400);

        // So do the looks of the chat and the calendar. Anything that is not a theme means the default.
        const themes = {
            ...('chat_theme' in patch && { chat_theme: cleanChatTheme(patch.chat_theme) }),
            ...('calendar_theme' in patch && { calendar_theme: cleanCalendarTheme(patch.calendar_theme) }),
        };
        delete patch.chat_theme;
        delete patch.calendar_theme;
        if (Object.keys(themes).length > 0) {
            const toStore = Object.fromEntries(Object.entries(themes).map(([key, theme]) => [key, theme ?? undefined]));
            const { error } = await updateBioData(supabase, userId, () => toStore);
            if (error) return apiError('Failed to update settings', 500);
            if (Object.keys(validation.data).length === 0 && coachNameInput === undefined && chronotypePatch === undefined) {
                return apiSuccess({ preferences: themes });
            }
        }

        // Check if any schedule-affecting fields are being changed
        const affectsSchedule = chronotypePatch !== undefined || Object.keys(patch).some(key => SCHEDULE_AFFECTING_FIELDS.includes(key));

        // 3. Update Preferences
        let updated = null;
        if (Object.keys(patch).length > 0) {
            const { data, error } = await supabase
                .from('profile_preferences')
                .update(patch)
                .eq('user_id', userId)
                .select()
                .single();

            if (error) {
                console.error("Settings update failed", error);
                return apiError('Failed to update settings', 500);
            }
            updated = data;
        } else {
            const { data, error } = await supabase
                .from('profile_preferences')
                .select('*')
                .eq('user_id', userId)
                .single();
                
            if (error) {
                console.error("Failed to fetch settings", error);
                return apiError('Failed to fetch settings', 500);
            }
            updated = data;
        }

        // 4. If schedule-affecting fields changed, flag for rescheduling and sync sleep blocks
        if (affectsSchedule) {
            try {
                // Instantly update future sleep blocks so the calendar reflects it immediately
                const today = await getUserToday(supabase, userId);
                if (patch.wake_time) {
                    await orLog(supabase
                        .from('schedule_blocks')
                        .update({ end_time: patch.wake_time })
                        .eq('user_id', userId)
                        .eq('block_type', 'sleep')
                        .eq('start_time', '00:00')
                        .gte('date', today), 'the new wake time on sleep blocks');
                }
                if (patch.sleep_start) {
                    await orLog(supabase
                        .from('schedule_blocks')
                        .update({ start_time: patch.sleep_start })
                        .eq('user_id', userId)
                        .eq('block_type', 'sleep')
                        .eq('end_time', '23:59')
                        .gte('date', today), 'the new bedtime on sleep blocks');
                }

            } catch (syncError) {
                console.warn('[Settings] Failed to update sleep blocks:', syncError);
            }
        }

        // 5. Everything kept on the profile, in one write: bio_data is saved whole, so
        // a second write could wipe what the first one added
        if (affectsSchedule || coachNameInput !== undefined) {
            const { error: profileError } = await updateProfileRow(supabase, userId, ({ bio_data, body_preferences }) => {
                const bioData = { ...bio_data };
                if (coachName) bioData.coach_name = coachName;
                else if (coachNameInput !== undefined) delete bioData.coach_name;
                if (affectsSchedule) {
                    bioData.needs_rescheduling = true;
                    bioData.pending_goal_update = 'your updated constraints';
                }
                return {
                    bio_data: bioData,
                    ...(patch.wake_time && { sleep_end: patch.wake_time }),
                    ...(patch.sleep_start && { sleep_start: patch.sleep_start }),
                    ...(chronotypePatch && { body_preferences: { ...body_preferences, chronotype: chronotypePatch } }),
                };
            });
            if (profileError) {
                console.error('[Settings] Failed to update the profile:', profileError);
                return apiError('Failed to update settings', 500);
            }
        }

        return apiSuccess({ preferences: coachNameInput === undefined ? updated : { ...updated, coach_name: coachName ?? '' } });
    },
    { requireAuth: true }
);
