import type { CoachEnv, Outcome } from '@/lib/coach/act';
import { handleAnswers } from '@/lib/coach/requests';
import { handleWithoutAI } from '@/lib/coach/reserve';

/** What the coach does with a message when no AI answers. */
export const handleMessage = async (env: CoachEnv, message: string): Promise<Outcome | null> =>
    await handleAnswers(env, message) ?? handleWithoutAI(env, message, []);
