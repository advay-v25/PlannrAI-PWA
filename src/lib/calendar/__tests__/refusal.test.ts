/** Prompt 113: when a block cannot go somewhere, the calendar says what is there. */
import { refusal } from '../refusal';

const overlap = (a: string, b: string) => `Overlap detected on 2026-12-29 between ${a} and ${b}`;
const mine = { title: 'Gym', start_time: '14:15' };

it.each([
    ['the other one comes first', [overlap('"Lunch" (14:00:00-14:45:00)', '"Gym" (14:15-15:15)')], 'Already there: "Lunch", 14:00 to 14:45.'],
    ['the other one comes second', [overlap('"Gym" (14:15:00-15:15:00)', '"Maths (2)" (15:00-16:00)')], 'Already there: "Maths (2)", 15:00 to 16:00.'],
    ['one on each side', [overlap('"Lunch" (14:00-14:45)', '"Gym" (14:15-15:15)'), overlap('"Gym" (14:15-15:15)', '"Tea" (15:00-15:30)')], 'Already there: "Lunch", 14:00 to 14:45, and "Tea", 15:00 to 15:30.'],
    ['another one with the same name', [overlap('"Gym" (14:00-14:45)', '"Gym" (14:15-15:15)')], 'Already there: "Gym", 14:00 to 14:45.'],
    ['a text it does not know', ['Overlap of some kind'], 'Something is already at that time'],
    ['another reason', ['Daily limit reached'], 'Daily limit reached'],
])('%s', (_, errors, said) => expect(refusal(errors, mine)).toBe(said));
it('nothing was wrong', () => expect(refusal(undefined, mine)).toBeUndefined());
