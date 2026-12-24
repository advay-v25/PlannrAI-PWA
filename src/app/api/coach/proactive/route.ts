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
        const pendingGoal = bioData.pending_goal_update || 'your settings';

        // Generate a proactive suggestion based on schedule state
        let suggestion = null;
        const isDayOne = !!profile?.created_at && nowInTimezone(timezone, new Date(profile.created_at)).date === today;

        if (needsRescheduling) {
            suggestion = {
                id: 'settings-sync-needed',
                dismiss_uid: `settings-sync-${today}`,
                trigger_type: 'settings_updated',
                title: 'Schedule Synchronization Required',
                message: `I noticed you updated ${pendingGoal}. Should I re-optimize your calendar to fit the new anchors in?`,
                action_label: 'Sync Calendar',
                query: `I just updated ${pendingGoal}. Please re-optimize my week to fit the new anchors properly.`,
                priority: 'high',
            };
            
            // Note: Flag is now cleared only upon user action (dismiss/apply)

        } else if (missedBlocks.length >= 3 && !isDayOne) {
            suggestion = {
                id: 'missed-blocks',
                dismiss_uid: `missed-${today}`,
                trigger_type: 'missed_blocks',
                title: `${missedBlocks.length} blocks missed today`,
                message: `You've missed ${missedBlocks.length} scheduled blocks today. Want me to help you adapt the rest of your day?`,
                action_label: 'Adjust Day',
                query: `I missed ${missedBlocks.length} blocks today. Help me adapt the rest of my day.`,
                priority: 'high',
            };
        } else if (blocks.length === 0 && currentTime >= '08:00') {
            suggestion = {
                id: 'no-schedule',
                dismiss_uid: `empty-${today}`,
                trigger_type: 'empty_day',
                title: 'No schedule for today',
                message: 'Your day is unplanned. Want me to build a schedule based on your goals?',
                action_label: 'Plan Today',
                query: 'Plan my day based on my goals and energy.',
                priority: 'medium',
            };
        } else if (completedBlocks.length > 0 && completedBlocks.length === work.length) {
            suggestion = {
                id: 'all-done',
                dismiss_uid: `done-${today}`,
                trigger_type: 'all_complete',
                title: 'You\'ve completed everything!',
                message: 'You\'ve finished all your planned blocks. Want to add something productive to the rest of your day?',
                action_label: 'Add More',
                query: 'I finished everything. What productive things can I add to the rest of my day?',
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
