import { minutesRange, targetOf, targetUpdate } from '../target';

const goal = { weekly_target_minutes: 240, days_per_week: 4, minutes_per_day: 60 };

describe('the days and minutes of a goal', () => {
    it('come from the goal, or from its minutes a week', () => {
        expect(targetOf(goal)).toEqual({ days: 4, minutes: 60 });
        expect(targetOf({ weekly_target_minutes: 200, days_per_week: 3 })).toEqual({ days: 3, minutes: 65 });
        expect(targetOf({})).toEqual({ days: 1, minutes: 15 });
        expect(targetOf({ weekly_target_minutes: 900 }).days).toBe(7);
    });

    it('are saved together, and only if one is different', () => {
        expect(targetUpdate(goal, { days: 5 })).toEqual({ weekly_target_minutes: 300, days_per_week: 5, minutes_per_day: 60 });
        expect(targetUpdate(goal, { minutes: 45 })).toEqual({ weekly_target_minutes: 180, days_per_week: 4, minutes_per_day: 45 });
        expect(targetUpdate(goal, { days: 4 })).toBeNull();
        expect(targetUpdate(goal, {})).toBeNull();
    });

    it('never save anything between two steps, or past an end', () => {
        for (let v = -3; v < 200; v += 0.37) {
            const u = targetUpdate({ ...goal, days_per_week: 9, minutes_per_day: 999 }, { days: v, minutes: v })!;
            expect(Number.isInteger(u.days_per_week) && u.days_per_week >= 1 && u.days_per_week <= 7).toBe(true);
            expect(u.minutes_per_day % 5 === 0 && u.minutes_per_day >= 5 && u.minutes_per_day <= 1000).toBe(true);
        }
    });

    it('leave the one alone that was not moved', () => {
        expect(targetUpdate({ days_per_week: 4, minutes_per_day: 240, weekly_target_minutes: 960 }, { days: 5 }))
            .toEqual({ weekly_target_minutes: 1200, days_per_week: 5, minutes_per_day: 240 });
    });
});

describe('a goal of more than 180 minutes (Prompt 91 §10)', () => {
    const long = { days_per_week: 4, minutes_per_day: 242, weekly_target_minutes: 968 };
    it('has its place on the slider, and other goals keep theirs', () => {
        expect(minutesRange(long)).toEqual({ min: 5, max: 245, step: 5 });
        expect(minutesRange(goal).max).toBe(180);
    });
    it('does not fall to 180 when its minutes are moved', () => {
        expect(targetUpdate(long, { minutes: 200 })).toMatchObject({ minutes_per_day: 200 });
        expect(targetUpdate(goal, { minutes: 200 })).toMatchObject({ minutes_per_day: 180 });
    });
});
