
import { secureApiRoute, apiSuccess, apiError } from '@/lib/security/api-protection';
import { createClient } from '@/lib/supabase/server';
import { bodyLimitOf } from '@/lib/calendar/body-limit';
import { cleanCalendarTheme } from '@/lib/calendar-themes';
import { cleanChatTheme } from '@/lib/chat-themes';
import { cleanCoachName } from '@/lib/coach/coach-name';
import { resolveDaySettings } from '@/lib/calendar/day-settings';
import { DEFAULT_PREFERENCES } from '@/lib/types/settings';

export const GET = secureApiRoute(
    async (context) => {
        const supabase = await createClient();
        const { userId } = context;
        /** Only looking: for a preview in the menu, which changes nothing. */
        const isPeek = !!context.request?.nextUrl?.searchParams.has('peek');

        // 1. Fetch Profile
        const { data: profile, error: profileError } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', userId)
            .single();

        if (profileError) {
            return apiError('Profile not found', 404);
        }

        // 2. Fetch Preferences
        const { data: saved, error: prefError } = await supabase
            .from('profile_preferences')
            .select('*')
            .eq('user_id', userId)
            .single();
        let preferences = saved;

        // 3. Auto-Bootstrap if missing
        if (!preferences && (prefError?.code === 'PGRST116' || !prefError)) { // PGRST116 is "Row not found"
            // What is saved here counts before the profile, so a new row has to say what already counted
            const now = resolveDaySettings(profile, null);
            const first = {
                user_id: userId,
                ...DEFAULT_PREFERENCES,
                sleep_start: now.sleep_start,
                wake_time: now.sleep_end,
                wind_down_min: now.wind_down_mins,
                morning_routine_min: now.morning_routine_mins,
                meal_windows: now.meal_windows,
                // The table takes no other values than these
                ...([2, 3].includes(now.meals_per_day) && { meals_per_day: now.meals_per_day }),
                ...([5, 10, 15].includes(now.default_buffer_duration) && { buffer_min: now.default_buffer_duration }),
                ...(['off', 'light', 'normal'].includes(now.weekend_intensity) && { weekend_intensity: now.weekend_intensity }),
            };
            if (isPeek) preferences = first;
            else {
                console.log("Bootstrapping preferences for user", userId);
                const { data: newPrefs, error: insertError } = await supabase
                    .from('profile_preferences')
                    .insert(first)
                    .select()
                    .single();

                if (insertError) {
                    console.error("Failed to bootstrap preferences", insertError);
                    return apiError('Failed to initialize settings', 500);
                }
                preferences = newPrefs;
            }
        } else if (prefError) {
            console.error("Error fetching preferences", prefError);
            return apiError('Failed to fetch settings', 500);
        }

        // 4. Fetch Habit Stacks Summary (for dropdowns)
        const { data: stacks } = await supabase
            .from('habit_stacks')
            .select('id, trigger_habit, action_habit, duration_min')
            .eq('user_id', userId)
            .eq('is_active', true);

        const { data: userData } = await supabase.auth.getUser();

        // chronotype lives on profiles.body_preferences, not profile_preferences —
        // merge it in so the Settings UI can read/write it through the same
        // `preferences` object as everything else.
        const bioData = profile?.bio_data as Record<string, unknown> | null | undefined;
        const mergedPreferences = {
            ...preferences,
            chronotype: (profile?.body_preferences as any)?.chronotype || 'bear',
            // Likewise on profiles.bio_data. Empty when it has not been changed.
            coach_name: cleanCoachName(bioData?.coach_name) ?? '',
            chat_theme: cleanChatTheme(bioData?.chat_theme),
            calendar_theme: cleanCalendarTheme(bioData?.calendar_theme),
            two_body_blocks: bodyLimitOf(bioData) === 2,
        };

        return apiSuccess({
            profile: {
                ...profile,
                email: userData?.user?.email,
                providers: userData?.user?.app_metadata?.providers || []
            },
            preferences: mergedPreferences,
            habit_stacks_summary: stacks || [],
            integrations_status: {
                google_calendar: preferences?.calendar_integration_enabled || false
                // In real app, we'd check auth tokens/provider status
            }
        });
    },
    { requireAuth: true }
);
