/** Prompt 113: "today" is the day where the user lives, and not the one of the server or of London. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({ ...jest.requireActual('@/lib/api/envelope'), secureApiRoute: (h: unknown) => h }));
let supabase: ReturnType<typeof fakeSupabase>;
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));
const prompts: string[] = [];
jest.mock('@/lib/ai/models', () => ({ ...jest.requireActual('@/lib/ai/models'), hasAnyKey: () => true }));
jest.mock('@/lib/ai/unified-client', () => ({ callAI: async (q: { prompt: string }) => { prompts.push(q.prompt); return { success: false }; } }));
const said: string[] = [];
jest.mock('@/lib/services/memory-service', () => ({ MemoryService: {
    getLatestConversation: async () => ({ id: 'c1' }), addCoachMessage: async (_u: string, _c: string, _r: string, text: string) => { said.push(text); },
} }));

import { ContextService } from '@/lib/ai/context-service';
import { PatchService } from '@/lib/services/patch-service';
import { ReactiveGoalService } from '@/lib/services/reactive-goal-service';
import { GET as nextMove } from '../next-move/route';

const block = (date: string, title = date) => ({ id: title, user_id: 'u1', title, date, start_time: '09:00:00', end_time: '10:00:00', status: 'planned', block_type: 'goal', goal_id: 'g' });
/** At both, London has another date. */
const PLACES = [
    ['02:00 in Kolkata', 'Asia/Kolkata', '2026-12-29T02:00:00+05:30', '2026-12-29', '2026-12-30', 'morning'],
    ['20:00 in Los Angeles', 'America/Los_Angeles', '2026-12-28T20:00:00-08:00', '2026-12-28', '2026-12-29', 'evening'],
] as const;

describe.each(PLACES)('%s', (_, timezone, at, today, tomorrow, partOfDay) => {
    beforeEach(() => {
        jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'], now: new Date(at) });
        for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
        prompts.length = said.length = 0;
        supabase = fakeSupabase({
            profiles: [{ id: 'u1', timezone, bio_data: {} }], profile_preferences: [], commitments: [], daily_logs: [], user_states: [], schedule_versions: [],
            goals: [{ id: 'g', user_id: 'u1', title: 'Reading', status: 'active', minutes_per_day: 30, days_per_week: 3 }],
            schedule_blocks: ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'].map(d => block(d)),
        });
    });
    afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

    it('the AI is told about the right today and tomorrow', async () => {
        const { schedule } = await ContextService.getLiquidContext('u1');
        expect([schedule.today, schedule.tomorrow].map(day => day.map((b: { title: string }) => b.title))).toEqual([[today], [tomorrow]]);
    });

    it('and which part of the day it is', async () => {
        await (nextMove as unknown as (c: object) => Promise<Response>)({ userId: 'u1', supabase, request: { url: 'https://x/api/next-move?energy_level=3' } });
        expect(prompts[0]).toContain(`Time of Day: ${partOfDay}`);
    });

    it('sessions for a goal are not offered for a day that is over', async () => {
        await ReactiveGoalService.onGoalUpdated('u1', 'g', supabase as never);
        const days: string[] = JSON.parse(said[0]).options[0].patch.ops.map((o: { date: string }) => o.date);
        expect(days.length).toBeGreaterThan(0);
        expect(days.filter(d => d < today)).toEqual([]);
        expect(days[0] <= tomorrow).toBe(true);
    });

    it('what is kept for Undo has the whole of this week and the next', () => {
        const kept = (PatchService as unknown as { snapshotDates: (ops: object[], at: Date) => string[] }).snapshotDates([{ op: 'plan_next_week' }], new Date());
        for (let d = 28; d <= 41; d++) expect(kept).toContain(new Date(Date.UTC(2026, 11, d)).toISOString().slice(0, 10));
    });
});
