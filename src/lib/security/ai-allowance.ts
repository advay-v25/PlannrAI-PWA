import { AsyncLocalStorage } from 'node:async_hooks';
import { isOver } from '@/lib/security/rate-limiter';

/**
 * One person cannot use up the AI for everybody: all routes together may ask it for them 20
 * times a minute and 300 times a day. Counted where the AI is asked, once for each request, so
 * an answer that needed no AI costs nothing. Without one, a route does what it does when no AI answers.
 */
interface Asking { userId: string; allowed?: Promise<boolean>; refused?: boolean }
const asking = new AsyncLocalStorage<Asking>();

export async function onBehalfOf<T>(userId: string, run: () => Promise<T>): Promise<{ result: T; refused: boolean }> {
    const who: Asking = { userId };
    return { result: await asking.run(who, run), refused: !!who.refused };
}

export async function mayAskAI(): Promise<boolean> {
    const who = asking.getStore();
    if (!who?.userId) return true;
    who.allowed ??= (async () => !(await isOver(who.userId, 'aiMinute')) && !(await isOver(who.userId, 'aiDay')))();
    const allowed = await who.allowed;
    if (!allowed) who.refused = true;
    return allowed;
}
