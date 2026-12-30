/**
 * The database keeps people out of each other's data by itself. As a second lock,
 * every change also says whose it is. A client notes what each one asks for.
 */
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { columnsByTable } from '@/test-utils/schema';

let supabase: any;
let changes: Array<{ table: string; filters: Record<string, unknown> }>;
jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('@/lib/security/api-protection', () => ({
    ...jest.requireActual('@/lib/api/envelope'),
    validateRequiredFields: () => ({ valid: true, missing: [] }),
    secureApiRoute: (handler: any) => handler,
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));
jest.mock('@/lib/security/audit-logger', () => ({ logSuspiciousActivity: jest.fn() }));
jest.mock('@/lib/intelligence/context-engine', () => ({
    ContextEngine: { build: async () => ({ computedMode: 'balanced', suggestedBufferMins: 0 }) },
}));
const answer = jest.fn();
jest.mock('groq-sdk', () => ({ __esModule: true, default: class { chat = { completions: { create: () => answer() } }; } }));

import { POST as deviation } from '@/app/api/deviation/route';
import { POST as executeGoal } from '@/app/api/goals/execute/route';
import { POST as translate } from '@/app/api/ai/translate/route';
import { POST as completeStack } from '@/app/api/habit-stacks/[id]/complete/route';
import { POST as routine } from '@/app/api/routines/apply-to-calendar/route';
import { CalendarEngine } from '@/lib/calendar/calendar-engine';
import { saveCoachMessage } from '@/lib/coach/coach-context';
import { BehaviorService } from '@/lib/intelligence/behavior-service';
import { OptimizationService } from '@/lib/scheduling/optimization-service';
import { bindSession, verifySessionBinding } from '../session-manager';
import { MemoryService } from '@/lib/services/memory-service';
import { PatchService } from '@/lib/services/patch-service';

const ID = '00000000-0000-4000-8000-000000000001', OTHER = '00000000-0000-4000-8000-000000000002';
const DAY = '2026-12-24';
const block = (id: string, start: string, end: string, extra: any = {}) => ({
    id, user_id: 'u1', title: id === ID ? 'Gym' : 'Read', date: DAY, start_time: start, end_time: end, status: 'planned', block_type: 'goal',
    goal_id: null, pillar: null, checklist: null, is_locked: false, meta: null, ...extra,
});
const call = (route: any, body: any, params?: any) => route({ userId: 'u1', supabase, params, request: new Request('http://app.test/api') }, body);
const groqKey = process.env.GROQ_API_KEY;

beforeEach(() => {
    delete process.env.GROQ_API_KEY;
    jest.useFakeTimers({ now: new Date(`${DAY}T06:00:00Z`), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const how of ['log', 'warn', 'error'] as const) jest.spyOn(console, how).mockImplementation(() => {});
    const db = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'UTC' }],
        goals: [{ id: ID, user_id: 'u1', title: 'Read', category: 'mind', minutes_per_day: 30, importance: 5 }],
        schedule_blocks: [block(ID, '09:00', '10:00')],
    }, { session_bindings: columnsByTable().session_bindings, routine_recommendations: columnsByTable().routine_recommendations });
    changes = [];
    supabase = {
        tables: db.tables,
        from(table: string) {
            const query = db.from(table);
            // Not in the shared client: a title that looks like this
            query.ilike = () => query;
            for (const how of ['update', 'delete']) {
                const original = query[how];
                query[how] = (...args: unknown[]) => {
                    const change = { table, filters: {} as Record<string, unknown> };
                    changes.push(change);
                    const eq = query.eq;
                    query.eq = (column: string, value: unknown) => { change.filters[column] = value; return eq(column, value); };
                    return original(...args);
                };
            }
            return query;
        },
    };
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (groqKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = groqKey;
});

/** Each of these tables was changed, and each change says it is for u1. */
const saysWhose = (...tables: string[]) => {
    expect(changes.map(c => c.table)).toEqual(tables);
    for (const change of changes) expect(change).toMatchObject({ filters: { user_id: 'u1' } });
};
const put = (table: string, ...rows: any[]) => { supabase.tables[table] = rows; };

