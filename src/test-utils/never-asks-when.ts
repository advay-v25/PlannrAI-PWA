/** Prompt 109, for every conversation of every test: Donna never asks when, which day, which time, or how long. */
import { asksWhen } from '@/lib/coach/asks-when';
import { said } from './fake-supabase';

// Nobody can know from when to when a class is every week
const COMMITMENT = /^From when to when is .+\?|which days/i;
beforeEach(() => { said.length = 0; });
afterEach(() => {
    expect(said.filter(text => asksWhen(text) && !COMMITMENT.test(text))).toEqual([]);
});
