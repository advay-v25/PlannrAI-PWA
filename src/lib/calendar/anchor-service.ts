import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, format, parseISO, startOfDay, isSameDay, getDay } from 'date-fns';
import { v4 as uuidv4 } from 'uuid';
import { getCommitmentTravel } from './travel';

/** Anchor block meta: travel rides alongside so block times stay untouched. */
function anchorMeta(commitment: any) {
    const { before, after } = getCommitmentTravel(commitment);
    return { original_anchor_title: commitment.title, travel_before: before, travel_after: after };
}

export class AnchorService {
    /**
     * Materialize an anchor (commitment) into schedule_blocks for a given date range.
     * Use this when creating an anchor or when the week is generated.
     */
    static async materialize(
        userId: string,
        commitment: any,
        startDate: Date,
        endDate: Date,
        supabase: SupabaseClient
    ) {
        // 1. Identify valid dates in range matching days_of_week
        const validDates: Date[] = [];
        let curr = startOfDay(startDate);
        const end = startOfDay(endDate);

        while (curr <= end) {
            // Monday = 1 ... Sunday = 0 in JS getDay()
            // In PlannrAI, let's assume standard JS getDay() 0=Sun, 1=Mon
            // Check if commitment.days_of_week includes this day
            // commitment.days_of_week is typically [1, 3, 5] for Mon,Wed,Fri
            const day = getDay(curr);
            if (commitment.days_of_week.includes(day)) {
                validDates.push(new Date(curr));
            }
            curr = addDays(curr, 1);
        }

        if (validDates.length === 0) return;

        // 2. What is there already. A day marked done or missed keeps its block and its mark
        const { data: existing, error: readError } = await supabase
            .from('schedule_blocks')
            .select('id, date, status')
            .eq('user_id', userId)
            .eq('commitment_id', commitment.id)
            .gte('date', format(startDate, 'yyyy-MM-dd'))
            .lte('date', format(endDate, 'yyyy-MM-dd'));
        if (readError) throw readError;
        const isMarked = (b: { status: string | null }) => !!b.status && b.status !== 'planned';
        const marked = new Set((existing || []).filter(isMarked).map(b => b.date));

        const blocks = validDates.map(date => format(date, 'yyyy-MM-dd')).filter(date => !marked.has(date)).map(date => ({
            user_id: userId,
            date,
            start_time: commitment.start_time,
            end_time: commitment.end_time,
            title: commitment.title,
            block_type: 'anchor',
            status: 'planned',
            is_fixed: true,
            is_locked: true,
            commitment_id: commitment.id,
            source: 'anchor',
            meta: anchorMeta(commitment)
        }));

        // 3. New ones first, so a failed insert leaves the old ones in place
        if (blocks.length > 0) {
            const { error } = await supabase.from('schedule_blocks').insert(blocks);
            if (error) {
                console.error("AnchorService.materialize error", error);
                throw error;
            }
        }

        const replaced = (existing || []).filter(b => !isMarked(b)).map(b => b.id);
        if (replaced.length > 0) {
            const { error } = await supabase.from('schedule_blocks').delete().eq('user_id', userId).in('id', replaced);
            if (error) throw error;
        }
    }

    /**
     * Expand anchors for a given range without inserting them into DB.
     * Useful for looking ahead or planning without side effects.
     */
    static async expandAnchors(
        userId: string,
        startDate: Date,
        days: number,
        commitments: any[]
    ) {
        const expanded: any[] = [];
        const start = startOfDay(startDate);
        const end = addDays(start, days);

        for (const comm of commitments) {
            let curr = new Date(start);
            while (curr < end) {
                const day = getDay(curr);
                if (comm.days_of_week && comm.days_of_week.includes(day)) {
                    expanded.push({
                        user_id: userId,
                        date: format(curr, 'yyyy-MM-dd'),
                        start_time: comm.start_time,
                        end_time: comm.end_time,
                        title: comm.title,
                        block_type: 'anchor',
                        status: 'planned',
                        is_fixed: true,
                        is_locked: true,
                        commitment_id: comm.id,
                        source: 'anchor',
                        meta: anchorMeta(comm)
                    });
                }
                curr = addDays(curr, 1);
            }
        }
        return expanded;
    }
}
