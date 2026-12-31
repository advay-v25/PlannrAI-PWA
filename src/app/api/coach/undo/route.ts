import { NextResponse } from 'next/server';
import { secureApiRoute } from '@/lib/security/api-protection';
import { getCoachDay } from '@/lib/coach/day-conversation';
import { topicUndone } from '@/lib/coach/topic';
import { undoCoachChange } from '@/lib/coach/undo';

export const POST = secureApiRoute(
    async (context, body: any) => {
        try {
            const { user, supabase } = context;
            const { undo_token, clientTimezone } = body;
            if (!undo_token) {
                return NextResponse.json({ success: false, error: 'undo_token is required' }, { status: 400 });
            }

            const { day } = await getCoachDay(supabase, user.id, clientTimezone);
            const result = await undoCoachChange(supabase, user.id, undo_token, day);
            if (!result.ok) {
                return NextResponse.json({ success: false, error: result.say }, { status: result.conflict ? 409 : 500 });
            }
            if (result.reply && result.about.length > 0) await topicUndone(supabase, user.id, result.conversationId!, result.about);
            return NextResponse.json({ success: true, message: result.say, reply: result.reply });
        } catch (error) {
            console.error('[Coach Undo] Error:', error);
            return NextResponse.json({ success: false, error: 'Failed to undo changes' }, { status: 500 });
        }
    },
    { requireAuth: true, requireCsrf: true, rateLimit: 'aiCoach' }
);
