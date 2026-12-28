import { secureApiRoute, apiSuccess } from '@/lib/security/api-protection';
import { getUserTimezone, nowInTimezone } from '@/lib/timezone';

export const GET = secureApiRoute(
    async (context) => {
        const { supabase, userId } = context;
        try {
            // Check proactive trigger: look at today's schedule for anomalies
            const { data: profile, error: profileError } = await supabase
                .from('profiles').select('bio_data, created_at, timezone').eq('id', userId).single();
            if (profileError) console.error('[Coach Proactive] Profile query failed:', profileError.message);
            const timezone = getUserTimezone(profile?.timezone);
            const { date: today, time: currentTime } = nowInTimezone(timezone);

        const { data: todayBlocks } = await supabase
            .from('schedule_blocks')
            .select('id, title, status, start_time, end_time, block_type')
            .eq('user_id', userId)
            .eq('date', today);

        const blocks = todayBlocks || [];
        // Sleep, meals and commitments cannot be marked done, so they are neither
        // missed nor finished.
        const work = blocks.filter((b: any) => b.block_type === 'goal');
        const missedBlocks = work.filter((b: any) =>
            b.status === 'planned'
            && b.end_time > b.start_time // one that runs past midnight is not over yet
            && b.end_time.slice(0, 5) <= currentTime);

        const completedBlocks = work.filter((b: any) => b.status === 'done');

        // Check for needs_rescheduling flag in profile bio_data
        const bioData = (profile?.bio_data as any) || {};
        const needsRescheduling = bioData.needs_rescheduling === true;

        // Generate a proactive suggestion based on schedule state
        let suggestion = null;
        const isDayOne = !!profile?.created_at && nowInTimezone(timezone, new Date(profile.created_at)).date === today;

        if (needsRescheduling) {
            suggestion = {
                id: 'settings-sync-needed',
                dismiss_uid: `settings-sync-${today}`,
                trigger_type: 'settings_updated',
                title: 'You changed your settings',
                message: 'You changed your settings. Want me to redo your week?',
                action_label: 'Redo my week',
                query: 'Redo my week.',
                priority: 'high',
            };
            
            // Note: Flag is now cleared only upon user action (dismiss/apply)

        } else if (missedBlocks.length >= 3 && !isDayOne) {
            suggestion = {
                id: 'missed-blocks',
                dismiss_uid: `missed-${today}`,
                trigger_type: 'missed_blocks',
                title: `${missedBlocks.length} things missed today`,
                message: `You've missed ${missedBlocks.length} things today. Want me to redo the rest of your day?`,
                action_label: 'Redo my day',
                query: `I missed ${missedBlocks.length} things. Redo the rest of today.`,
                priority: 'high',
            };
        } else if (blocks.length === 0 && currentTime >= '08:00') {
            suggestion = {
                id: 'no-schedule',
                dismiss_uid: `empty-${today}`,
                trigger_type: 'empty_day',
                title: 'Nothing planned today',
                message: "There's nothing planned today. Want me to plan it around your goals?",
                action_label: 'Plan my day',
                query: 'Plan my day around my goals.',
                priority: 'medium',
            };
        } else if (completedBlocks.length > 0 && completedBlocks.length === work.length) {
            suggestion = {
                id: 'all-done',
                dismiss_uid: `done-${today}`,
                trigger_type: 'all_complete',
                title: "That's everything done",
                message: "That's everything done for today. Want something else to do?",
                action_label: 'Give me something',
                query: "I've finished everything today. What else could I do?",
                priority: 'low',
            };
        }

        if (!suggestion) {
            return apiSuccess({
                has_suggestion: false,
            });
        }

        const dismissed = bioData.dismissed_suggestions || [];
        if (suggestion.dismiss_uid && dismissed.includes(suggestion.dismiss_uid)) {
            return apiSuccess({
                has_suggestion: false,
            });
        }

        return apiSuccess({
            has_suggestion: true,
            suggestion,
        });

    } catch (error) {
        console.error('[Coach Proactive] Error:', error);
        // Always return success with no suggestion on error — never 500 to the user
        return apiSuccess({
            has_suggestion: false,
        });
    }
}, { requireAuth: true, rateLimit: 'aiCoach' });
