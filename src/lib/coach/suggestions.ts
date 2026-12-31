import { shiftDate } from './block-resolver';
import { partOf, type DayPart } from './destination';
import type { AppliedRecord } from './messages';
import { saveMetadata, type Pending } from './pending';
import { act, type CoachEnv, type Outcome } from './act';
import type { ChangeRecord } from './wording';

/** How often something has to happen before it is worth raising. */
const PATTERN = 3;
const LOOK_BACK_DAYS = 14;
const ORDINAL = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

type Offer = NonNullable<Pending['suggestion']>;

/**
 * One idea, after the task is done, when the calendar shows a real pattern: the
 * same goal keeps being moved out of the same part of the day into another.
 * At most one a day, and not the same one again for a week.
 */
export async function suggestImprovement(
    env: CoachEnv, block: any, changes: ChangeRecord[]
): Promise<{ say: string; offer: Offer } | null> {
    try {
        const change = changes[0];
        if (!block.goal_id || changes.length !== 1 || !change.from || !change.to) return null;
        const part = partOf(change.from.start);
        if (partOf(change.to.start) === part || env.conversation.metadata.suggested) return null;

        const { data: chats } = await env.supabase
            .from('coach_conversations').select('id, metadata').eq('user_id', env.userId)
            .gte('created_at', new Date(Date.parse(`${env.today}T00:00:00Z`) - LOOK_BACK_DAYS * 86400000).toISOString());
        const weekAgo = shiftDate(env.today, -7);
        if ((chats || []).some((c: any) => c.metadata?.suggested === block.goal_id && c.metadata.day > weekAgo)) return null;

        const { data: messages } = await env.supabase
            .from('coach_messages').select('patch_applied').eq('user_id', env.userId)
            .in('conversation_id', (chats || []).map((c: any) => c.id)).eq('mode', 'executed');
        const moves = [change, ...(messages || [])
            .map((m: any) => m.patch_applied as AppliedRecord | null)
            .filter((a): a is AppliedRecord => !!a && !a.undone)
            .flatMap(a => a.changes || [])
            .filter(c => c.kind === 'moved' && c.title === change.title && c.from && c.to)]
            .filter(c => partOf(c.from!.start) === part && partOf(c.to!.start) !== part);
        // The same day moved twice is one occasion
        const occasions = [...new Map(moves.map(m => [m.from!.date, m])).values()];
        if (occasions.length < PATTERN) return null;

        const counts = occasions.reduce<Partial<Record<DayPart, number>>>((n, m) => {
            const to = partOf(m.to!.start);
            return { ...n, [to]: (n[to] || 0) + 1 };
        }, {});
        const [favourite, times] = Object.entries(counts).sort((a, b) => b[1]! - a[1]!)[0] as [DayPart, number];
        if (times <= occasions.length / 2) return null;

        // Remembered whether or not it is answered: ignoring it counts as no
        await saveMetadata(env.supabase, env.userId, env.conversation, { suggested: block.goal_id });
        const nth = ORDINAL[occasions.length] ?? `${occasions.length}th`;
        return {
            say: `That's the ${nth} ${part} ${change.title} you've moved. Want it in the ${favourite}s from now on?`,
            offer: { goal_id: block.goal_id, title: change.title, part: favourite },
        };
    } catch (e: any) {
        console.error('[Coach] Could not look for a pattern:', e.message);
        return null; // the move is done; an idea is not worth failing it for
    }
}

export async function takeSuggestion(env: CoachEnv, { goal_id, title, part }: Offer): Promise<Outcome> {
    return act(env, [{ type: 'update_goal', goal_id, changes: { preferred_windows: { time_of_day: part } } }],
        { wording: `Done. I'll put ${title} in the ${part}s when I next plan your week.` });
}
