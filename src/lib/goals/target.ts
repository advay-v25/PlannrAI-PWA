import { DAYS, MINUTES, nearestStep } from '@/lib/motion/slider';

interface Timed {
    weekly_target_minutes?: number | null;
    days_per_week?: number | null;
    minutes_per_day?: number | null;
}

export interface Target {
    days: number;
    minutes: number;
}

/** Days a week and minutes a day of a goal. An older one only has its minutes a week. */
export function targetOf(goal: Timed): Target {
    const weekly = goal.weekly_target_minutes || 0;
    return {
        days: goal.days_per_week || nearestStep(Math.round(weekly / 60), DAYS),
        minutes: goal.minutes_per_day || Math.max(15, Math.round(weekly / (goal.days_per_week || 1) / MINUTES.step) * MINUTES.step),
    };
}

/**
 * What is saved after one of them was moved, or null if that changes nothing. A moved one is always
 * a whole day or a multiple of 5 minutes. One that was not touched keeps what it had: a goal of
 * 240 minutes does not shrink because its days change.
 */
export function targetUpdate(goal: Timed, moved: Partial<Target>) {
    const old = targetOf(goal);
    const days_per_week = moved.days === undefined ? old.days : nearestStep(moved.days, DAYS);
    const minutes_per_day = moved.minutes === undefined ? old.minutes : nearestStep(moved.minutes, MINUTES);
    if (days_per_week === old.days && minutes_per_day === old.minutes) return null;
    return { weekly_target_minutes: days_per_week * minutes_per_day, days_per_week, minutes_per_day };
}
