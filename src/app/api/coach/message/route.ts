import { NextResponse } from 'next/server';
import { buildCoachContext, type CoachContext } from '@/lib/coach/context-builder';
import { classifyIntent } from '@/lib/coach/intent-classifier';
import { generateCoachResponse } from '@/lib/coach/response-generator';
import { secureApiRoute, SecureApiContext } from '@/lib/security/api-protection';
import { ConflictService } from '@/lib/scheduling/conflict-service';
import { asksAboutOption } from '@/lib/coach/understand';
import { getCoachName } from '@/lib/coach/coach-name';
import { getFirstName } from '@/lib/profile-name';
import { getChangesToday } from '@/lib/coach/changes-today';
import { getCoachDay, getOrCreateDayConversation } from '@/lib/coach/day-conversation';
import { findReply, saveCoachMessage, stillExists, touchConversation } from '@/lib/coach/messages';
import { withOfferState } from '@/lib/coach/offers';
import { judge } from '@/lib/coach/judge';
import { NO_AI, NO_AI_INTENT } from '@/lib/coach/no-ai';
import { MAX_QUESTIONS } from '@/lib/coach/next-step';
import { pendingOf, saveMetadata } from '@/lib/coach/pending';
import { handleMessage, say, type CoachEnv, type Outcome } from '@/lib/coach/requests';
import { nowInTimezone } from '@/lib/timezone';

export const maxDuration = 60;

const ANSWER_WITHIN_MS = 25_000;

/** How much of today's chat the model sees */
const HISTORY_MESSAGES = 10;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

interface MessageRequest {
    message: string;
    message_id?: string; // Chosen by the browser, so Stop and "Try again" can name the message
    date?: string; // Client's ISO timestamp
    clientTimezone?: string; // Browser timezone (e.g. "Asia/Kolkata") — used as fallback if profile.timezone is null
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
}, { requireAuth: true, rateLimit: 'aiCoach', auditAction: 'coach_message' });