describe('every change says whose it is', () => {
    it('deviation', async () => {
        await call(deviation, { block_id: ID, reason: 'tired', use_ai: false });
        saysWhose('schedule_blocks');
    });

    it('goals/execute', async () => {
        await call(executeGoal, { goal_id: ID, plan: {} });
        saysWhose('goals');
    });

    it('ai/translate: from the template, from the AI, and when the AI fails', async () => {
        await call(translate, { goal_id: ID });
        process.env.GROQ_API_KEY = 'made-up';
        answer.mockResolvedValueOnce({ choices: [{ message: { content: '{"weekly_plan":[]}' } }] });
        await call(translate, { goal_id: ID, regenerate: true });
        answer.mockRejectedValueOnce(new Error('down'));
        await call(translate, { goal_id: ID, regenerate: true });
        saysWhose('goals', 'goals', 'goals');
    });

    it('habit-stacks/complete', async () => {
        put('habit_stacks', { id: ID, user_id: 'u1', name: 'Gym', current_streak: 0 });
        await call(completeStack, undefined, { id: ID });
        saysWhose('habit_stacks', 'schedule_blocks');
    });

    it('routines/apply-to-calendar, which also only reads your own', async () => {
        const mine = { id: ID, user_id: 'u1', routine: { name: 'Stretch', goal: 'Body', duration_minutes: 10 } };
        put('routine_recommendations', mine, { ...mine, id: OTHER, user_id: 'u2' });
        await call(routine, { recommendation_id: ID, start_time: '09:00', date: DAY });
        saysWhose('routine_recommendations');
        const blocks = supabase.tables.schedule_blocks.length;
        await call(routine, { recommendation_id: OTHER, start_time: '09:00', date: DAY });
        expect(supabase.tables.schedule_blocks).toHaveLength(blocks);
    });

    it('calendar-engine: placing from the inbox', async () => {
        put('schedule_blocks', block(ID, '09:00', '10:00', { status: 'inbox' }));
        await CalendarEngine.autoPlace('u1', ID, 30, DAY, supabase);
        saysWhose('schedule_blocks');
    });

    it('coach-context: a message in the chat', async () => {
        put('coach_conversations', { id: ID, user_id: 'u1', status: 'active' });
        await saveCoachMessage('u1', 'user', 'hello', supabase);
        saysWhose('coach_conversations');
    });

    it('behavior-service', async () => {
        put('daily_stats', { id: ID, user_id: 'u1', date: DAY });
        await BehaviorService.logSignal('u1', 'complete', { title: 'CFA' }, supabase);
        saysWhose('daily_stats');
    });

    it('optimization-service', async () => {
        put('schedule_blocks', block(ID, '09:00', '10:00', { is_fixed: true }), block(OTHER, '09:30', '10:30'));
        expect(await OptimizationService.optimizeDay('u1', DAY, supabase)).toMatchObject({ status: 'optimized' });
        saysWhose('schedule_blocks');
    });

    it('session-manager', async () => {
        put('session_bindings', ...[1, 2, 3, 4, 5].map(n => ({ id: `s${n}`, user_id: 'u1', is_valid: true, created_at: String(n) })));
        const request = new Request('http://app.test/');
        await bindSession('u1', 'session', request);
        supabase.tables.session_bindings.at(-1).is_valid = true; // the default in the database
        expect(await verifySessionBinding('u1', 'session', request)).toEqual({ valid: true });
        saysWhose('session_bindings', 'session_bindings');
    });

    it('memory-service', async () => {
        put('coach_conversations', { id: ID, user_id: 'u1' });
        await MemoryService.addCoachMessage('u1', ID, 'user', 'hello');
        saysWhose('coach_conversations');
    });

    it('patch-service: pushing a block along, and undoing', async () => {
        put('schedule_blocks', block(ID, '09:00', '10:00'), block(OTHER, '10:30', '11:00'));
        await (PatchService as any).cascadeOverlaps('u1', DAY, ID, '10:00', '10:45', supabase);
        saysWhose('schedule_blocks');
        changes = [];
        const run = { user_id: 'u1', patch: { ops: [] }, applied: true };
        put('patch_runs', { ...run, id: ID, inverse_patch: { ops: [{ op: 'update_event', event_id: OTHER, fields: { title: 'Read' } }] } });
        await PatchService.undoPatch('u1', ID, supabase);
        saysWhose('schedule_blocks', 'patch_runs');
        changes = [];
        put('patch_runs', { ...run, id: ID, patch: { ops: [{ op: 'replan_day' }] }, schedule_version_id: 'v', inverse_patch: { ops: [] } });
        jest.spyOn(PatchService as any, 'restoreFromSnapshot').mockResolvedValue(true);
        await PatchService.undoPatch('u1', ID, supabase);
        saysWhose('patch_runs');
    });
});
