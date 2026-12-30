import { secureApiRoute, apiError } from '@/lib/security/api-protection';
import { NextResponse } from 'next/server';

const PAGE = 1000;
/** No such table or column in this database: there is nothing of the user in it. */
const NOT_HERE = ['42P01', '42703', 'PGRST205', 'PGRST204'];
/** The other tables with something the user wrote, did or was told. */
const OTHER_TABLES = [
    'daily_logs', 'block_logs', 'block_completions', 'user_context', 'brain_dumps', 'brain_dump_entries', 'brain_dump_extractions',
    'inbox_items', 'intervention_logs', 'behavior_patterns', 'streaks', 'daily_stats', 'coach_learned_preferences', 'coach_conversation_summaries',
];

export const GET = secureApiRoute(
    async (context) => {
        const { userId, supabase } = context;

        const missing: string[] = [];
        // The database hands out at most 1000 rows at a time
        const safeQuery = async (table: string) => {
            const rows: any[] = [];
            for (let from = 0; ; from += PAGE) {
                const read = () => supabase.from(table).select('*').eq('user_id', userId);
                let { data, error } = await read().order('id').range(from, from + PAGE - 1);
                // A table with one row for each user has no id to sort by
                if (error?.code === '42703') ({ data, error } = await read());
                if (error && NOT_HERE.includes(error.code)) return rows;
                if (error) {
                    console.error(`[Export] Could not read ${table}: ${error.message}`);
                    missing.push(table);
                    return rows;
                }
                rows.push(...(data || []));
                if ((data || []).length < PAGE) return rows;
            }
        };
        const one = async (table: string, key: string) => {
            const { data, error } = await supabase.from(table).select('*').eq(key, userId).maybeSingle();
            if (error && !NOT_HERE.includes(error.code)) {
                console.error(`[Export] Could not read ${table}: ${error.message}`);
                missing.push(table);
            }
            return data;
        };

        const [
            profile,
            profilePreferences,
            goals,
            scheduleBlocks,
            commitments,
            habitStacks,
            habitLogs,
            todoLists,
            todos,
            userState,
            coachConversations,
            coachMessages,
            memoryFacts,
            coachLearnings,
            weeklyReviews,
            energyCheckins,
            behaviorEvents,
            milestones,
            personalRules,
        ] = await Promise.all([
            one('profiles', 'id'),
            one('profile_preferences', 'user_id'),
            safeQuery('goals'),
            safeQuery('schedule_blocks'),
            safeQuery('commitments'),
            safeQuery('habit_stacks'),
            safeQuery('habit_logs'),
            safeQuery('todo_lists'),
            safeQuery('todos'),
            one('user_states', 'user_id'),
            // AI conversations, messages, and learned memory — previously omitted
            // despite the "Download all your data" promise in Settings, and
            // despite the privacy policy stating this content isn't retained.
            safeQuery('coach_conversations'),
            safeQuery('coach_messages'),
            safeQuery('memory_facts'),
            safeQuery('coach_learnings'),
            safeQuery('weekly_reviews'),
            safeQuery('energy_checkins'),
            safeQuery('behavior_events'),
            safeQuery('milestones'),
            safeQuery('personal_rules'),
        ]);
        const others = Object.fromEntries(await Promise.all(OTHER_TABLES.map(async table => [table, await safeQuery(table)])));
        // A copy with holes in it looks like a whole one
        if (missing.length > 0) return apiError('Your data could not be read completely. Please try again.', 500);

        const exportData = {
            exported_at: new Date().toISOString(),
            user_id: userId,
            schema_note: 'This export includes every personal-data table linked to your account. Contact support if you believe something is missing.',
            profile: profile || null,
            profile_preferences: profilePreferences || null,
            user_state: userState || null,
            goals,
            schedule_blocks: scheduleBlocks,
            commitments,
            habit_stacks: habitStacks,
            habit_logs: habitLogs,
            todo_lists: todoLists,
            todos,
            coach_conversations: coachConversations,
            coach_messages: coachMessages,
            memory_facts: memoryFacts,
            coach_learnings: coachLearnings,
            weekly_reviews: weeklyReviews,
            energy_checkins: energyCheckins,
            behavior_events: behaviorEvents,
            milestones,
            personal_rules: personalRules,
            ...others,
        };

        const jsonString = JSON.stringify(exportData, null, 2);

        return new NextResponse(jsonString, {
            headers: {
                'Content-Type': 'application/json',
                'Content-Disposition': `attachment; filename="plannrai-export-${new Date().toISOString().split('T')[0]}.json"`,
            },
        });
    },
    { requireAuth: true, auditAction: 'data_export' }
);
