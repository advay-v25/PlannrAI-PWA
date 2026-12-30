import { z } from 'zod';
import { PlainError } from '@/lib/api/plain-error';

const TimeStringSchema = z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, {
    message: "Invalid time format (HH:MM required)"
});

const MealWindowSchema = z.object({
    start: TimeStringSchema,
    end: TimeStringSchema
});

/** Every way to change a setting goes through this: the page, and what the coach writes. */
export const PreferencesUpdateSchema = z.object({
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
    chat_theme: z.unknown().optional(), // checked by cleanChatTheme
    calendar_theme: z.unknown().optional(), // checked by cleanCalendarTheme
    proactive_level: z.enum(['off', 'low', 'standard']).optional(),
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
    two_body_blocks: z.boolean().optional(),
    default_morning_stack_id: z.string().uuid().nullable().optional(),
    default_night_stack_id: z.string().uuid().nullable().optional(),
});

/** Kept elsewhere than in profile_preferences: on the profile, by /api/settings/update. */
const ON_THE_PROFILE = ['chronotype', 'coach_name', 'chat_theme', 'calendar_theme', 'two_body_blocks'];

/** The columns of profile_preferences this may write. Fields it does not know are dropped; a wrong value is refused. */
export function preferencesFrom(fields: unknown): Record<string, unknown> {
    const parsed = PreferencesUpdateSchema.safeParse(fields);
    if (!parsed.success) throw new PlainError(`These settings can't be saved: ${[...new Set(parsed.error.issues.map(i => i.path[0] ?? 'nothing in them'))].join(', ')}`);
    const known = Object.fromEntries(Object.entries(parsed.data).filter(([key, value]) => value !== undefined && !ON_THE_PROFILE.includes(key)));
    if (Object.keys(known).length === 0) throw new PlainError('There is no such setting');
    return known;
}
