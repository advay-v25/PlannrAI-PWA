import { resolveDaySettings } from '@/lib/calendar/context-builder';
import { shownPreferences, withCurrent } from '../shown-preferences';

const none = Object.fromEntries(['sleep_start', 'wake_time', 'wind_down_min', 'morning_routine_min', 'meals_per_day', 'buffer_min', 'weekend_intensity',
    'allow_weekend_work', 'pillar_spacing_preference', 'proactive_level', 'diet_type', 'workout_min_per_day', 'two_meals_selection'].map(key => [key, null])) as any;

describe('what Settings shows when nothing is saved', () => {
    it.each([
        ['an empty profile', {}],
        ['a profile with values of its own', { sleep_start: '00:30', sleep_end: '08:30', wind_down_mins: 45, morning_routine_mins: 15, meals_per_day: 2 }],
    ])('is what the planner uses, with %s', (_name, profile) => {
        const planner = resolveDaySettings(profile, none);
        for (const saved of [none, {} as any]) {
            expect(shownPreferences(saved, profile)).toMatchObject({
                sleep_start: planner.sleep_start, wake_time: planner.sleep_end, wind_down_min: planner.wind_down_mins,
                morning_routine_min: planner.morning_routine_mins, meals_per_day: planner.meals_per_day, buffer_min: 10, weekend_intensity: 'light',
                meal_windows: planner.meal_windows,
            });
        }
    });

    it('takes the buffer from the profile, as the planner does', () => {
        expect(shownPreferences(none, { bio_data: { default_buffer_duration: 5 } }).buffer_min).toBe(5);
    });

    it('shows the meal times the planner uses, one by one, without saving them', () => {
        const saved = { ...none, meal_windows: { lunch: { start: '13:15', end: '14:00' } } };
        const before = structuredClone(saved);
        expect(shownPreferences(saved, { meal_windows: { breakfast: '08:20', lunch: '12:30' }, sleep_end: '07:00' }).meal_windows).toEqual({
            breakfast: { start: '08:20', end: '08:50' }, lunch: { start: '13:15', end: '14:00' }, dinner: { start: '18:00', end: '19:30' },
        });
        expect(saved).toEqual(before);
    });

    it('leaves nothing empty', () => {
        const { two_meals_selection, ...shown } = shownPreferences(none, null);
        expect(two_meals_selection).toBeUndefined(); // or choosing two meals would not save which
        for (const value of Object.values(shown)) expect(value ?? 'empty').not.toBe('empty');
    });

    it('keeps what is saved, also zero, off and unusual values, and does not change it', () => {
        const saved = { ...none, buffer_min: 20, morning_routine_min: 0, allow_weekend_work: false };
        const before = structuredClone(saved);
        expect(shownPreferences(saved, { morning_routine_mins: 30 })).toMatchObject({ buffer_min: 20, morning_routine_min: 0, allow_weekend_work: false });
        expect(saved).toEqual(before);
    });
});

it('puts an unusual value among the choices, in order', () => {
    expect(withCurrent([[5, '5 min'], [10, '10 min'], [30, '30 min']], 20, 'min')).toEqual([[5, '5 min'], [10, '10 min'], [20, '20 min'], [30, '30 min']]);
    expect(withCurrent([[60, '1 hour']], 60, 'min')).toEqual([[60, '1 hour']]);
});