async function reply(context: SecureApiContext, body: any): Promise<NextResponse> {
        const startTime = Date.now();

        try {
            const { user, supabase } = context;
            const { message, message_id, clientTimezone, date: clientDate } = body as MessageRequest;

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
        const { day: today, timezone, time: currentTime, inActiveWakeCycle, coachName } = await getCoachDay(supabase, user.id, clientTimezone, now);
        // The server picks the chat. Whatever conversation the browser had open does not matter.
        const conversation = await getOrCreateDayConversation(supabase, user.id, today);
        const conversationId = conversation.id;

        let userMessageId: string | undefined;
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
                const reply = await findReply(supabase, user.id, earlier);
                if (reply) return NextResponse.json({ success: true, conversation_id: earlier.conversation_id, day: today, ...reply });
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
            .select('id, role, content, created_at')
            .eq('conversation_id', conversationId)
            .order('created_at', { ascending: false })
            .limit(HISTORY_MESSAGES + 1);
        if (historyError) console.error('[Coach] History query failed:', historyError.message);
        const conversationHistory = (history || []).filter(m => m.id !== userMessageId).slice(0, HISTORY_MESSAGES).reverse()
            .map(({ role, content }) => ({ role, content }));

        let coachContext: Promise<CoachContext> | null = null;
        const env: CoachEnv = {
            supabase, userId: user.id, conversation, today, coachName,
            calendarDate: nowInTimezone(timezone, now).date, time: currentTime,
            context: () => (coachContext ??= buildCoachContext(user.id, supabase, undefined, timezone)),
        };
        // Stop deletes the message. Whatever was asked for is then no longer wanted.
        const stopped = async () => !!userMessageId && !(await stillExists(supabase, userMessageId));
        env.stopped = stopped;
        const stop = () => {
            console.log('[Coach] Stopped by the user; nothing was changed or saved');
            return NextResponse.json({ success: false, stopped: true, error: 'Stopped' }, { status: 409 });
        };

        /** Saves Donna's reply and what she waits for next. */
        const respond = async (outcome: Outcome, intent: string, contextual: string[] = []) => {
            if (!outcome.applied && !outcome.undoneToken && await stopped()) return stop();
            const options = outcome.options?.length ? await withOfferState(supabase, user.id, outcome.options) : null;
            const saved = await saveCoachMessage(supabase, {
                conversation_id: conversationId, user_id: user.id, role: 'assistant',
                content: outcome.content, intent, mode: outcome.mode, options, applied: outcome.applied,
            });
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
                    contextual_options: contextual,
                },
                meta: { latency_ms: latency },
            });
        };

        if (await stopped()) return stop();
        const handled = await handleMessage(env, message);
        if (handled) return respond(handled, 'request');

        // OPTIMIZATION: Only build light context for intent classification
        const profileRes = await supabase.from('profiles').select('id, full_name, preferred_name, timezone, bio_data').eq('id', user.id).single();
        if (profileRes.error) console.error('[Coach] Profile query failed:', profileRes.error.message);
        const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });

        const [goalsRes, todayBlocksRes, energyRes, missedBlocksRes] = await Promise.all([
            supabase.from('goals').select('title').eq('user_id', user.id).eq('status', 'active'),
            supabase.from('schedule_blocks').select('title, context, start_time, end_time, status').eq('user_id', user.id).eq('date', today),
            supabase.from('energy_checkins').select('energy_level').eq('user_id', user.id).order('checked_in_at', { ascending: false }).limit(1).maybeSingle(),
            supabase.from('schedule_blocks').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('status', 'missed').gte('date', dateFormatter.format(new Date(now.getTime() - 24 * 60 * 60 * 1000))),
        ]);

        const lightContext = {
            current_time: currentTime,
            current_date: today,
            exact_iso_timestamp: clientDate,
            in_active_wake_cycle: inActiveWakeCycle,
            today_blocks: todayBlocksRes.data || [],
            goals: goalsRes.data || [],
            recent_energy: energyRes.data?.energy_level,
            user_id: user.id,
            first_name: getFirstName(profileRes.data),
            coach_name: getCoachName(profileRes.data),
            timezone,
            missed_blocks: missedBlocksRes.count || 0,
            deadline,
        };

        const intentClassification = await classifyIntent(
            message,
            conversationHistory,
            lightContext
        );

        const intent = intentClassification.primary_intent as string;
        // A question the model asked earlier counts, unless this is about something else
        const before = pendingOf(conversation);
        const sameRequest = !!before && !before.request && !before.suggestion
            && (before.intent === intent || message.trim().split(/\s+/).length <= 6);
        const asked = sameRequest ? before.asked : [];
        /** The user's own words about this request: only what is in them counts as asked for. */
        const said = sameRequest
            ? [...conversationHistory.filter(m => m.role === 'user').slice(-asked.length).map(m => m.content), message].join('\n')
            : message;

        const fullCoachContext = await env.context();
        fullCoachContext.changes_today = await getChangesToday(supabase, user.id, conversationId);
        fullCoachContext.current.exact_iso_timestamp = clientDate;
        fullCoachContext.current.exact_timezone = timezone;
        fullCoachContext.questions_left = MAX_QUESTIONS - asked.length;
        fullCoachContext.deadline = deadline;
        const currentSchedule = [...(fullCoachContext.schedule.today || []), ...(fullCoachContext.schedule.this_week || [])];

        const generate = async () => {
            let extra: Array<{ role: string; content: string }> = [];
            let first: Awaited<ReturnType<typeof generateCoachResponse>> | null = null;
            for (let attempt = 0; ; attempt++) {
                const reply = await generateCoachResponse(
                    message, [...conversationHistory, ...extra], fullCoachContext, supabase, null, intentClassification);
                const ledgers = [reply.executed_ledger, ...(reply.proposed_options || []).map(o => o.ledger)];
                const errors = ledgers.flatMap(l => (l?.ops
                    ? ConflictService.validateAIPatch(currentSchedule as any, l.ops).errors : []));
                // No AI for the second try: the first answer is still there, and it is checked again before it is done
                if (reply.ai_unreachable && first) return first;
                if (errors.length === 0 || attempt === 1) return reply;
                first = reply;
                console.warn('[Coach AI] Conflict detected. Retrying... Errors:', errors);
                extra = [{
                    role: 'user',
                    content: `SYSTEM REJECTION: Your last schedule patch contained overlaps or violated immutable blocks. Errors: ${errors.join('; ')}. Recalculate and output a new patch ensuring NO overlaps. Use a different time slot.`,
                }];
            }
        };

        let response = await generate();
        if (await stopped()) return stop();
        if (response.ai_unreachable) return respond(say(NO_AI), NO_AI_INTENT);
        let outcome = await judge(env, response, message, intent, asked, said);
        if (!outcome) {
            // It asked again with no questions left. Once more, told so plainly.
            fullCoachContext.questions_left = 0;
            response = await generate();
            if (await stopped()) return stop();
            if (response.ai_unreachable) return respond(say(NO_AI), NO_AI_INTENT);
            outcome = await judge(env, response, message, intent, asked, said)
                ?? say("I can't tell what you want changed, so I've left everything as it is.");
        }
        return respond(outcome, intent, response.contextual_options);

    } catch (error) {
        // The chat shows `error`, so what went wrong stays in the log
        console.error('[Coach] Message error:', error);
        return NextResponse.json({ success: false, error: 'Something went wrong on my side. Try that again?' }, { status: 500 });
    }
}
