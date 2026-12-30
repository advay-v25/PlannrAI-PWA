import { NextResponse } from 'next/server';
import { buildCoachContext, type CoachContext } from '@/lib/coach/context-builder';
import { askAI, HISTORY_MESSAGES } from '@/lib/coach/ask-ai';
import { secureApiRoute, SecureApiContext } from '@/lib/security/api-protection';
import { ConflictService } from '@/lib/scheduling/conflict-service';
import { agreedAdvice, asksAboutOption } from '@/lib/coach/understand';
import { blocksIn } from '@/lib/coach/facts';
import { logText } from '@/lib/log-tag';
import { getChangesToday } from '@/lib/coach/changes-today';
import { getCoachDay, getOrCreateDayConversation } from '@/lib/coach/day-conversation';
import { findReply, replyIdOf, saveCoachMessage, stillExists, takeBackReply, touchConversation } from '@/lib/coach/messages';
import { withOfferState } from '@/lib/coach/offers';
import { judge } from '@/lib/coach/judge';
import { NO_AI, NO_AI_INTENT, withoutAI } from '@/lib/coach/no-ai';
import { MAX_QUESTIONS } from '@/lib/coach/next-step';
import { pendingOf, saveMetadata } from '@/lib/coach/pending';
import { handleMessage, say, type CoachEnv, type Outcome } from '@/lib/coach/requests';
import { nowInTimezone } from '@/lib/timezone';

export const maxDuration = 60;

const ANSWER_WITHIN_MS = 25_000;
/** The browser waits 40 seconds (use-coach.ts). By then nothing may be changed or saved here any more. */
const NOBODY_WAITS_AFTER_MS = 32_000;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

interface MessageRequest {
    message: string;
    message_id?: string; // Chosen by the browser, so Stop and "Try again" can name the message
    clientTimezone?: string; // Browser timezone (e.g. "Asia/Kolkata") — used as fallback if profile.timezone is null
}

/** "tmrw", "sat": the checks go by whole words. The AI gets what was written. */
const SHORT: Array<[RegExp, string]> = [
    [/\b(?:tmr+w?|tmw|2mr+w?|tom+or+ow|tommorr?ow)\b/gi, 'tomorrow'], [/\b(?:tdy|2day)\b/gi, 'today'], [/\b(?:tonite|2nite|2night)\b/gi, 'tonight'],
    [/\bmon\b/gi, 'monday'], [/\btues?\b/gi, 'tuesday'], [/\bweds?\b/gi, 'wednesday'], [/\bthu(?:rs?)?\b/gi, 'thursday'],
    [/\bfri\b/gi, 'friday'], [/\bsat\b(?!\s+(?:down|next|on|in|with|at the))/gi, 'saturday'], [/\bsun\b(?<!\bthe sun)/gi, 'sunday'],
];
const inFull = (text: string) => SHORT.reduce((rest, [short, full]) => rest.replace(short, full), text);

/** Words that only mean something with the messages before. */
const POINTS_BACK = /\b(?:it|that|this|them|those|these|one|ones|both|again|back|instead|same|too|also|other)\b/i;
const CONTINUES = /^(?:and|also|plus|same)\b|\b(?:too|as well)\W*$/i;
const NEW_REQUEST = /\b(?:add|move|cancel|delete|remove|put|schedule|skip|swap|replace|remind|make)\b/i;
const JUST_YES = /^(?:yes|yeah|yep|yup|ya|sure|ok|okay|do it|go for it|go ahead|sounds good|perfect|great|please|haan)(?:[\s,.!]+(?:please|pls|do it|do that|go ahead|thanks|sure|yes|that works))*[\s.!]*$/i;

/** The message, with what it answers. A plain yes says what the question said. */
function saidAbout(message: string, history: Array<{ role: string; content: string }>, answers: boolean, questions: number): string {
    message = inFull(message);
    const before = history.filter(m => m.role === 'user').at(-1)?.content;
    // "and tomorrow": the rest of it is in the message before
    if (!answers && before && CONTINUES.test(message.trim()) && message.trim().split(/\s+/).length <= 6) return `${before}\n${message}`;
    if (!answers) return message;
    const own = history.filter(m => m.role === 'user').slice(-Math.max(1, questions)).map(m => m.content);
    const question = JUST_YES.test(message.trim()) ? history.filter(m => m.role === 'assistant').slice(-1).map(m => m.content) : [];
    return [...own, ...question, message].join('\n');
}

/** What is being answered now, by message. */
const answering = new Map<string, Promise<NextResponse>>();

/** "Try again" can come while the first try is still at work here. Then both get its answer, and it happens once. */
export const POST = secureApiRoute(async (context: SecureApiContext, body: any) => {
    const id = body?.message_id && `${context.user?.id} ${body.message_id}`;
    if (!id) return reply(context, body);
    const running = answering.get(id);
    if (running) {
        const first = await running;
        // It failed, so this is a new try
        if (first.ok) return first.clone() as NextResponse;
        if (answering.has(id)) return (await answering.get(id)!).clone() as NextResponse;
    }
    const mine = reply(context, body);
    answering.set(id, mine);
    try {
        return (await mine).clone() as NextResponse;
    } finally {
        if (answering.get(id) === mine) answering.delete(id);
    }
}, { requireAuth: true, rateLimit: 'aiCoach' });

