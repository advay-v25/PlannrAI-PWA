import { NextResponse } from 'next/server';
import { buildCoachContext } from '@/lib/coach/context-builder';
import { classifyIntent } from '@/lib/coach/intent-classifier';
import { generateCoachResponse } from '@/lib/coach/response-generator';
import { BlockResolution, resolveTargetBlock, resolveTargetDay } from '@/lib/coach/block-resolver';
import { secureApiRoute, SecureApiContext } from '@/lib/security/api-protection';
import { ConflictService } from '@/lib/scheduling/conflict-service';
import { getFirstName } from '@/lib/profile-name';
import { applyCoachPatch } from '@/lib/coach/apply-patch';
import { getChangesToday } from '@/lib/coach/changes-today';
import { getCoachDay, getOrCreateDayConversation } from '@/lib/coach/day-conversation';
import {
    findReply, saveCoachMessage, stillExists, touchConversation, type AppliedRecord, type ReplyMode,
} from '@/lib/coach/messages';
import { withOfferState } from '@/lib/coach/offers';
import { describeApplied } from '@/lib/coach/wording';

export const maxDuration = 60;

/** How much of today's chat the model sees */
const HISTORY_MESSAGES = 10;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

interface MessageRequest {
    message: string;
    message_id?: string; // Chosen by the browser, so Stop and "Try again" can name the message
    date?: string; // Client's ISO timestamp
    clientTimezone?: string; // Browser timezone (e.g. "Asia/Kolkata") — used as fallback if profile.timezone is null
}

