import { NextResponse } from 'next/server';
import { applyCoachPatch } from '@/lib/coach/apply-patch';
import { getCoachDay } from '@/lib/coach/day-conversation';
import { claimOption, recordChoice, releaseOption, saveCoachMessage } from '@/lib/coach/messages';
import { answeredByTap, askedAgain } from '@/lib/coach/pending';
import { lockedQuestion } from '@/lib/coach/locked-question';
import { checkOffer, withOfferState } from '@/lib/coach/offers';
import { secondOne } from '@/lib/coach/second-one';
import { secureApiRoute } from '@/lib/security/api-protection';
import { nowInTimezone } from '@/lib/timezone';

export const maxDuration = 60;

interface ApplyRequest {
    /** The message that offered the option. Every reply numbers its options from opt_1, so the id alone is not enough. */
    message_id: string;
    option_id: string;
    clientTimezone?: string;
}

const refuse = (error: string, status: number, extra: Record<string, unknown> = {}) =>
    NextResponse.json({ success: false, error, ...extra }, { status });

export const POST = secureApiRoute(
    async (context, body: any) => {
        try {
            const { user, supabase } = context;
            const { message_id, option_id, clientTimezone } = body as ApplyRequest;
            if (!message_id || !option_id) return refuse('Missing required fields (message_id, option_id)', 400);

            const { data: message, error } = await supabase
                .from('coach_messages')
                .select('id, conversation_id, options, selected_option_id, created_at')
                .eq('id', message_id)
                .eq('user_id', user.id)
                .maybeSingle();
            if (error) console.error('[Coach Apply] Message query failed:', error.message);
            // The saved option, not one sent by the browser, is what gets applied
            const option = (message?.options as any[] | null)?.find(o => o.id === option_id);
            if (!message || !option?.ledger?.ops?.length) return refuse("I can't find that option any more. Ask me again.", 404);

            const now = await getCoachDay(supabase, user.id, clientTimezone);
            const offer = await checkOffer(supabase, user.id, message, option, {
                today: now.day, date: nowInTimezone(now.timezone).date, time: now.time,
            });
            if (!offer.ok) {
                if (offer.reason !== 'taken') return refuse(offer.say, 409, { reason: offer.reason });
                const options = offer.option ? await withOfferState(supabase, user.id, [offer.option]) : null;
                const reply = await saveCoachMessage(supabase, {
                    conversation_id: message.conversation_id, user_id: user.id, role: 'assistant',
                    content: offer.say, mode: options ? 'propose' : 'acknowledge', options,
                });
                await askedAgain(supabase, user.id, message, options ? reply?.id ?? null : null);
                return NextResponse.json({ success: false, reason: 'taken', error: offer.say, reply });
            }

            // Claimed before anything changes: two taps at once would apply it twice
            if (!(await claimOption(supabase, user.id, message.id, option_id))) {
                return refuse("You've already picked one of those.", 409, { reason: 'used' });
            }
            const result = await applyCoachPatch(user.id, { operations: option.ledger.ops, may_move: option.ledger.may_move }, supabase);
            if (!result.ok && result.reason === 'locked') {
                // Nothing was changed. One question first, about what is locked
                await releaseOption(supabase, user.id, message.id, option_id);
                const { say, option: yes } = lockedQuestion(option.ledger.ops, { pushed: result.locked }, now.day, option.ledger.may_move);
                const options = yes && await withOfferState(supabase, user.id, [{ ...yes, ...(option.first ? { first: option.first } : {}) }]);
                const reply = await saveCoachMessage(supabase, {
                    conversation_id: message.conversation_id, user_id: user.id, role: 'assistant',
                    content: say, mode: options ? 'propose' : 'acknowledge', options,
                });
                await askedAgain(supabase, user.id, message, options ? reply?.id ?? null : null, 'confirm');
                return NextResponse.json({ success: false, reason: 'locked', error: say, reply });
            }
            if (!result.ok) {
                // After half of it went through, picking it again would do that half twice
                if (result.reason !== 'partial') await releaseOption(supabase, user.id, message.id, option_id);
                return refuse(
                    result.reason === 'partial' ? 'Only part of that went through. Have a look at your calendar.' : result.reason === 'rejected' ? 'Something fixed is already at that time.' : 'That change did not go through.',
                    result.reason === 'rejected' ? 422 : 409, { details: result.errors });
            }

            const second = option.first && secondOne(option.first, result.changes);
            const reply = await recordChoice(supabase, {
                options: second ? await withOfferState(supabase, user.id, second) : null,
                userId: user.id, message, optionId: option_id, label: option.title,
                undoToken: result.undoToken, changes: result.changes, today: now.day, note: result.note,
            });
            await answeredByTap(supabase, user.id, message);
            return NextResponse.json({
                success: true,
                partial: result.errors.length > 0,
                undo_token: result.undoToken,
                applied_operations: result.applied,
                errors: result.errors,
                reply,
            });
        } catch (error) {
            console.error('[Coach Apply] Error:', error);
            return refuse('Failed to apply changes', 500);
        }
    },
    { requireAuth: true, requireCsrf: true, rateLimit: 'aiCoach' }
);