async function reply(context: SecureApiContext, body: any): Promise<NextResponse> {
        const startTime = Date.now();

        try {
            const { user, supabase } = context;
            const { message, message_id, clientTimezone } = body as MessageRequest;

        if (!message || message.trim().length === 0) {
            return NextResponse.json(
                { success: false, error: 'Message is required' },
                { status: 400 }
            );
        }

        if (message.length > 1000) {
            return NextResponse.json(
                { success: false, error: 'Message too long (max 1000 characters)' },
                { status: 400 }
            );
        }

        const now = new Date();
        // For everything the AI does for this message. After that she says honestly that she can't.
        const deadline = Date.now() + ANSWER_WITHIN_MS;
        const { day: today, timezone, time: currentTime, coachName } = await getCoachDay(supabase, user.id, clientTimezone, now);
        // The server picks the chat. Whatever conversation the browser had open does not matter.
        const conversation = await getOrCreateDayConversation(supabase, user.id, today);
        const conversationId = conversation.id;

        let userMessageId: string | undefined;
        /** "Send again": the new answer takes the place of the one that no AI gave. */
        let replaces: string | null = null;
        if (message_id && UUID.test(message_id)) {
            const { data: earlier } = await supabase
                .from('coach_messages')
                .select('id, conversation_id, created_at')
                .eq('id', message_id)
                .eq('user_id', user.id)
                .maybeSingle();
            if (earlier) {
                // "Try again" after a timeout. If the first try did finish, hand over its reply
                // instead of doing the same thing twice.
                const reply = await findReply(supabase, user.id, earlier.id);
                if (reply?.unreachable) replaces = reply.message_id;
                else if (reply) return NextResponse.json({ success: true, conversation_id: earlier.conversation_id, day: today, ...reply });
                userMessageId = earlier.id;
            }
        }
        if (!userMessageId) {
            const saved = await saveCoachMessage(supabase, {
                ...(message_id && UUID.test(message_id) ? { id: message_id } : {}),
                conversation_id: conversationId,
                user_id: user.id,
                role: 'user',
                content: message,
            });
            userMessageId = saved?.id;
        }

        const { data: history, error: historyError } = await supabase
            .from('coach_messages')
            .select('id, role, content, created_at, intent, options, selected_option_id')
            .eq('conversation_id', conversationId)
            .order('created_at', { ascending: false })
            .limit(HISTORY_MESSAGES * 2);
        if (historyError) console.error('[Coach] History query failed:', historyError.message);
        // That no AI could be reached is not something she said about anything
        const conversationHistory = (history || [])
            .filter(m => m.id !== userMessageId && m.intent !== NO_AI_INTENT).slice(0, HISTORY_MESSAGES).reverse()
            .map(({ role, content, options, selected_option_id }, i, all) => ({
                role: role as 'user' | 'assistant',
                // What was on the buttons, so "the second one" means something
                content: i === all.length - 1 && options?.length && !selected_option_id
                    ? `${content} (offered: ${options.map((o: any) => o.title).join(' / ')})` : content as string,
            }));

        let coachContext: Promise<CoachContext> | null = null;
        const env: CoachEnv = {
            supabase, userId: user.id, conversation, today, coachName,
            calendarDate: nowInTimezone(timezone, now).date, time: currentTime,
            context: () => (coachContext ??= buildCoachContext(user.id, supabase, undefined, timezone)),
        };
        // Stop deletes the message. Whatever was asked for is then no longer wanted. Nor is it when nobody waits for it.
        const tooLate = () => Date.now() - startTime > NOBODY_WAITS_AFTER_MS;
        const stopped = async () => tooLate() || (!!userMessageId && !(await stillExists(supabase, userMessageId)));
        env.stopped = stopped;
        const stop = () => {
            console.log('[Coach] Stopped, or nobody waits any more; nothing was changed or saved');
            return NextResponse.json({ success: false, stopped: true, error: tooLate() ? 'That took too long. Try again.' : 'Stopped' }, { status: 409 });
        };

        /** Saves Donna's reply and what she waits for next. */
        const respond = async (outcome: Outcome, intent: string) => {
            if (!outcome.applied && !outcome.undoneToken && await stopped()) return stop();
            const options = outcome.options?.length ? await withOfferState(supabase, user.id, outcome.options) : null;
            if (replaces) await takeBackReply(supabase, user.id, replaces);
            const saved = await saveCoachMessage(supabase, {
                ...(userMessageId ? { id: replyIdOf(userMessageId) } : {}),
                conversation_id: conversationId, user_id: user.id, role: 'assistant',
                content: outcome.content, intent, mode: outcome.mode, options, applied: outcome.applied,
            });
            if (!saved && userMessageId && !outcome.applied) {
                // Another try was a moment earlier, and its answer is the one that counts
                const there = await findReply(supabase, user.id, userMessageId);
                if (there) return NextResponse.json({ success: true, conversation_id: conversationId, day: today, ...there });
            }
            const unreachable = intent === NO_AI_INTENT;
            // A question about the options leaves them open: "is tomorrow better?" So does an answer no AI could read.
            const stillOpen = !outcome.pending && !outcome.applied && !!pendingOf(conversation) && (unreachable || asksAboutOption(message));
            if (!stillOpen && (outcome.pending || pendingOf(conversation))) {
                await saveMetadata(supabase, user.id, conversation, {
                    pending: outcome.pending && { ...outcome.pending, message_id: options ? saved?.id ?? null : null },
                });
            }
            await touchConversation(supabase, user.id, conversationId);
            const latency = Date.now() - startTime;
            console.log(`[Coach] Message processed in ${latency}ms`);
            return NextResponse.json({
                success: true,
                conversation_id: conversationId,
                day: today,
                message_id: saved?.id ?? null,
                undo_token: outcome.applied?.undo_token ?? null,
                changed: !!outcome.applied || !!outcome.undoneToken,
                undone_token: outcome.undoneToken ?? null,
                unreachable,
                response: {
                    dialogue_response: outcome.content,
                    execution_mode: options ? 'PROPOSE_OPTIONS' : 'AUTO_EXECUTE',
                    proposed_options: options,
                    executed_ledger: null, // applied here; the browser must not apply it again
                    contextual_options: [],
                },
                meta: { latency_ms: latency },
            });
        };

        if (await stopped()) return stop();
        const handled = await handleMessage(env, message);
        if (handled) return respond(handled, 'request');

        const ctx = await env.context();
        ctx.changes_today = await getChangesToday(supabase, user.id, conversationId);
        ctx.deadline = deadline;
        const before = pendingOf(conversation);
        ctx.questions_left = Math.max(1, MAX_QUESTIONS - (before?.asked.length ?? 0));

        // What the calendar says by itself needs no AI: "what's left", "what's tomorrow like", "what's on my list"
        const known = withoutAI(message, ctx);
        if (known) return respond(say(known), 'question');

        let reading = await askAI(message, conversationHistory, ctx);
        if (reading && reading.ops.length > 1) {
            // One change finds its own place. Several together have to fit as they are, so she gets one more try.
            const { errors } = ConflictService.validateAIPatch(blocksIn(ctx), reading.ops);
            if (errors.length > 0) {
                console.warn('[Coach AI] Conflict detected. Trying once more:', logText(errors));
                reading = await askAI(message, conversationHistory, ctx,
                    `Your first answer can't be done: ${errors.join('; ')}. Fixed blocks stay where they are. Answer again without that.`) ?? reading;
            }
        }
        if (!reading) return respond(say(NO_AI), NO_AI_INTENT);
        if (await stopped()) return stop();

        // A question asked earlier counts, unless this is about something else
        const asksBack = conversationHistory.at(-1)?.role === 'assistant' && conversationHistory.at(-1)!.content.trim().endsWith('?');
        const answers = reading.answers || ((asksBack || !!before?.asked.includes('open')) && !NEW_REQUEST.test(message) && message.trim().split(/\s+/).length <= 6);
        const asked = answers && before && !before.suggestion ? before.asked : [];
        /** The user's own words about this request: only what is in them counts as asked for. */
        const said = saidAbout(message, conversationHistory, answers, asked.length);
        /** What "it" can be. */
        const about = POINTS_BACK.test(message) || answers ? [...conversationHistory.slice(-2).map(m => m.content)].join('\n') : '';

        /** "Should I skip gym then?" "Better to rest." "Yes" */
        const last = (role: string) => conversationHistory.filter(m => m.role === role).at(-1)?.content ?? '';
        // "ok" and "great" can also mean that they have heard it
        const agreed = JUST_YES.test(message.trim()) && !/^(?:ok|great|perfect)/i.test(message.trim()) && !before && conversationHistory.at(-1)?.role === 'assistant'
            ? agreedAdvice(last('user'), last('assistant')) : null;

        let outcome = await judge(env, reading, asked, said, about, agreed);
        if (!outcome) {
            // It asked again with no questions left. Once more, told so plainly.
            ctx.questions_left = 0;
            reading = await askAI(message, conversationHistory, ctx);
            if (await stopped()) return stop();
            if (!reading) return respond(say(NO_AI), NO_AI_INTENT);
            outcome = await judge(env, reading, asked, said, about, agreed)
                ?? say("I can't tell what you want changed, so I've left everything as it is.");
        }
        return respond(outcome, reading.kind);

    } catch (error) {
        // The chat shows `error`, so what went wrong stays in the log
        console.error('[Coach] Message error:', error);
        return NextResponse.json({ success: false, error: 'Something went wrong on my side. Try that again?' }, { status: 500 });
    }
}