export const POST = secureApiRoute(
    async (context: SecureApiContext, body: any) => {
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
        const { day: today, timezone, time: currentTime, inActiveWakeCycle } = await getCoachDay(supabase, user.id, clientTimezone, now);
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

        // OPTIMIZATION: Only build light context for intent classification
        const profileRes = await supabase.from('profiles').select('id, full_name, preferred_name, timezone').eq('id', user.id).single();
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
            timezone,
            missed_blocks: missedBlocksRes.count || 0,
        };

        const intentClassification = await classifyIntent(
            message,
            conversationHistory,
            lightContext
        );

        // ── Pre-flight block lookup for MOVE_BLOCK intents ───────────────────
        // When the user says "I missed my [BlockName] at [time] today/on [day]",
        // find the block server-side so the AI gets the exact ID and doesn't hallucinate.
        let blockResolution: BlockResolution<any> | null = null;
        if (intentClassification.primary_intent === 'move_block' || intentClassification.primary_intent === 'busy_at_time') {
            const day = resolveTargetDay(message, today);

            const { data: candidates } = await supabase
                .from('schedule_blocks')
                .select('id, title, context, date, start_time, end_time, status, block_type, goal_id')
                .eq('user_id', user.id)
                .in('date', day.searchDates)
                .order('date')
                .order('start_time');

            blockResolution = resolveTargetBlock(message, candidates || [], day);
            const trace = 'scores' in blockResolution && blockResolution.scores
                ? ` scores=${blockResolution.scores.map(s => `${s.block.id}:${s.score}`).join(',')}`
                : '';
            const chosen = 'block' in blockResolution ? ` block=${blockResolution.block.id}` : '';
            console.log(`[Coach] block resolution: ${blockResolution.kind} day=${day.targetDate}${chosen}${trace}`);
        }
        // Only a clear winner is pre-resolved; ambiguous and immutable targets get a question back.
        const preResolvedBlock = blockResolution?.kind === 'resolved' ? blockResolution.block : null;

        // Actually build the FULL coach context for the response generation
        const fullCoachContext = await buildCoachContext(user.id, supabase);
        fullCoachContext.changes_today = await getChangesToday(supabase, user.id, conversationId);
        (fullCoachContext as any).pre_resolved_block = preResolvedBlock;
        (fullCoachContext as any).block_resolution = blockResolution;
        fullCoachContext.current.exact_iso_timestamp = clientDate;
        fullCoachContext.current.exact_timezone = timezone;

        const currentSchedule = [...(fullCoachContext.schedule.today || []), ...(fullCoachContext.schedule.this_week || [])];
        
        let response = await generateCoachResponse(
            message,
            conversationHistory,
            fullCoachContext,
            supabase,
            null,
            intentClassification
        );

        // Internal LLM Retry Loop
        let retryCount = 0;
        let valid = false;
        
        while (!valid && retryCount < 2) {
            let conflictErrors: string[] = [];
            
            if (response.executed_ledger && response.executed_ledger.ops) {
                const val = ConflictService.validateAIPatch(currentSchedule as any, response.executed_ledger.ops);
                if (!val.valid) conflictErrors.push(...val.errors);
            }
            if (response.proposed_options) {
                for (const opt of response.proposed_options) {
                    if (opt.ledger && opt.ledger.ops) {
                        const val = ConflictService.validateAIPatch(currentSchedule as any, opt.ledger.ops);
                        if (!val.valid) conflictErrors.push(...val.errors);
                    }
                }
            }
            
            if (conflictErrors.length > 0) {
                retryCount++;
                console.warn(`[Coach AI] Conflict detected. Retrying... Errors:`, conflictErrors);
                
                const retryHistory = [...conversationHistory, {
                    role: 'user',
                    content: `SYSTEM REJECTION: Your last schedule patch contained overlaps or violated immutable blocks. Errors: ${conflictErrors.join('; ')}. Recalculate and output a new patch ensuring NO overlaps. Use a different time slot.`
                }];
                
                response = await generateCoachResponse(
                    message,
                    retryHistory,
                    fullCoachContext,
                    supabase,
                    null,
                    intentClassification
                );
            } else {
                valid = true;
            }
        }

        // Stop deletes the message. Whatever was asked for is then no longer wanted.
        if (userMessageId && !(await stillExists(supabase, userMessageId))) {
            console.log('[Coach] Stopped by the user; nothing was changed or saved');
            return NextResponse.json({ success: false, stopped: true, error: 'Stopped' }, { status: 409 });
        }

        let content: string = response.dialogue_response || (response as any).summary || '';
        let mode: ReplyMode;
        let applied: AppliedRecord | null = null;
        const options = response.proposed_options?.length
            ? await withOfferState(supabase, user.id, response.proposed_options)
            : null;

        if (options) {
            mode = 'propose';
        } else if (response.execution_mode === 'AUTO_EXECUTE' && response.executed_ledger?.ops?.length) {
            const result = await applyCoachPatch(user.id, { operations: response.executed_ledger.ops }, supabase);
            if (result.ok) {
                mode = 'executed';
                applied = { undo_token: result.undoToken, changes: result.changes };
                if (result.changes.length > 0) content = describeApplied(result.changes, today);
            } else {
                mode = 'acknowledge';
                content = result.reason === 'rejected'
                    ? "Something fixed is already there, so I haven't changed anything."
                    : 'Something went wrong on my side. Try that again?';
            }
        } else {
            mode = content.trim().endsWith('?') ? 'ask' : 'acknowledge';
        }

        const saved = await saveCoachMessage(supabase, {
            conversation_id: conversationId,
            user_id: user.id,
            role: 'assistant',
            content,
            intent: intentClassification.primary_intent,
            mode,
            options,
            applied,
        });
        await touchConversation(supabase, user.id, conversationId);

        const latency = Date.now() - startTime;
        console.log(`[Coach] Message processed in ${latency}ms`);

        return NextResponse.json({
            success: true,
            conversation_id: conversationId,
            day: today,
            message_id: saved?.id ?? null,
            undo_token: applied?.undo_token ?? null,
            // The ledger has been applied here; the browser must not apply it again
            response: {
                ...response,
                dialogue_response: content,
                proposed_options: options,
                executed_ledger: null,
            },
            meta: {
                latency_ms: latency,
            },
        });

    } catch (error) {
        console.error('[Coach] Message error:', error);
        
        let errorMessage = 'Failed to process message. Please try again.';
        let errorDetails = undefined;
        
        if (error instanceof Error) {
            errorMessage = error.message;
            errorDetails = error.stack;
            console.error('[Coach] Stack trace:', error.stack);
        } else {
            console.error('[Coach] Unknown error object:', JSON.stringify(error, null, 2));
        }

        return NextResponse.json({
            success: false,
            error: errorMessage,
            details: errorDetails
        }, { status: 500 });
    }
}, { requireAuth: true, rateLimit: 'aiCoach', auditAction: 'coach_message' });
