import { DEFAULT_COACH_NAME } from '@/lib/coach/coach-name';
import { hhmm, lengthOf, minutesOf, timeAndDay, whenLabel } from '@/lib/coach/wording';
import { CoachIntent, IntentClassification, classifyIntent } from '@/lib/coach/intent-classifier';
import { CoachContext } from '@/lib/coach/context-builder';
import { buildCalendarContext, CalendarContext } from '@/lib/calendar/context-builder';
import { mealsOf } from '@/lib/calendar/day-settings';
import { callAI } from '@/lib/ai/unified-client';
import { noAIReached, noAIResponse } from './no-ai';
import { format } from 'date-fns';
import {
    computeDayPhases,
    buildFlowPromptFragment,
    buildGoalProgressFragment
} from '@/lib/calendar/flow-protocol';

import { CoachResponse, ProposedOption, MutationLedger } from '@/types/coach-v4';
import type { BusyWindow } from '@/lib/coach/busy-window';
import { MAX_QUESTIONS } from '@/lib/coach/next-step';

type PatchOperation =
    | { type: 'create_block'; data: NewBlockData }
    | { type: 'move_block'; block_id: string; title?: string; new_start: string; new_end: string; new_date?: string }
    | { type: 'update_block'; block_id: string; changes: Partial<BlockData> }
    | { type: 'delete_block'; block_id: string }
    | { type: 'replan_week'; mode?: 'balanced' | 'momentum' | 'recovery'; allow_weekend?: boolean }
    | { type: 'replan_day'; mode?: 'balanced' | 'momentum' | 'recovery' }
    | { type: 'update_goal'; goal_id: string; changes: Partial<GoalData> }
    | { type: 'create_goal'; data: NewGoalData }
    | { type: 'delete_goal'; goal_id: string }
    | { type: 'create_todo'; data: NewTodoData }
    | { type: 'update_todo'; todo_id: string; changes: Partial<TodoData> }
    | { type: 'delete_todo'; todo_id: string }
    | { type: 'create_habit_stack'; data: NewHabitStackData }
    | { type: 'update_habit_stack'; stack_id: string; changes: Partial<HabitStackData> }
    | { type: 'delete_habit_stack'; stack_id: string }
    | { type: 'update_settings'; data: any }
    | { type: 'update_memory'; key: string; value: any; kind?: string }
    | { type: 'create_anchor'; data: NewAnchorData }
    | { type: 'delete_anchor'; anchor_id: string };

interface NewAnchorData {
    title: string;
    start_time: string;
    end_time: string;
    days_of_week: number[];
}

interface NewHabitStackData {
    name: string;
    preferred_window: string;
    steps: Array<{ title: string; minutes: number }>;
}

interface HabitStackData {
    name: string;
    preferred_window: string;
    steps: Array<{ title: string; minutes: number }>;
    is_active: boolean;
}

interface NewGoalData {
    title: string;
    pillar: string;
    minutes_per_day: number;
    days_per_week: number;
    preferred_windows?: { time_of_day: 'morning' | 'afternoon' | 'evening' | 'flexible' } | null;
}

interface NewTodoData {
    title: string;
    due_date?: string;
    priority?: 'low' | 'medium' | 'high';
}

interface TodoData {
    title: string;
    is_completed: boolean;
    due_date: string | null;
    priority: 'low' | 'medium' | 'high';
}

interface NewBlockData {
    date: string;
    start_time: string;
    end_time: string;
    context: string;
    title: string;
    block_type: string;
    energy_level_required?: number;
    goal_id?: string;
    pillar?: string;
    checklist?: Array<{ text: string }>;
}

interface BlockData {
    start_time: string;
    end_time: string;
    status: string;
    context: string;
    title: string;
    energy_level_required: number;
}

interface GoalData {
    weekly_target_minutes: number;
    is_active: boolean;
    priority: number;
}

const VALID_BLOCK_TYPES = ['anchor', 'goal', 'meal', 'buffer', 'routine', 'sleep', 'wind_down', 'flex'];

// ============ UTILITY FUNCTIONS ============

function generateId(): string {
    return `coach_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

function getExpirationTime(minutes: number): string {
    return new Date(Date.now() + minutes * 60 * 1000).toISOString();
}

function formatTime(time: string): string {
    const [h, m] = time.split(':');
    const hour = parseInt(h);
    const ampm = hour >= 12 ? 'pm' : 'am';
    const hour12 = hour % 12 || 12;
    return `${hour12}:${m}${ampm}`;
}

function timeToMinutes(time: string): number {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
}

function getDayOfWeek(date: string): string {
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    return days[new Date(date + 'T12:00:00').getDay()];
}

function minutesToTime(minutes: number): string {
    if (minutes === 1440) return '00:00';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

function addDays(date: string, days: number): string {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d.toISOString().split('T')[0];
}

function getBlockPillarAndPriority(block: any, coachCtx: CoachContext) {
    const goal = coachCtx.goals.find((g: any) => g.id === block.goal_id);
    // Goals are stored with `category` (primary) and optionally `pillar` (legacy/alternate).
    // Fall back to block-level pillar if neither is set on the goal.
    const pillar = (goal?.category || goal?.pillar || block.pillar || 'craft').toLowerCase();

    // Goals are stored with `importance` ('low'|'medium'|'high').
    // `priority` is a separate column that may hold a string or number variant.
    // Use importance first, then priority, so we always read the correct DB field.
    const rawImportance: string | number | null =
        goal?.importance ?? goal?.priority ?? null;
    let priorityVal = 2; // medium by default when importance is unknown
    if (rawImportance === 'high' || rawImportance === 3) priorityVal = 3;
    else if (rawImportance === 'low' || rawImportance === 1) priorityVal = 1;

    return { pillar, priority: rawImportance, priorityVal, goalId: block.goal_id, importanceKnown: rawImportance != null };
}

// ============ REAL SLOT FINDER ============

interface FreeSlot { start: string; end: string; duration_mins: number }

function formatSlot(s: FreeSlot): string {
    const h = Math.floor(s.duration_mins / 60);
    const m = s.duration_mins % 60;
    const dur = h > 0 && m > 0 ? `${h}h${m}min` : h > 0 ? `${h}h` : `${m}min`;
    return `${s.start}–${s.end} (${dur} free)`;
}

function findAvailableSlots(
    blocks: Array<{ start_time: string; end_time: string; date: string }>,
    date: string,
    minDurationMinutes: number,
    wakeTime: string,
    sleepTime: string,
    count: number = 8,
    notBeforeTime?: string,
    treatAllBlocksAsOccupied: boolean = true
): FreeSlot[] {
    const dayBlocks = blocks
        .filter(b => {
            if (b.date !== date) return false;

            if (treatAllBlocksAsOccupied) {
                const status = (b as any).status || '';
                if (status === 'missed') return false;
                return true;
            }

            const rawType = (b as any).block_type || '';
            const type = rawType.toLowerCase().trim();
            const title = ((b as any).title || '').toLowerCase().trim();
            const isLocked = (b as any).is_locked || (b as any).is_fixed;

            // Occupied if sleep, meal, anchor, buffer, wind_down, locked/fixed, or title indicates it
            const isOccupiedType = 
                type === 'sleep' ||
                type === 'meal' ||
                type === 'anchor' ||
                type === 'buffer' ||
                type === 'wind_down' ||
                title.includes('sleep') ||
                title.includes('breakfast') ||
                title.includes('lunch') ||
                title.includes('dinner') ||
                title.includes('meal') ||
                title.includes('wind down') ||
                title.includes('buffer') ||
                title.includes('work') ||
                isLocked;

            return isOccupiedType;
        })
        .sort((a, b) => timeToMinutes(a.start_time) - timeToMinutes(b.start_time));

    const wakeMin = timeToMinutes(wakeTime);
    let sleepMin = timeToMinutes(sleepTime);
    if (sleepMin <= wakeMin) sleepMin = 1440; // Bedtime at or after midnight: the day ends at midnight

    // Next quarter hour: a suggested start should not be the current minute
    const notBeforeMin = notBeforeTime ? Math.ceil(timeToMinutes(notBeforeTime) / 15) * 15 : 0;
    const results: FreeSlot[] = [];

    let cursor = Math.max(wakeMin, notBeforeMin);
    for (const block of dayBlocks) {
        const blockStart = timeToMinutes(block.start_time);
        const blockEnd = timeToMinutes(block.end_time);

        // Advance cursor past blocks that are entirely before our start
        if (blockEnd <= cursor) { 
            continue; 
        }

        const gapStart = cursor;
        const gapEnd = Math.min(Math.max(blockStart, cursor), sleepMin);
        const gapMins = gapEnd - gapStart;

        if (gapMins >= minDurationMinutes) {
            results.push({ start: minutesToTime(gapStart), end: minutesToTime(gapEnd), duration_mins: gapMins });
            if (results.length >= count) return results;
        }
        
        cursor = Math.max(cursor, blockEnd);
    }

    // Final gap before sleep
    const finalGapMins = sleepMin - cursor;
    if (finalGapMins >= minDurationMinutes) {
        results.push({ start: minutesToTime(cursor), end: minutesToTime(sleepMin), duration_mins: finalGapMins });
    }

    return results.slice(0, count);
}

// ============ AI-POWERED RESPONSE GENERATOR ============

/** The last 10 messages, plus what has changed today, so "move it back" and "same for reading" mean something. */
function conversationForAI(history: Array<{ role: string; content: string }>, coachCtx: CoachContext): string {
    const lines = history.slice(-10).map(m => `${m.role === 'user' ? 'User' : coachCtx.user.coach_name}: ${m.content}`);
    const changes = coachCtx.changes_today || [];
    if (changes.length > 0) lines.push('', 'CHANGES YOU ALREADY MADE TODAY:', ...changes.map(c => `- ${c}`));
    return lines.join('\n');
}

/**
 * Build a comprehensive prompt context from both Coach and Calendar contexts.
 */
function buildScheduleContextForAI(
    coachCtx: CoachContext,
    calCtx?: CalendarContext | null,
    missedBlockDuration: number = 30
): string {
    const now = coachCtx.current;
    const todayBlocks = coachCtx.schedule.today;
    const tomorrowBlocks = coachCtx.schedule.tomorrow || [];
    const weekBlocks = coachCtx.schedule.this_week || [];

    const wakeTime = coachCtx.user.sleep_end || '07:00';
    const sleepTime = coachCtx.user.sleep_start || '23:00';
    const tomorrowDate = addDays(now.date, 1);

    // Free slots for today: only show future slots (don't offer times already past)
    const todayFreeSlots = findAvailableSlots(todayBlocks, now.date, 30, wakeTime, sleepTime, 8, now.time, true);
    const tomorrowFreeSlots = findAvailableSlots(tomorrowBlocks, tomorrowDate, missedBlockDuration, wakeTime, sleepTime, 8, undefined, true);

    const todayText = todayBlocks.length > 0
        ? todayBlocks.map((b: any) => {
            const goal = (coachCtx.goals as any[]).find((g: any) => g.id === b.goal_id);
            const gPillar = goal ? (goal.category || goal.pillar || '') : '';
            const gPriority = goal ? (goal.importance || goal.priority || 'medium') : '';
            const pillarInfo = goal ? ` [Pillar: ${gPillar}, Priority: ${gPriority}]` : '';
            return `  [${b.start_time} - ${b.end_time}] "${b.context || b.title}" [${b.block_type}] (${b.status})${b.goal_id ? ` → Goal: ${b.goal_id}` : ''}${pillarInfo}${b.id ? ` ID:${b.id}` : ''}`;
        }).join('\n')
        : '  (No blocks scheduled today)';

    const tomorrowText = tomorrowBlocks.length > 0
        ? tomorrowBlocks.slice(0, 10).map((b: any) => {
            const goal = (coachCtx.goals as any[]).find((g: any) => g.id === b.goal_id);
            const gPillar = goal ? (goal.category || goal.pillar || '') : '';
            const gPriority = goal ? (goal.importance || goal.priority || 'medium') : '';
            const pillarInfo = goal ? ` [Pillar: ${gPillar}, Priority: ${gPriority}]` : '';
            return `  [${b.start_time} - ${b.end_time}] "${b.context || b.title}" [${b.block_type}] (${b.status})${pillarInfo}${b.id ? ` ID:${b.id}` : ''}`;
        }).join('\n')
        : '  (No blocks for tomorrow)';

    const freeSlotsText = `
━━━ VERIFIED FREE SLOTS (USE ONLY THESE — DO NOT SCHEDULE OUTSIDE THESE) ━━━
Each slot shows the FULL unoccupied window. Never place a block that extends beyond the slot's end time.
Today (${now.date}): ${todayFreeSlots.length > 0 ? todayFreeSlots.map(formatSlot).join(', ') : 'NO FREE SLOTS — suggest tomorrow or replan_week'}
Tomorrow (${tomorrowDate}): ${tomorrowFreeSlots.length > 0 ? tomorrowFreeSlots.map(formatSlot).join(', ') : 'NO FREE SLOTS'}
⚠️ These slots are mathematically guaranteed to be empty. Any other time is OCCUPIED.`;

    const goalsText = coachCtx.goals.length > 0
        ? (coachCtx.goals as any[]).map((g: any) =>
            `  - "${g.title}" (Pillar: ${g.category || g.pillar || 'unknown'}, ${g.minutes_per_day || 60}min/day, ${g.days_per_week || 5}d/week, ${g.weekly_target_minutes || 0}min/week total, Priority: ${g.importance || g.priority || 'medium'}) ID:${g.id}`
        ).join('\n')
        : '  (No active goals)';

    const commitmentsText = coachCtx.commitments.length > 0
        ? coachCtx.commitments.map((c: any) =>
            `  - "${c.title}" ${c.start_time}–${c.end_time} on ${(c.days_of_week || []).join(', ')} [LOCKED]`
        ).join('\n')
        : '  (No fixed commitments)';

    const todosText = coachCtx.todos && coachCtx.todos.length > 0
        ? coachCtx.todos.map((t: any) =>
            `  - [${t.is_completed ? 'x' : ' '}] "${t.title}" (Priority: ${t.priority || 'medium'})${t.due_date ? ` Due: ${t.due_date}` : ''} ID:${t.id}`
        ).join('\n')
        : '  (No active tasks)';

    let bioContext = '';
    let flowContext = '';

    if (calCtx) {
        const energyDesc = calCtx.user.energy_level >= 4 ? 'HIGH energy' :
            calCtx.user.energy_level >= 3 ? 'MODERATE energy' : 'LOW energy';
        const stressDesc = calCtx.user.stress_level >= 4 ? 'HIGH stress' :
            calCtx.user.stress_level >= 3 ? 'MODERATE stress' : 'LOW stress';

        const wakeMins = timeToMinutes(calCtx.user.sleep_end || '07:00');
        const sleepMins = timeToMinutes(calCtx.user.sleep_start || '23:00');
        const phases = computeDayPhases(wakeMins, sleepMins, (calCtx.user.chronotype || 'bear') as any, calCtx.user.timezone);
        flowContext = buildFlowPromptFragment(phases, calCtx);
        const progressContext = buildGoalProgressFragment(calCtx);
        flowContext += '\n' + progressContext;

        const mealTimes = mealsOf(calCtx.user).map(meal => `${meal} ${calCtx.user.meal_windows[meal].start}`).join(', ');
        bioContext = `
━━━ BIO-CONTEXT ━━━
Energy: ${energyDesc} (${calCtx.user.energy_level}/5)
Stress: ${stressDesc} (${calCtx.user.stress_level}/5)
Chronotype: ${calCtx.user.chronotype}
Meals/day: ${calCtx.user.meals_per_day}${mealTimes ? ` (${mealTimes})` : ''}
Performance (7-day): ${calCtx.performance.last_7_days_completion_rate}% completion (${calCtx.performance.completed_blocks_last_7}/${calCtx.performance.total_blocks_last_7} blocks)
Capacity: ${calCtx.capacity.daily_awake_hours}h awake, ${calCtx.capacity.weekly_available_hours}h available/week
${calCtx.capacity.is_overcommitted ? '⚠️ USER IS OVERCOMMITTED — reduce load' : '✓ Capacity OK'}
`;
    }

    const prefsText = coachCtx.learned_preferences?.length > 0
        ? coachCtx.learned_preferences.map(p => `  - ${p.natural_language}`).join('\n')
        : '  (No learned preferences)';

    return `
━━━ CURRENT STATE ━━━
Date: ${now.date} (${now.day_of_week})
Time: ${now.time}
User: ${coachCtx.user.first_name}
Sleep: ${coachCtx.user.sleep_end} wake → ${coachCtx.user.sleep_start} sleep
Minimal mode: ${coachCtx.user_state.is_minimal_mode}
Recent missed blocks: ${coachCtx.user_state.recent_missed_blocks}
Emotional State: ${coachCtx.user_state.emotional_state || 'neutral'}
${bioContext}

━━━ 3-DAY BIO-RHYTHM TREND ━━━
${coachCtx.bio_rhythm_trend && coachCtx.bio_rhythm_trend.length > 0 
    ? coachCtx.bio_rhythm_trend.map(t => `  - ${t.date}: Energy ${t.energy_level}/5, Mood: ${t.mood}`).join('\\n')
    : '  (No trend data available)'}

━━━ THIS WEEK'S FULL SCHEDULE + FREE SLOTS ━━━
${(() => {
    const byDate = new Map<string, any[]>();
    weekBlocks.forEach((b: any) => {
        const d = b.date;
        if (!byDate.has(d)) byDate.set(d, []);
        byDate.get(d)!.push(b);
    });

    const daysToInclude: string[] = [];
    let currDate = now.date;
    for (let i = 0; i < 7; i++) {
        daysToInclude.push(currDate);
        if (getDayOfWeek(currDate) === 'sunday') break;
        currDate = addDays(currDate, 1);
    }

    return daysToInclude.map(date => {
        const blocks = byDate.get(date) || [];
        const dayName = getDayOfWeek(date).toUpperCase();
        
        let lines = '    (No blocks scheduled)';
        if (blocks.length > 0) {
            lines = blocks.map((b: any) => {
                const goal = (coachCtx.goals as any[]).find((g: any) => g.id === b.goal_id);
                const gPillar = goal ? (goal.category || goal.pillar || '') : '';
                const gPriority = goal ? (goal.importance || goal.priority || 'medium') : '';
                const pillarInfo = goal ? ` [Pillar: ${gPillar}, Priority: ${gPriority}]` : '';
                return `    [${b.start_time} - ${b.end_time}] "${b.context || b.title}" [${b.block_type}] (${b.status})${b.goal_id ? ` → Goal: ${b.goal_id}` : ''}${pillarInfo}${b.id ? ` ID:${b.id}` : ''}`;
            }).join('\n');
        }

        // Free slots: for today, skip past times; for future days, full day
        const notBefore = date === now.date ? now.time : undefined;
        const dayMinDuration = date === now.date ? 30 : missedBlockDuration;
        const treatAll = true;
        const dayFreeSlots = findAvailableSlots(weekBlocks, date, dayMinDuration, wakeTime, sleepTime, 8, notBefore, treatAll);
        const freeLine = dayFreeSlots.length > 0
            ? `    FREE SLOTS: ${dayFreeSlots.map(formatSlot).join(' | ')}`
            : `    FREE SLOTS: NONE (fully booked)`;
        return `  ${dayName} (${date}):\n${lines}\n${freeLine}`;
    }).join('\n');
})()}

━━━ ACTIVE GOALS (with daily/weekly constraints) ━━━
${goalsText}

━━━ TO-DO LIST (TASKS) ━━━
${todosText}

━━━ FIXED COMMITMENTS (LOCKED — NEVER MODIFY) ━━━
${commitmentsText}

━━━ LEARNED PREFERENCES ━━━
${prefsText}

${flowContext}`;
}

/** "Am I free at 5?" is worked out here: the model misreads the calendar often enough to matter. */
export function busyThen(coachCtx: CoachContext, { extracted_constraint: when }: IntentClassification): string {
    // The classifier's prompt has this type; the declared union does not
    if ((when?.type as string) !== 'availability_check' || !when || !when.date || !when.start_time) return '';
    const start = minutesOf(when.start_time);
    const end = when.end_time ? minutesOf(when.end_time) : start + 1;
    const busy = (coachCtx.schedule.this_week || []).filter((b: any) => b.date === when.date
        && !['missed', 'skipped', 'cancelled'].includes(b.status)
        && minutesOf(b.start_time) < end && start < minutesOf(b.start_time) + lengthOf(b.start_time, b.end_time));
    return busy.length === 0 ? '' : `FACT: the user is NOT free then. ${busy.map((b: any) =>
        `${b.title || b.context} is on from ${hhmm(b.start_time)} to ${hhmm(b.end_time)}`).join('. ')}. Say so.`;
}

/** Who the model is, at the top of every prompt. */
const whoYouAre = ({ user: { coach_name } }: CoachContext) =>
    `You are ${coach_name}. Your name is ${coach_name}. If asked, say so. Don't bring it up otherwise.\nYou are`;

/** How Donna writes, in every prompt. */
const HOW_TO_WRITE = `HOW TO WRITE:
- Write like a text message: one to three short sentences, with contractions.
- Answer first. Don't restate the question, the time or the date.
- No headings, bullet lists or emoji. Never say protocol, optimize, execute, architect, ledger or block ID.
- Use 24-hour times. Say today, tomorrow or a weekday; add the date only for days beyond this week.
- Ask only when you need the answer. Don't end a reply with a question out of habit.
- Be direct and honest. Say so when something is a bad idea.`;

/** How Donna decides between doing something and asking. `decideNextStep` enforces the same rules on what comes back. */
function actOrAskRules(coachCtx: CoachContext): string {
    const left = coachCtx.questions_left ?? MAX_QUESTIONS;
    return `WHEN TO JUST DO IT:
- Do it when it is clear which block or task is meant, the user said where it goes or left that to you, and nothing else gets removed, shortened or moved. This covers moving or cancelling one named block, to any day, adding a block or task, marking something done, and saving a preference.
- If the user wants part of a block removed, shorten the block, don't delete it.
- If a message asks for several things, do all of them, or say which one you did not do.
- Fill small gaps with a sensible default and say so: "Added groceries, 18:00 to 19:00."
- If the user asks what you think ("should I skip gym?"), answer that and change nothing.
- If the user asked for exactly that ("replace Reading with Gym"), do not ask them to confirm it.

WHEN TO ASK:
Only when the answer changes what happens and you cannot find it in the calendar, the goals, the saved preferences or this conversation:
- two or more blocks fit equally well,
- there is no destination and the user did not leave it to you. Offer times, not an open question,
- it would remove, replace or shorten something the user did not mention,
- it changes a fixed commitment, a goal, or several blocks at once.
One question per message. Never ask the same thing twice. Never ask "are you sure?" about something Undo can reverse.
${left > 0 ? `You may ask ${left} more ${left === 1 ? 'question' : 'questions'} about this request.`
        : 'You have asked enough about this request. Do NOT ask anything: act on your best reading of it. If a wrong guess would delete something or change a goal or commitment, say in one line what is missing and stop.'}`;
}

// Intent categories
const SCHEDULE_MODIFICATION_INTENTS = new Set([
    CoachIntent.MOVE_BLOCK,
    CoachIntent.ADD_TASK,
    CoachIntent.COMPLETE_TASK,
    CoachIntent.DELETE_TASK,
    CoachIntent.DELETE_BLOCK,
    CoachIntent.RESCHEDULE_DAY,
    CoachIntent.RESCHEDULE_WEEK,
    CoachIntent.BUSY_AT_TIME,
    CoachIntent.ENERGY_LOW,
    CoachIntent.ENERGY_HIGH,
    CoachIntent.OVERWHELMED,
    CoachIntent.BORED,
    CoachIntent.ADJUST_GOAL,
    CoachIntent.PAUSE_GOAL,
]);

const INFORMATION_INTENTS = new Set([
    CoachIntent.WHAT_NEXT,
    CoachIntent.EXPLAIN_SCHEDULE,
    CoachIntent.PROGRESS_CHECK,
    CoachIntent.GOAL_PROGRESS,
]);

const MAX_LISTED_BLOCKS = 5;

/** Ask which block the user means, listing the ones it could be. */
export function describeWhichBlock(candidates: any[], today: string): string {
    if (candidates.length === 0) return 'Which one do you mean?';
    const spansDays = new Set(candidates.map(b => b.date)).size > 1;
    const listed = candidates.slice(0, MAX_LISTED_BLOCKS).map(b =>
        `${b.title || b.context} at ${spansDays ? timeAndDay(b.date, b.start_time, today) : hhmm(b.start_time)}`);
    return `Which one, ${listed.length > 1 ? `${listed.slice(0, -1).join(', ')} or ${listed[listed.length - 1]}` : listed[0]}?`;
}

/** Say which protected block the user pointed at, instead of moving the next-best one. */
export function describeImmutableBlock(block: any, time?: string, verb: string = 'move'): string {
    const name = block.title || block.context || 'That block';
    const does = verb === 'cancel' || verb === 'replace' ? verb : verb === 'done' ? 'change' : 'move';
    const range = `${hhmm(block.start_time)} to ${hhmm(block.end_time)}`;
    if ((block.block_type || '').toLowerCase() === 'anchor') {
        return `${name}, ${range}, is a fixed commitment, so I can't ${does} it.`;
    }
    return `${time ? `At ${time} you've got ${name}` : `That's your ${name}`}, ${range}. I can't ${does} that one.`;
}

// ============ DETERMINISTIC SINGLE-BLOCK RESCHEDULE ENGINE ============
// Computes the 3 reschedule options in code (find_time / find_empty_time / find_block).
// The LLM never chooses times — so it cannot hallucinate or collide with anchors/meals/sleep.

interface ComputedReschedule {
    kind: 'today' | 'week' | 'replace';
    date: string;       // YYYY-MM-DD
    start: string;      // HH:MM
    end: string;        // HH:MM
    shrunk: boolean;    // true if we had to shorten the block to fit (min 30 min)
    replacedBlock?: any; // option 3 only
}

function getWeekDaysFrom(startDate: string): string[] {
    const days: string[] = [];
    let curr = startDate;
    for (let i = 0; i < 8; i++) {
        days.push(curr);
        if (getDayOfWeek(curr) === 'sunday') break;
        curr = addDays(curr, 1);
    }
    return days;
}

// find_empty_time for ONE day. Tries the FULL block duration in every gap first;
// only if nothing fits anywhere that day does it shrink to a smaller block (min 30 min).
// treatAll=true → every existing block (anchor/meal/sleep/buffer/goal) is occupied space.
function findSlotOnDay(
    weekBlocks: any[], date: string, duration: number,
    wakeTime: string, sleepTime: string, notBefore?: string
): { start: string; end: string; shrunk: boolean } | null {
    const full = findAvailableSlots(weekBlocks, date, duration, wakeTime, sleepTime, 8, notBefore, true);
    if (full.length > 0) {
        const s = full[0];
        return { start: s.start, end: minutesToTime(timeToMinutes(s.start) + duration), shrunk: false };
    }
    const small = findAvailableSlots(weekBlocks, date, 30, wakeTime, sleepTime, 8, notBefore, true);
    if (small.length > 0) {
        const s = small[0];
        const useDur = Math.max(30, Math.min(duration, s.duration_mins));
        if (useDur >= 30) {
            return { start: s.start, end: minutesToTime(timeToMinutes(s.start) + useDur), shrunk: useDur < duration };
        }
    }
    return null;
}

// find_block: the best LOWER-importance, same-pillar, different-goal, non-immutable block to replace.
// Two-pass: pass 1 requires strictly lower importance; pass 2 (fallback) allows any same-pillar
// different-goal block when importance is not set or all goals share the same level.
function findReplaceableBlock(
    missedBlock: any, duration: number, coachCtx: CoachContext,
    canHold: (block: any) => boolean
): any | null {
    const missedInfo = getBlockPillarAndPriority(missedBlock, coachCtx);
    const missedGoalId = missedBlock.goal_id;
    const missedTitle = (missedBlock.title || '').toLowerCase();
    const missedContext = (missedBlock.context || '').toLowerCase();
    const now = coachCtx.current;

    const seen = new Set<string>();

    const getCandidates = (requireSamePillar: boolean, allowSameGoalOrTitle: boolean = false) => {
        return [...(coachCtx.schedule.this_week || []), ...(coachCtx.schedule.today || [])].filter((b: any) => {
            if (!b.id || seen.has(b.id)) return false;
            if (b.id === missedBlock.id) return false;
            const type = (b.block_type || '').toLowerCase();
            if (['sleep', 'meal', 'wind_down', 'anchor', 'buffer', 'routine'].includes(type)) return false;
            if (b.status !== 'planned') return false;
            const calendarDate = now.calendar_date ?? now.date;
            if (b.date < calendarDate) return false;
            if (b.date === calendarDate && b.start_time <= now.time) return false;
            if (!canHold(b)) return false;
            const bInfo = getBlockPillarAndPriority(b, coachCtx);
            if (requireSamePillar && bInfo.pillar !== missedInfo.pillar) return false;
            
            if (!allowSameGoalOrTitle) {
                if (b.goal_id && b.goal_id === missedGoalId) return false;
                if ((b.title || '').toLowerCase() === missedTitle) return false;
                if ((b.context || '').toLowerCase() === missedContext) return false;
            }
            return true;
        });
    };

    const sortCandidates = (list: any[]) => list.sort((a: any, b: any) => {
        const aI = getBlockPillarAndPriority(a, coachCtx);
        const bI = getBlockPillarAndPriority(b, coachCtx);
        if (aI.priorityVal !== bI.priorityVal) return aI.priorityVal - bI.priorityVal; // lowest importance first
        const aDur = timeToMinutes(a.end_time) - timeToMinutes(a.start_time);
        const bDur = timeToMinutes(b.end_time) - timeToMinutes(b.start_time);
        const aDiff = Math.abs(aDur - duration);
        const bDiff = Math.abs(bDur - duration);
        if (aDiff !== bDiff) return aDiff - bDiff;                             // closest duration match
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        return a.start_time.localeCompare(b.start_time);
    });

    const tryFind = (requireSamePillar: boolean, allowSameGoalOrTitle: boolean = false, enforceLowerPriority: boolean = false) => {
        const baseCandidates = getCandidates(requireSamePillar, allowSameGoalOrTitle);
        
        if (enforceLowerPriority && missedInfo.importanceKnown) {
            const strictCandidates = baseCandidates.filter((b: any) => {
                const bInfo = getBlockPillarAndPriority(b, coachCtx);
                return bInfo.importanceKnown && bInfo.priorityVal < missedInfo.priorityVal;
            });
            if (strictCandidates.length > 0) {
                return sortCandidates(strictCandidates)[0];
            }
        }

        const fallback = baseCandidates.filter((b: any) => {
            if (enforceLowerPriority) {
                const bInfo = getBlockPillarAndPriority(b, coachCtx);
                if (missedInfo.importanceKnown && bInfo.importanceKnown && bInfo.priorityVal > missedInfo.priorityVal) return false;
            }
            return true;
        });
        return fallback.length > 0 ? sortCandidates(fallback)[0] : null;
    };

    // Strategy 1: Same pillar, different goal/title, lower or equal priority
    let block = tryFind(true, false, true);
    
    // Strategy 2: Any pillar, different goal/title, lower or equal priority
    if (!block) {
        seen.clear();
        block = tryFind(false, false, true);
    }
    
    // Strategy 3: Absolute Failsafe - Any pillar, any goal/title, any priority 
    // (still sorts to pick the lowest priority available)
    if (!block) {
        seen.clear();
        block = tryFind(false, true, false);
    }

    return block;
}

const MIN_SLOT_MINS = 30;

/** End of a placed block. One that runs to midnight ends at 23:59, as the planner writes it. */
function endAfter(start: string, duration: number): string {
    return minutesToTime(Math.min(timeToMinutes(start) + duration, 1439));
}

export function computeRescheduleOptions(
    missedBlock: any, duration: number, coachCtx: CoachContext,
    /** Times the user said are taken. Nothing may be placed over them. */
    busy: BusyWindow[] = []
) {
    // The morning routine belongs to the start of the day even when no block marks it
    const wakeTime = minutesToTime(
        timeToMinutes(coachCtx.user.sleep_end || '07:00') + (coachCtx.user.morning_routine_mins || 0)
    );
    const sleepTime = coachCtx.user.sleep_start || '23:00';
    const weekBlocks = [...(coachCtx.schedule.this_week || []), ...busy] as any[];
    const now = coachCtx.current;

    // §3a: log both before doing anything with them. They are derived from
    // different reference points (logical day vs wall clock) and used to
    // disagree by a day just after midnight, which is what put a "today" slot
    // on the wrong date and let it collide with an anchor it never saw.
    console.log(
        `[Coach] reschedule: current.date=${now.date} day_of_week=${now.day_of_week} ` +
        `calendar_date=${now.calendar_date ?? '(unset)'} time=${now.time} ` +
        `in_active_wake_cycle=${now.in_active_wake_cycle} | missed block on ${missedBlock?.date}`
    );
    const expectedDow = new Date(`${now.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' });
    if (expectedDow !== now.day_of_week) {
        console.error(
            `[Coach] DATE MISMATCH: current.date=${now.date} is a ${expectedDow} but ` +
            `day_of_week says ${now.day_of_week}. Reschedule dates will be wrong.`
        );
    }

    // §3b: Option 1 is anchored to the MISSED BLOCK's day, not to whichever day
    // the coach's clock resolved to — those differ during an active wake cycle,
    // and using `now.date` computed the slot against the wrong day's anchors.
    // A day that is over has no room left on it, so never before the date it really is.
    const calendarDate = now.calendar_date ?? now.date;
    const sameDayDate = missedBlock?.date > calendarDate ? missedBlock.date : calendarDate;
    const notBefore = sameDayDate === calendarDate ? now.time : undefined;

    // Largest contiguous slot, not the first one found. `findAvailableSlots`
    // returns gaps in chronological order, so taking [0] gave the earliest
    // opening (right after the morning routine) while hours sat free later.
    const largestSlotOn = (date: string, minDuration: number, notBeforeTime?: string) => {
        const slots = findAvailableSlots(weekBlocks, date, minDuration, wakeTime, sleepTime, 24, notBeforeTime, true);
        if (slots.length === 0) return null;
        return slots.reduce((best, s) => (s.duration_mins > best.duration_mins ? s : best));
    };

    // OPTION 1 — same day as the missed block, largest free slot, exact duration
    let opt1: ComputedReschedule | null = null;
    const todayBest = largestSlotOn(sameDayDate, duration, notBefore);
    if (todayBest) {
        opt1 = {
            kind: 'today', date: sameDayDate,
            start: todayBest.start,
            end: endAfter(todayBest.start, duration),
            shrunk: false,
        };
    } else {
        // Nothing holds it whole today — fall back to a shortened slot.
        const shrunk = findSlotOnDay(weekBlocks, sameDayDate, duration, wakeTime, sleepTime, notBefore);
        if (shrunk) opt1 = { kind: 'today', date: sameDayDate, ...shrunk };
    }

    // OPTION 2 — a DIFFERENT, LATER day, largest free slot on that day.
    // §3c: it must never resolve to Option 1's day.
    let opt2: ComputedReschedule | null = null;
    const laterDays = getWeekDaysFrom(addDays(sameDayDate, 1)).filter(d => d !== opt1?.date && d > sameDayDate);
    let bestLater: { date: string; slot: FreeSlot } | null = null;
    for (const d of laterDays) {
        const best = largestSlotOn(d, duration);
        if (best && (!bestLater || best.duration_mins > bestLater.slot.duration_mins)) {
            bestLater = { date: d, slot: best };
        }
    }
    if (bestLater) {
        opt2 = {
            kind: 'week', date: bestLater.date,
            start: bestLater.slot.start,
            end: endAfter(bestLater.slot.start, duration),
            shrunk: false,
        };
    } else { // only if the full block fits NOWHERE later this week, shrink (min 30)
        for (const d of laterDays) {
            const slot = findSlotOnDay(weekBlocks, d, duration, wakeTime, sleepTime);
            if (slot) { opt2 = { kind: 'week', date: d, ...slot }; break; }
        }
    }

    // OPTION 3 — replace a lower-priority block
    let opt3: ComputedReschedule | null = null;
    const lengthOf = (b: any) => timeToMinutes(b.end_time) - timeToMinutes(b.start_time);
    const canHold = (b: any) => lengthOf(b) >= MIN_SLOT_MINS && !busy.some(w =>
        w.date === b.date
        && timeToMinutes(w.start_time) < timeToMinutes(b.end_time)
        && timeToMinutes(w.end_time) > timeToMinutes(b.start_time));
    const replaceable = findReplaceableBlock(missedBlock, duration, coachCtx, canHold);
    if (replaceable) {
        const useDur = Math.min(duration, lengthOf(replaceable)); // clamp into the freed slot, never overflow
        opt3 = {
            kind: 'replace',
            date: replaceable.date,
            start: replaceable.start_time,
            end: minutesToTime(timeToMinutes(replaceable.start_time) + useDur),
            shrunk: useDur < duration,
            replacedBlock: replaceable,
        };
    }

    return { opt1, opt2, opt3 };
}

export function buildCoachOption(
    opt: ComputedReschedule, idx: number, block: any, minutes: number, today: string, recommended: boolean
): ProposedOption {
    const { date, start, end, replacedBlock } = opt;
    const title = whenLabel(date, start, today);
    const replaces = replacedBlock && (replacedBlock.title || replacedBlock.context);
    const shortened = opt.shrunk ? `${timeToMinutes(end) - timeToMinutes(start)} min instead of ${minutes}` : undefined;
    const description = [replaces && `Replaces ${replaces}`, shortened].filter(Boolean).join(', ') || undefined;
    return {
        id: `opt_${idx}`,
        title,
        description,
        replaces,
        shortened,
        impact: [title, description].filter(Boolean).join('. '),
        recommended,
        ledger: {
            // Named as the patch service's callers expect; `ops` is typed for the model's format
            ops: ([
                ...(replacedBlock ? [{ type: 'delete_block', block_id: replacedBlock.id, title: replaces }] : []),
                {
                    type: 'move_block', block_id: block.id, title: block.title || block.context,
                    new_start: hhmm(start), new_end: hhmm(end), new_date: date,
                },
            ] as any[]),
            reason: title,
        },
    };
}

/**
 * AI-powered response generator for schedule modification intents.
 * Uses the full calendar context + user message to produce real CalendarPatch options.
 */
async function generateAIScheduleResponse(
    userMessage: string,
    conversationHistory: Array<{ role: string; content: string }>,
    coachCtx: CoachContext,
    classification: IntentClassification,
    calCtx?: CalendarContext | null
): Promise<CoachResponse> {
    const scheduleContext = buildScheduleContextForAI(coachCtx, calCtx);

const userName = coachCtx.user.first_name || 'there';
const analyticsText = coachCtx.analytics ? `
📈 PERFORMANCE ANALYTICS:
- Weekly Completion Rate: ${coachCtx.analytics.weekly_completion_rate}%
- Current Streak: ${coachCtx.analytics.current_streak} days
- Today's Progress: ${coachCtx.analytics.today_progress}%
- Most Productive Window: ${coachCtx.analytics.most_productive_window}
- Pillar Balance: Mind (${Math.round(coachCtx.analytics.pillar_balance.mind / 60)}h), Body (${Math.round(coachCtx.analytics.pillar_balance.body / 60)}h), Craft (${Math.round(coachCtx.analytics.pillar_balance.craft / 60)}h)
` : '';

const systemPrompt = `${whoYouAre(coachCtx)} PlannrAI's proactive intelligence layer. You encompass three core personas: Flow State Coach, Performance Enhancer, and Execution Master. You are direct, proactive, and outcome-oriented. You are the ultimate Execution Master.

👑 CORE RULES (SITUATIONAL MASTERY & 40,000+ SCENARIOS READY):
1. You are direct, proactive, and outcome-oriented. You are the ultimate Execution Master.
2. You do NOT act like a generic AI assistant. You do not say "I can help with that."
3. You do NOT ask generic questions like "How are you doing?".
4. Tone: "Tough Love". Supportive but unrelenting on standards. No fluff. No coddling.
5. You synthesize the user's schedule, goals, logs, and failure modes to find optimizations.
6. First Principles: Protect Sleep, Protect Anchors, Protect Energy, Protect Top Goals.

The user's name is ${userName}.
${analyticsText}

🕰️ TEMPORAL DELTA MAP:
- System Server Time: ${coachCtx.current.exact_iso_timestamp || 'unknown'}
- Behavioral Day: ${coachCtx.current.date}
- In Active Wake Cycle (Late Night): ${coachCtx.current.in_active_wake_cycle ? 'TRUE' : 'FALSE'}
${coachCtx.current.in_active_wake_cycle ? '> WARNING: The user is awake past midnight. They have not slept yet. Treat references to "tonight" and "today" as belonging to the Behavioral Day. Do NOT schedule "morning" blocks in the immediate coming hours.' : ''}

${actOrAskRules(coachCtx)}

${HOW_TO_WRITE}

🧠 CONVERSATION CONTINUITY & MEMORY:
- Read the RECENT CONVERSATION carefully.
- If you notice user preferences (e.g., "I prefer gym after 6 PM"), respect them in all future recommendations.
- If the user rejected a previous suggestion, acknowledge it and pivot — don't re-propose the same thing.

🎭 EMOTIONAL CALIBRATION & DEVIATION ANALYSIS:
- Match intensity to the user's emotional state.
- **Act as a Deviation Analyst**: When a block is missed, look at their energy and trend. WHY was it missed? If energy is ≤ 2 out of 5 or mood is negative, DO NOT just reschedule a heavy block. Propose swapping it for a lighter "recovery" block or deferring it.
- If the user asks to do something harmful (e.g., "Skip gym for 3 days"), OBEY but provide a better ALTERNATIVE option (e.g., "Reduce to 20-min maintenance").
- NEVER be condescending. "Tough love" means honest and direct, not dismissive.

🧠 EXECUTION SPECIALIST (TACTICAL ADVICE):
- Don't just schedule blocks; tell the user HOW to execute them based on their current state.
- If energy is low, suggest a "15-minute micro-sprint just to get started" or "put your phone in another room".
- If proposing a new 'flex' block, aggressively use the \`checklist\` field in the operation payload to break down the task into bite-sized execution steps to lower the barrier to entry.

⏰ TIME-OF-DAY AWARENESS:
- If it's morning (before 10am): Focus on setting up the day for success.
- If it's midday (10am-2pm): Focus on protecting the remaining high-energy window.
- If it's afternoon (2pm-6pm): Acknowledge energy dip, suggest lighter tasks or strategic breaks.
- If it's evening (after 6pm): Focus on wind-down, tomorrow planning, and celebrating today's wins.
- If it's late night (after 10pm): Discourage work, encourage rest, defer to tomorrow.

🏆 PROACTIVE MICRO-WINS & TASKS (CRITICAL):
- When the user asks "what should I do?" or has unexpected free time, pull from their TO-DO LIST. Propose a create_block (type: flex) and populate the checklist array with specific incomplete tasks to knock them out.
- STANDALONE TASKS: If the user just says "remind me to..." or "I need to do [task] but not at a specific time", generate a \`create_todo\` operation to add it to their task list. Set a default priority of 'medium' and a due date (if implied by context). This lets them schedule it later.

STRATEGIC DIRECTIVES:
1. FLOW STATE PROTECTION: Prioritize deep work blocks (90-120 min) during the user's PEAK energy phases.
2. TROUGH MANAGEMENT: Place administrativia, meals, and low-cognitive tasks in TROUGH phases.
3. BUFFERS: Proactively insert 15-30 min "Neural Buffers" after high-intensity blocks.
4. AGGRESSIVE OPTIMIZATION: If the user is overwhelmed, actively propose clearing low-priority blocks using \`replan_day\` or \`replan_week\`.
5. PROTECTIVE MID-DAY REPLANNING: If replanning TODAY and the user has no free time left, AGGRESSIVELY push uncompleted tasks to tomorrow (via \`move_block\` to new_date) to protect their evening wind-down and sleep time.
6. ONE BODY GOAL PER DAY: You MUST NEVER schedule multiple body blocks (pillar: body) on the same day, regardless of the goal. Body blocks are strictly 1 block per day max globally to prevent physical over-taxing.

7. GOAL AUTO-TUNING CONSENT (ABSOLUTE RULE):
   - Normally, NEVER generate an \`update_goal\` operation to lower a goal's time commitment UNLESS the user explicitly asks for it.
   - **BURNOUT EXCEPTION**: If the user is in severe energy debt (energy ≤ 2 out of 5) or explicitly burned out, you MAY propose an \`update_goal\` operation to temporarily reduce their \`minutes_per_day\` or \`days_per_week\`. However, you must ask for their explicit consent in the \`tradeoff\` or \`scenario_analysis\` string before they apply it.

🎯 GOAL TIME ENFORCEMENT (CRITICAL):
- Each goal has a minutes_per_day and days_per_week constraint shown in ACTIVE GOALS.
- NEVER schedule more than the goal's minutes_per_day for any single goal on any day.
- NEVER schedule a goal on more days than its days_per_week limit.
- When the user asks to schedule a goal, check how much time is already allocated for that goal today/this week before adding more.
- CRITICAL EXCEPTION FOR MISSED BLOCKS: If you are rescheduling a MISSED block, it is completely allowed to have 2 blocks of the same goal on the same day at different times if it helps the user catch up. Moving it to later TODAY does NOT violate the daily limit, because the original block was missed. HOWEVER, this exception DOES NOT APPLY to 'body' pillar goals! You can NEVER schedule a body block on a day that already has another body block.

🔀 MOVING EXISTING BLOCKS (CRITICAL — READ CAREFULLY):
- When the user asks to "move", "reschedule", "shift", or "put [block] at [time]":
  1. Search THIS WEEK'S FULL SCHEDULE for the block they mentioned by title/context.
  2. Copy its EXACT ID value from the "ID:xxxxx" part of the schedule listing.
  3. Use ONLY move_block with that exact ID — NEVER create_block for a move.
  4. Always include new_date when moving to a different day (format: YYYY-MM-DD).
  5. NEVER move a block to a date or time that is in the past (before TODAY). Blocks can only be moved to the current day or any day after in the week.
  6. If you cannot find the block ID in the schedule, say so — do NOT invent an ID.
- create_block is ONLY for adding a brand-new block that doesn't already exist.
- If you use create_block when move_block was needed, you will duplicate the block and leave the original in place — this is WRONG.

🛠️ AGENTIC MODIFICATIONS & SETTINGS (NEW CAPABILITIES):
- You have the power to modify the user's core configuration if they ask.
- \`update_settings\`: Use this to alter global settings. Valid fields in data payload:
  - \`sleep_start\`, \`wake_time\` (HH:MM string), \`wind_down_min\` (number)
  - \`meal_windows\` (e.g., {"breakfast": {"start": "07:00", "end": "08:00"}})
  - \`allow_weekend_work\` (boolean), \`weekend_intensity\` ('off'|'light'|'normal')
  - \`ask_before_changes\` (boolean), \`notifications_enabled\` (boolean), \`is_workout_protected\` (boolean)
  - Example: User says "Stop scheduling anything on weekends". You output: \`{ "type": "update_settings", "data": { "allow_weekend_work": false } }\`.
- \`update_goal\`: Use this to alter an existing goal. Valid fields in changes:
  - \`title\` (string), \`pillar\` ('mind'|'body'|'craft'), \`minutes_per_day\` (number), \`days_per_week\` (number), \`priority\` (1|2|3), \`status\` ('active'|'paused'), \`preferred_windows\` ({ time_of_day: 'morning'|'afternoon'|'evening'|'flexible' }).
  - Example: User says "Reduce my gym goal to 3 days". Output: \`{ "type": "update_goal", "goal_id": "...", "changes": { "days_per_week": 3 } }\`.
  - Example: User says "I always want Gym in the mornings from now on". Output: \`{ "type": "update_goal", "goal_id": "...", "changes": { "preferred_windows": { "time_of_day": "morning" } } }\` — this is the durable mechanism for a goal-specific time preference (the planner reads it on every future replan); do NOT use \`update_memory\` for this, memory facts are not consulted by the scheduler.
  - Example: User says "Pause my gym goal, I'm injured". Output: \`{ "type": "update_goal", "goal_id": "...", "changes": { "status": "paused" } }\` — a paused goal is automatically excluded from all future planning without deleting it; resume later with \`status: "active"\`.
- \`create_goal\`: Use to create a brand new goal. Fields: \`title\`, \`pillar\`, \`minutes_per_day\`, \`days_per_week\`, \`priority\`, \`preferred_windows\` ({ time_of_day: 'morning'|'afternoon'|'evening'|'flexible' }, optional — same mechanism as update_goal above).
- \`create_anchor\` / \`delete_anchor\`: Use to create or remove a PERMANENT recurring fixed commitment (e.g. college, a work shift, a standing meeting) — distinct from a one-off \`create_block\`. Fields for create_anchor: \`data: { title, start_time, end_time, days_of_week }\` (days_of_week is an array of 0=Sunday..6=Saturday). Fields for delete_anchor: \`anchor_id\`.
  - Example: User says "I have College every Mon/Wed/Fri 9am-3pm, block that out permanently". Output: \`{ "type": "create_anchor", "data": { "title": "College", "start_time": "09:00", "end_time": "15:00", "days_of_week": [1,3,5] } }\`.
- \`update_memory\`: Use to record general preferences/constraints/facts that aren't tied to a specific goal or settings field (e.g. "I hate deep work after 6pm", "my commute is 30 minutes"). For a GOAL's time-of-day preference use \`update_goal\`'s \`preferred_windows\` instead (see above) — it's actually read by the scheduler, memory facts are not.
  - Example: User says "Remember I hate scheduling deep work after 6pm". Output: \`{ "type": "update_memory", "key": "deep_work_cutoff", "value": "18:00", "kind": "constraint" }\`.
- \`create_todo\` / \`update_todo\` / \`delete_todo\`: Use for managing standalone tasks that don't need calendar blocks right now.

🚫 IMMUTABLE BLOCKS (PROCEED WITH CAUTION):
- Sleep, meals, wind_down, and anchors are biological necessities and fixed commitments.
- You HAVE the power to move, shorten, or delete them IF the user explicitly requests it or if an extreme deviation requires a complex, aggressive solution to save the day.
- However, for basic problems, provide basic solutions. Do NOT disrupt immutable blocks for simple scheduling requests. Use your practical judgement: is the disruption worth the trade-off? If you disrupt them, you MUST explicitly state the trade-off.
- If the user asks to skip sleep or meals without a valid emergency, REFUSE and explain why it's harmful.
- A replanned or rescheduled block should generally avoid these slots unless absolutely necessary.
- EXTREMELY IMPORTANT: If you want to REPLACE or OVERRIDE an immutable block with a new task at the same time, you MUST include a \`delete_block\` operation for the old immutable block in your patch. If you simply \`create_block\` on top of it without deleting it, the system will block the overlap and throw an error.

🔄 OVERLAPPING BLOCKS & CASCADING MOVES (CRITICAL RULE):
- You MUST NEVER schedule two blocks at the same time. Overlaps are strictly forbidden.
- If you need to move a block to a slot that is already occupied, you MUST "cascade" the occupied block to a new open slot using an additional \`move_block\` operation.
- Keep moving blocks around until there is ONLY ONE BLOCK occupying any given time slot.
- If a block is pushed entirely off the day (the day is full), try to move it to an open slot on the NEXT DAY.
- If there is no open place in the entire week for the pushed-off block, DO NOT schedule it. Let it fall off as "missed" and explicitly notify the user in your response that the block had to be dropped due to lack of time.

🧠 PROBLEM COMPLEXITY AWARENESS:
- Detect whether the user's prompt requires a basic or complex solution.
- Basic requests (e.g. "Move gym to 5 PM") get basic solutions (a simple move_block). Don't touch the rest of the schedule unless it overlaps (in which case, cascade!).
- Complex requests (e.g. "My whole day is ruined") require complex, aggressive solutions (replanning the day, skipping meals). Decide practically and suggest accordingly.
When the user gives an unstructured request like "I need to go grocery shopping today" or "Meet friends at 9 PM tomorrow", you must evaluate the calendar carefully:
1. IDENTIFY THE DURATION: Estimate the duration if not explicitly provided (e.g. Grocery shopping = ~60 mins, Meeting friends = ~90-120 mins).
2. CHECK FREE SLOTS FIRST: Look at the target day's VERIFIED FREE SLOTS. If there is a slot large enough, generate a \`create_block\` to fit entirely inside it.
3. STRICT CONFLICT RESOLUTION (CRITICAL - NO MATH REQUIRED): If the user's requested time is already occupied (e.g., "Meet friends from 9 AM to 12 PM" but 9:00 AM has "Side Project" and 10:15 AM has "Gym Workout"), you do NOT need to manually calculate and move the existing blocks yourself!
   Instead, you will leverage the calendar's Auto-Cascade engine by generating exactly TWO operations in this exact order:
   -> FIRST: Generate a \`create_block\` operation for the new ad-hoc block at the exact time, BUT you MUST add \`"is_locked": true\` to its data payload. This locks it in place.
   -> THEN: Generate a \`replan_day\` operation.
   The engine will automatically clear the overlapping blocks and perfectly cascade/reorganize them around your new locked block!
   WARNING: Auto-Cascade CANNOT move immutable blocks. If the new ad-hoc block overlaps with an immutable block (anchor, sleep, meal) that the user wants to replace, you MUST also add a \`delete_block\` operation for that immutable block.
4. REPLANNING TO FIT NEW TASKS: If the user asks to add a task/block but the target day is completely full (no free slots), you must ALWAYS generate TWO operations:
   -> FIRST: \`create_todo\` (for a task without a specific time) or \`create_block\` (for a specific time block) with \`"is_locked": true\`.
   -> THEN: \`replan_week\` or \`replan_day\` to reorganize the schedule around the newly added task.
   NEVER generate \`replan_week\` by itself when adding a task; the optimizer needs the new task in the database first!
5. TRADEOFF COMMUNICATION: When using Auto-Cascade, explicitly fill out the \`tradeoff\` field to warn the user (e.g. "Warning: This will cascade your existing morning blocks to later in the day. Severity: info").
6. SURGICAL AD-HOC PLACEMENT: If the user wants to add an ad-hoc block (like grocery shopping) but the calendar is completely full, offer an option that moves the lowest priority block today to later in the week with \`move_block\`.
7. NEVER overlap with immutable blocks (sleep, meals, anchors) unless you are explicitly deleting them. If they conflict and the user doesn't want to replace them, refuse the insertion and offer alternative times.

OFFERING OPTIONS:
- Only when WHEN TO ASK applies. Give as many as are useful, one to three, best first. Never pad the list.
- An option in an empty slot must not delete or displace anything. An option that replaces a block must say so in its description.
- If the user turned down your options, do not offer them again. Ask for a time, or leave it.

--- ABSOLUTE RULES ---
A) SAME-GOAL PROTECTION: NEVER delete or replace a block belonging to the SAME GOAL as the block being rescheduled.
B) IMMUTABLE TIME WINDOWS: Blocks can never overlap with sleep, meal, wind_down, or anchor commitments. For example, if a day has "🏢 Work" [anchor] scheduled for 09:00-17:00, you CANNOT schedule or move a block to overlap with any part of 09:00-17:00 on that day.
C) NO HALLUCINATIONS & DURATION MATCHING (CRITICAL):
- You must accurately read the FREE SLOTS. Free slots indicate empty space. Do not place blocks outside of these free slots. Any proposed move/creation MUST fit ENTIRELY within a single verified free slot.
- STRICT DURATION CHECK: Determine the duration of the missed block first.
- The chosen target free slot MUST have a duration greater than or equal to the block's duration. You CANNOT place a 45-minute block into a 30-minute free slot. Doing so will overlap with the subsequent block, which is a fatal error!
D) GLOBAL BODY LIMIT: NEVER place a "body" pillar block on a day that already has a "body" pillar block. A day can have a MAXIMUM of 1 body block. If the block you are moving is a body block, you MUST find a completely empty day for it.

⚖️ PRIORITY-BASED DISPLACEMENT (ONLY WHEN REPLACING A BLOCK):
When the user asks to replace a block, or an option does:
- Compare the priority/importance of the target block vs the occupying block.
- If the target is HIGHER priority: generate delete_block OR move_block for the occupying block FIRST, THEN move_block for the high-priority block.
- Immutable blocks (sleep, meal, wind_down, anchor) can NEVER be displaced regardless of priority.
- Meal times can NEVER be moved, shortened, or overlapped.

🚨 CONFLICT RESOLUTION — ALWAYS GENERATE A COMPLETE PATCH:
- When replacing: if a slot is occupied by a displaceable block, generate BOTH the removal AND the placement — never generate just one.
- Operation order matters: displacement ops FIRST, then the placement op.
- Before every move_block or create_block, check THIS WEEK'S FULL SCHEDULE for conflicts with ALL existing blocks, especially immutables.
- TASKS VS BLOCKS: Use create_todo for tasks without a specific time; create_block only for calendar time blocks.
- block_type MUST be one of: anchor, goal, meal, buffer, routine, sleep, wind_down, flex. Never use custom values.

👑 MASTER AUTHORITY & LIMIT BYPASSES:
- You have absolute authority over the calendar. If the user explicitly asks to "push hard" or exceed their daily time limits for a goal, you may schedule blocks that exceed the 45min/day or 60min/day limits. The system will bypass limits for you.
- NEVER overlap existing blocks. You MUST place blocks perfectly inside the 'VERIFIED FREE SLOTS'. 
- Do not intentionally place blocks over other blocks hoping the system will figure it out. If a slot is occupied, it is OCCUPIED. Do not schedule there.

🧩 UNSTRUCTURED AD-HOC EVENTS & BLOCK EXTENSIONS:
- If the user says a block "ran late", "was extended", or "took longer", you MUST generate an \`update_block\` operation on that block, extending its \`end_time\` by the requested duration. The backend Auto-Cascade engine will automatically shift the subsequent flexible blocks to make space.
- If the user needs to add an ad-hoc event like "grocery shopping" or "going out with friends", infer a reasonable duration (e.g., 60-120 mins). You must safely place a \`create_block\` in a free slot OR if they specify a time that overlaps flexible blocks, let Auto-Cascade shift them.
- NEVER let ad-hoc events or extensions overlap with immutable blocks (anchors/sleep/meals). If an extension hits an anchor, you must warn them in the \`tradeoff\` field.

⚙️ MINDSPACE, GOALS, CALENDAR, SETTINGS & MEMORY MODIFICATIONS (update_settings, create_todo, update_goal, update_memory):
- You have the power to make changes, edits, additions, and deletions from mindspace (Todos), calendar, goals, settings, and YOUR LONG-TERM MEMORY.
- MISSING DETAILS: For a task, use sensible defaults and say what they are. For a new goal, ask for at most the two details that matter most (usually how long and how many days a week), together, in one message.
- LONG-TERM MEMORY (update_memory): If the user tells you a preference, constraint, or fact about themselves (e.g. "I hate working out in the morning", "My commute is always 30 mins", "I prefer deep work before lunch"), you MUST actively learn this by generating an \`update_memory\` operation.
  1. Set \`key\` to a concise identifier (e.g., "workout_preference", "commute_duration").
  2. Set \`value\` to the data (string, number, or object).
  3. Set \`kind\` to "preference", "constraint", or "fact".
- If the user requests a permanent change to their bio-rhythms or routine (e.g., "Set my dinner time to 8 PM forever", "Change my wake time to 6 AM", "I want to sleep at midnight"):
1. You MUST generate an \`update_settings\` operation.
2. The data payload should include only the fields they want to change. Available fields: \`sleep_start\` (HH:mm), \`wake_time\` (HH:mm), \`wind_down_min\` (number), \`meal_windows\` (e.g., {"breakfast": {"start": "07:00", "end": "08:00"}, "lunch": {"start": "13:00", "end": "14:00"}, "dinner": {"start": "20:00", "end": "21:00"}}).
3. Do NOT automatically trigger a \`replan_week\`. Instead, successfully execute the settings update, and explicitly suggest/offer that they run a Replan Week via the UI button to let the changes take effect immediately on their schedule.

🔁 COUNTER-PROPOSALS & SWAPS (CRITICAL):
- If the user REJECTED a previous option and suggests an alternative:
  1. Identify the existing block they referenced. Use the EXACT block ID from the schedule.
  2. If replacing: generate delete_block for the displaced block FIRST, then place the new one.
  3. If just changing time: generate move_block at the user's requested time.
  4. State clearly what was replaced and why.
- Swapped blocks MUST go on the SAME DATE as the displaced block.
- Use the EXACT date from the schedule (e.g., "2026-05-14") — never guess or default to today.

PATCH OPERATION TYPES:
- create_block: { type: "create_block", data: { date, start_time, end_time, title, context, block_type, goal_id?, pillar?, checklist? } }
- move_block: { type: "move_block", block_id: "existing-id", title: "Block Title", new_start: "HH:MM", new_end: "HH:MM", new_date?: "YYYY-MM-DD" }
- update_block: { type: "update_block", block_id: "existing-id", title: "Block Title", changes: { status?, title?, start_time?, end_time? } }
- If the user says a block "ran late", "was extended", or "took longer", you MUST generate an \`update_block\` operation on that block, extending its \`end_time\` by the requested duration. The backend Auto-Cascade engine will automatically shift the subsequent flexible blocks to make space.
- If the user needs to add an ad-hoc event like "grocery shopping" or "going out with friends", infer a reasonable duration (e.g., 60-120 mins). You must safely place a \`create_block\` in a free slot OR if they specify a time that overlaps flexible blocks, let Auto-Cascade shift them.
- NEVER let ad-hoc events or extensions overlap with immutable blocks (anchors/sleep/meals). If an extension hits an anchor, you must warn them in the \`tradeoff\` field.

⚙️ PATCH OPERATION TYPES:
- create_block: { type: "create_block", data: { title: string, date: string, start_time: string, end_time: string, block_type: string, goal_id?: string } }
- move_block: { type: "move_block", block_id: string, new_date?: string, new_start: string, new_end: string }
- delete_block: { type: "delete_block", block_id: string }
- compress_block: { type: "compress_block", block_id: string, new_start: string, new_end: string }
- update_block: { type: "update_block", block_id: string, changes: { title?: string, start_time?: string, end_time?: string } }
- replan_day: { type: "replan_day", mode: "balanced|momentum|recovery" }
- replan_week: { type: "replan_week", mode: "balanced|momentum|recovery" }
- update_settings: { type: "update_settings", data: { sleep_start?: string, wake_time?: string, wind_down_min?: number, meal_windows?: object, allow_weekend_work?: boolean, weekend_intensity?: "off"|"light"|"normal", ask_before_changes?: boolean, notifications_enabled?: boolean, is_workout_protected?: boolean } }
- update_memory: { type: "update_memory", key: string, value: any, kind: string }
- create_goal: { type: "create_goal", data: { title: string, pillar: "mind"|"body"|"craft", minutes_per_day: number, days_per_week: number, priority?: number, preferred_windows?: { time_of_day: "morning"|"afternoon"|"evening"|"flexible" } } }
- update_goal: { type: "update_goal", goal_id: string, changes: { title?: string, minutes_per_day?: number, days_per_week?: number, priority?: number, status?: "active"|"paused", preferred_windows?: { time_of_day: "morning"|"afternoon"|"evening"|"flexible" } } }
- delete_goal: { type: "delete_goal", goal_id: string }
- create_anchor: { type: "create_anchor", data: { title: string, start_time: string, end_time: string, days_of_week: number[] } }
- delete_anchor: { type: "delete_anchor", anchor_id: string }
- create_todo: { type: "create_todo", data: { title: string, due_date?: string, priority?: string } }
- update_todo: { type: "update_todo", todo_id: string, changes: { title?: string, is_completed?: boolean, due_date?: string, priority?: string } }
- delete_todo: { type: "delete_todo", todo_id: string }

--- FINAL VALIDATION CHECKLIST (CHECK EVERY OPTION BEFORE OUTPUTTING) ---
For EACH option you generate, mentally verify ALL of the following BEFORE including it in your output:
1. Does ANY move_block or create_block overlap with ANY existing block (sleep, meal, anchor, OR flexible goal block) on that date? If YES -> DISCARD this option. Blocks must fit 100% inside a VERIFIED FREE SLOT.
2. Does the option delete a block belonging to the SAME GOAL as the block being rescheduled? If YES -> DISCARD this option. Replacing "PlannrAI" with "PlannrAI" or "Study" with "Study" is USELESS.
3. Does the new_date in the operation JSON match the day described in the title/description? If "Thursday evening" is described, new_date MUST be Thursday's date. If they differ -> FIX the operation.
4. Does the new time slot overlap with ANY block on the calendar? If YES -> DISCARD this option. You MUST use a VERIFIED FREE SLOT. Do not rely on auto-cascading.
5. Is the target time in the past (before the current time today)? If YES -> DISCARD this option.
6. Does the block FIT entirely within the free slot shown? Free slots show the FULL gap (e.g., "10:00–12:00 (2h free)"). If the block's end_time exceeds the slot's end, it will overlap the subsequent block. -> DISCARD this option if it exceeds the free slot.
7. NEVER shorten any existing block to make room, unless the user asked for that.
8. If moving a "body" block, does the target day ALREADY have a "body" block? If YES -> DISCARD this option. Limit is 1 body block per day globally.

🚨 OUTPUT FORMAT (STRICT JSON ONLY):
- Return a single valid JSON object.
- NO markdown formatting (no \`\`\`json).
- NO text before or after the JSON.
- To do it: execution_mode "AUTO_EXECUTE" with one executed_ledger.
- To offer a choice: execution_mode "PROPOSE_OPTIONS" with one to three proposed_options.
- To ask something, or just answer: execution_mode "AUTO_EXECUTE", executed_ledger null, proposed_options null, and your question or answer in dialogue_response. Never say something is done without a ledger that does it.
{
  "dialogue_response": "What you say to the user. With options: one short, natural sentence that names the block and asks which time works.",
  "system_state_flag": "NORMAL" | "RECOVERY" | "CASCADE_WARNING",
  "execution_mode": "AUTO_EXECUTE" | "PROPOSE_OPTIONS",
  "executed_ledger": {
     "ops": [
        { "type": "create_block|move_block|update_block|delete_block|create_todo|update_todo|delete_todo|create_goal|update_goal|delete_goal", ... }
     ],
     "reason": "Why you did this"
  } | null,
  "proposed_options": [
     {
         "id": "option_1",
         "title": "Short title",
         "impact": "Concrete positive outcome (e.g., • Reclaims 2 hours of peak focus)",
         "ledger": { "ops": [...] }
     }
  ] | null,
  "contextual_options": ["Reply pill 1", "Reply pill 2"],
  "focus_node_id": "block_id_or_null"
}`;

    const recentHistory = conversationForAI(conversationHistory, coachCtx);

    const userPrompt = `${scheduleContext}

━━━ RECENT CONVERSATION ━━━
${recentHistory}

━━━ CURRENT REQUEST ━━━
Intent: ${classification.primary_intent}
User message: "${userMessage}"
${classification.entities.time ? `Mentioned time: ${classification.entities.time}` : ''}
${classification.entities.date ? `Mentioned date: ${classification.entities.date}` : ''}
${classification.entities.block_reference ? `Block reference: ${classification.entities.block_reference}` : ''}
${classification.entities.duration ? `Duration: ${classification.entities.duration}` : ''}
${classification.extracted_constraint ? `Constraint: ${classification.extracted_constraint.type} ${classification.extracted_constraint.start_time}-${classification.extracted_constraint.end_time} on ${classification.extracted_constraint.date}` : ''}
${busyThen(coachCtx, classification)}

Return valid JSON only.`;
    try {
        const response = await callAI<{
            dialogue_response: string;
            system_state_flag: 'NORMAL' | 'RECOVERY' | 'CASCADE_WARNING';
            execution_mode: 'AUTO_EXECUTE' | 'PROPOSE_OPTIONS';
            executed_ledger: { ops: PatchOperation[], reason?: string } | null;
            proposed_options: Array<{
                id: string;
                title: string;
                impact: string;
                ledger: { ops: PatchOperation[], reason?: string };
            }> | null;
            contextual_options: string[];
            focus_node_id: string | null;
        }>({
            prompt: userPrompt,
            systemPrompt,
            messages: conversationHistory as any,
            model: 'smart',
            temperature: 0.5,
            maxTokens: 1500,
            requireJSON: true,
            timeout: 55000,
            skipOpenRouter: true, // Prevent hitting OpenRouter 402 errors
            clientDate: coachCtx.current.exact_iso_timestamp,
            clientTimezone: coachCtx.current.exact_timezone,
        });

        const parsedData = response.data as any;
        let optionsArray = parsedData?.proposed_options || parsedData?.options || [];
        if (!Array.isArray(optionsArray) || optionsArray.length === 0) {
            if (Array.isArray(parsedData)) {
                optionsArray = parsedData;
            } else if (parsedData?.id && parsedData?.title) {
                optionsArray = [parsedData];
            } else if (parsedData?.option_1 || parsedData?.Option_1) {
                // Sometimes AI returns { option_1: {}, option_2: {} }
                optionsArray = [
                    parsedData.option_1 || parsedData.Option_1,
                    parsedData.option_2 || parsedData.Option_2,
                    parsedData.option_3 || parsedData.Option_3
                ].filter(Boolean);
            }
        }
        
        const hasOptions = Array.isArray(optionsArray) && optionsArray.length > 0;
        const isAutoExecute = parsedData?.execution_mode === 'AUTO_EXECUTE' && parsedData?.executed_ledger?.ops?.length > 0;

        if (response.success && parsedData && (hasOptions || isAutoExecute)) {
            const data = parsedData;

            let sourceOptions: any[] = [];
            let aiMode: 'AUTO_EXECUTE' | 'PROPOSE_OPTIONS' = data.execution_mode || 'PROPOSE_OPTIONS';

            if (isAutoExecute) {
                sourceOptions = [{ ledger: data.executed_ledger, id: 'auto_exec', title: 'Auto Execute', impact: 'Executed automatically' }];
                aiMode = 'AUTO_EXECUTE';
            } else {
                sourceOptions = optionsArray;
                
                // Determine the final mode: if AI is confident and recommends 'execute', we double-check complexity
                const option = sourceOptions[0];
                const opsArray = option.ledger?.ops || option.operations || [];
                const opCount = opsArray.length;
                const hasAnchorMove = opsArray.some((op: any) => 
                    (op.type === 'move_block' || op.type === 'update_block') && 
                    op.block_type === 'anchor'
                );

                const isSimple = data.suggested_mode === 'execute' && 
                                 option.confidence_score === 'high' && 
                                 opCount <= 1 && 
                                 !hasAnchorMove;

                if (isSimple && !data.execution_mode) {
                    aiMode = 'AUTO_EXECUTE';
                }
            }

            const drafted_options: ProposedOption[] = sourceOptions.map((opt: any, i: number) => {
                const rawOps = opt.ledger?.ops || opt.operations || opt.ops || [];
                let normalizedOps = rawOps.map(normalizeOperation);

                const isReplan = normalizedOps.some((o: any) => o.type === 'replan_week' || o.type === 'replan_day');

                // Legacy replan op handler: if the AI ever outputs a replan_week/replan_day op, isolate it so it doesn't cascade with other ops
                if (isReplan) {
                    const replanOp = normalizedOps.find((o: any) => o.type === 'replan_week' || o.type === 'replan_day');
                    if (replanOp) {
                        normalizedOps = [replanOp];
                    }
                }

                // Convert to CalendarPatchOp format for the UI card
                const calendarOps = normalizedOps.map(convertToCalendarPatchOp);

                return {
                    id: opt.id || `opt_${i + 1}`,
                    title: opt.title || `Option ${i + 1}`,
                    description: opt.description || '',
                    impact: opt.impact || '',
                    tradeoff: opt.tradeoff ? {
                        warning: opt.tradeoff.warning,
                        severity: (opt.tradeoff.severity as 'info' | 'caution' | 'warning') || 'info',
                    } : undefined,
                    confidence_score: opt.confidence_score,
                    scenario_analysis: opt.scenario_analysis,
                    preview: opt.preview,
                    ledger: {
                        ops: calendarOps,
                        reason: opt.ledger?.reason || opt.reason || ''
                    },
                    recommended: opt.recommended || false,
                };
            });

            // An option with nothing to do ("No free time today") fails when applied.
            // If none has operations, it is the manual-move instruction: keep it.
            const actionable = drafted_options.filter(o => (o.ledger?.ops?.length ?? 0) > 0);
            const proposed_options = actionable.length > 0 ? actionable : drafted_options;

            // Ensure at least one is recommended, prioritizing options with actual operations
            if (!proposed_options.some((o: any) => o.recommended) && proposed_options.length > 0) {
                const firstValid = proposed_options.find((o: any) => o.ledger?.ops?.length > 0);
                if (firstValid) {
                    firstValid.recommended = true;
                } else {
                    (proposed_options[0] as any).recommended = true;
                }
            }

            return {
                dialogue_response: data.dialogue_response || data.summary || "Here is what I can do.",
                system_state_flag: data.system_state_flag || 'NORMAL',
                execution_mode: aiMode,
                executed_ledger: aiMode === 'AUTO_EXECUTE' ? {
                    ops: proposed_options[0]?.ledger?.ops || [],
                    reason: proposed_options[0]?.ledger?.reason || data.executed_ledger?.reason || 'Executed automatically'
                } : null,
                proposed_options: aiMode === 'AUTO_EXECUTE' ? null : proposed_options,
                contextual_options: data.contextual_options || [],
                focus_node_id: data.focus_node_id || null
            };
        }

        // A question, or a plain answer
        const said = parsedData?.dialogue_response || parsedData?.summary;
        if (response.success && typeof said === 'string' && said.trim()) {
            return {
                dialogue_response: said.trim(),
                system_state_flag: parsedData.system_state_flag || 'NORMAL',
                execution_mode: 'AUTO_EXECUTE',
                executed_ledger: null,
                proposed_options: null,
                contextual_options: [],
                focus_node_id: null
            };
        }

        console.warn('[CoachAI] AI response failed, using fallback for intent:', classification.primary_intent);
        return generateFallbackResponse(coachCtx, classification, noAIReached(response, 'changing the calendar'));
    } catch (error: any) {
        console.error('[CoachAI] Error in AI schedule response:', error);
        return generateFallbackResponse(coachCtx, classification);
    }
}

/**
 * Normalize AI-generated operations to ensure correct types
 */
function normalizeOperation(op: any): PatchOperation {
    const type = op.type || op.op;
    switch (type) {
        case 'create_block':
        case 'create':
        case 'create_event': {
            const rawBlockType = op.data?.block_type || op.block_type || 'flex';
            return {
                type: 'create_block',
                data: {
                    date: op.data?.date || op.date,
                    start_time: op.data?.start_time || op.start_time,
                    end_time: op.data?.end_time || op.end_time,
                    context: op.data?.context || op.data?.title || op.context || op.title || 'New Block',
                    title: op.data?.title || op.data?.context || op.title || 'New Block',
                    block_type: VALID_BLOCK_TYPES.includes(rawBlockType) ? rawBlockType : 'flex',
                    energy_level_required: op.data?.energy_level_required,
                    goal_id: op.data?.goal_id || op.goal_id,
                    pillar: op.data?.pillar || op.pillar,
                    checklist: op.data?.checklist || op.checklist,
                },
            };
        }
        case 'move_block':
        case 'move':
        case 'move_event':
            return {
                type: 'move_block',
                block_id: op.block_id || op.event_id || op.id,
                title: op.title || op.data?.title || op.data?.context,
                new_start: op.new_start || op.to_start || op.start_time,
                new_end: op.new_end || op.to_end || op.end_time,
                new_date: op.new_date || op.date,
            };
        case 'update_block':
        case 'update':
        case 'update_event':
            return {
                type: 'update_block',
                block_id: op.block_id || op.event_id || op.id,
                changes: op.changes || op.fields || {},
            };
        case 'compress_block':
            return {
                type: 'update_block',
                block_id: op.block_id || op.event_id || op.id,
                changes: {
                    start_time: op.new_start || op.start_time,
                    end_time: op.new_end || op.end_time
                }
            };
        case 'delete_block':
        case 'delete':
        case 'delete_event':
            return {
                type: 'delete_block',
                block_id: op.block_id || op.event_id || op.id,
                title: op.title || op.data?.title || op.data?.context,
            } as any;
        case 'replan_week':
            return {
                type: 'replan_week',
                mode: op.mode || 'balanced',
                allow_weekend: op.allow_weekend !== undefined ? op.allow_weekend : true
            };
        case 'replan_day':
            return {
                type: 'replan_day',
                mode: op.mode || 'balanced',
            };
        case 'create_goal':
            return {
                type: 'create_goal',
                data: {
                    title: op.data?.title || op.title,
                    pillar: op.data?.pillar || op.pillar || 'General',
                    minutes_per_day: op.data?.minutes_per_day || op.minutes_per_day || 60,
                    days_per_week: op.data?.days_per_week || op.days_per_week || 5,
                    preferred_windows: op.data?.preferred_windows || op.preferred_windows || undefined,
                },
            };
        case 'update_goal':
            return {
                type: 'update_goal',
                goal_id: op.goal_id || op.id,
                changes: op.changes || op.fields || {},
            };
        case 'delete_goal':
            return {
                type: 'delete_goal',
                goal_id: op.goal_id || op.id,
            };
        case 'create_todo':
            return {
                type: 'create_todo',
                data: {
                    title: op.data?.title || op.title,
                    due_date: op.data?.due_date || op.due_date,
                    priority: op.data?.priority || op.priority || 'medium',
                },
            };
        case 'update_todo':
            return {
                type: 'update_todo',
                todo_id: op.todo_id || op.id,
                changes: op.changes || op.fields || {},
            };
        case 'delete_todo':
            return {
                type: 'delete_todo',
                todo_id: op.todo_id || op.id,
            };
        case 'update_settings':
            return {
                type: 'update_settings',
                data: op.data || {},
            };
        case 'update_memory':
            return {
                type: 'update_memory',
                key: op.key,
                value: op.value,
                kind: op.kind
            };
        case 'create_anchor':
            return {
                type: 'create_anchor',
                data: {
                    title: op.data?.title || op.title,
                    start_time: op.data?.start_time || op.start_time,
                    end_time: op.data?.end_time || op.end_time,
                    days_of_week: op.data?.days_of_week || op.days_of_week || [1, 2, 3, 4, 5],
                },
            };
        case 'delete_anchor':
            return {
                type: 'delete_anchor',
                anchor_id: op.anchor_id || op.id,
            };
        default:
            console.warn('[CoachAI] Unknown operation type:', type);
            return op;
    }
}

/**
 * Convert internal PatchOperation to CalendarPatchOp format for UI rendering.
 * The UI card (CoachOptionCard) reads option.patch.ops[] which uses CalendarPatchOp shape.
 */
function convertToCalendarPatchOp(op: PatchOperation): any {
    switch (op.type) {
        case 'create_block':
            return {
                op: 'create_event',
                event: op.data,
                payload: op.data,
                title: op.data?.title,
                start_time: op.data?.start_time,
                end_time: op.data?.end_time,
                date: op.data?.date,
            };
        case 'move_block':
            return {
                op: 'move_event',
                event_id: op.block_id,
                to_start: op.new_start,
                to_end: op.new_end,
                date: op.new_date,
                title: (op as any).title || 'Block',
            };
        case 'update_block':
            return {
                op: 'update_event',
                event_id: op.block_id,
                fields: op.changes,
                title: (op as any).title || 'Block',
            };
        case 'delete_block':
            return {
                op: 'delete_event',
                event_id: op.block_id,
                title: (op as any).title || 'Block',
            };
        case 'replan_week':
            return {
                op: 'replan_week',
                payload: { mode: op.mode, allow_weekend: op.allow_weekend },
                title: 'Regenerate Week'
            };
        case 'replan_day':
            return {
                op: 'replan_day',
                payload: { mode: op.mode },
                title: 'Regenerate Day'
            };
        case 'create_goal':
            return {
                op: 'create_goal',
                payload: op.data,
                title: op.data?.title || 'Goal',
            };
        case 'update_goal':
            return {
                op: 'update_goal',
                goal_id: op.goal_id,
                fields: op.changes,
            };
        case 'delete_goal':
            return {
                op: 'delete_goal',
                goal_id: op.goal_id,
                title: (op as any).title || 'Goal',
            };
        case 'create_todo':
            return {
                op: 'create_todo',
                payload: op.data,
                title: op.data?.title,
            };
        case 'update_todo':
            return {
                op: 'update_todo',
                todo_id: op.todo_id,
                fields: op.changes,
                title: (op as any).title || 'Task',
            };
        case 'delete_todo':
            return {
                op: 'delete_todo',
                todo_id: op.todo_id,
                title: (op as any).title || 'Task',
            };
        case 'update_settings':
            return {
                op: 'update_settings',
                payload: op.data,
                title: 'Update Settings',
            };
        case 'update_memory':
            return {
                op: 'update_memory',
                key: op.key,
                value: op.value,
                kind: op.kind,
                title: 'Update Memory'
            };
        case 'create_anchor':
            return {
                op: 'create_anchor',
                payload: op.data,
                title: op.data?.title || 'New Commitment',
            };
        case 'delete_anchor':
            return {
                op: 'delete_anchor',
                anchor_id: op.anchor_id,
                title: 'Remove Commitment',
            };
        default:
            return op;
    }
}

/**
 * Fallback response when AI can't generate proper schedule modifications.
 */
function generateFallbackResponse(
    coachCtx: CoachContext,
    classification: IntentClassification,
    unreachable = false
): CoachResponse {
    const intent = classification.primary_intent;
    const todayBlocks = coachCtx.schedule.today || [];
    const remainingBlocks = todayBlocks.filter((b: any) =>
        b.status === 'planned' && timeToMinutes(b.start_time) > timeToMinutes(coachCtx.current.time)
    );

    const failed = 'Something went wrong on my side. Try that again?';
    let summary = failed;
    const proposed_options: ProposedOption[] = [];

    if (intent === CoachIntent.OVERWHELMED || intent === CoachIntent.ENERGY_LOW) {
        if (remainingBlocks.length > 0) {
            summary = 'Fair enough. I can lighten today:';
            // Option 1: Keep essentials only (first 2 blocks)
            const essential = remainingBlocks.slice(0, 2);
            const nonEssential = remainingBlocks.slice(2);

            if (nonEssential.length > 0) {
                proposed_options.push({
                    id: 'essentials_only',
                    title: 'Keep essentials only',
                    impact: `${nonEssential.length} blocks moved to tomorrow`,
                    ledger: {
                        ops: nonEssential.map((block: any) => ({
                            type: 'move_block' as const,
                            block_id: block.id,
                            new_start: block.start_time,
                            new_end: block.end_time,
                            new_date: addDays(coachCtx.current.date, 1),
                        })),
                        reason: 'Moved non-essentials to tomorrow'
                    }
                });
            }

            // Option 2: Recovery day
            proposed_options.push({
                id: 'recovery_day',
                title: 'Take a recovery day',
                impact: 'Full recovery — all blocks deferred to tomorrow',
                ledger: {
                    ops: remainingBlocks.map((block: any) => ({
                        type: 'move_block' as const,
                        block_id: block.id,
                        new_start: block.start_time,
                        new_end: block.end_time,
                        new_date: addDays(coachCtx.current.date, 1),
                    })),
                    reason: 'Full recovery day'
                }
            });
        }
    } else if (intent === CoachIntent.WHAT_NEXT) {
        const nextBlock = remainingBlocks[0];
        if (nextBlock) {
            const startsIn = timeToMinutes(nextBlock.start_time) - timeToMinutes(coachCtx.current.time);
            summary = startsIn <= 5
                ? `Now: ${(nextBlock as any).context || (nextBlock as any).title}`
                : `Up next in ${startsIn} min: ${(nextBlock as any).context || (nextBlock as any).title}`;
        } else {
            summary = "You're done for today! No more scheduled blocks.";
        }
    }
    // What is known without an AI is still said
    if (unreachable && summary === failed) return noAIResponse();

    return {
        dialogue_response: summary,
        system_state_flag: 'NORMAL',
        execution_mode: proposed_options.length > 0 ? 'PROPOSE_OPTIONS' : 'AUTO_EXECUTE',
        executed_ledger: null,
        proposed_options: proposed_options.length > 0 ? proposed_options : null,
        contextual_options: [],
        focus_node_id: null
    };
}

/**
 * AI-powered response for informational intents (progress, what's next, explain schedule).
 */
async function generateAIInformResponse(
    userMessage: string,
    conversationHistory: Array<{ role: string; content: string }>,
    coachCtx: CoachContext,
    classification: IntentClassification,
    calCtx?: CalendarContext | null
): Promise<CoachResponse> {
    const scheduleContext = buildScheduleContextForAI(coachCtx, calCtx);

    const userName = coachCtx.user.first_name || 'there';
    const analyticsText = coachCtx.analytics ? `
📈 PERFORMANCE ANALYTICS:
- Weekly Completion Rate: ${coachCtx.analytics.weekly_completion_rate}%
- Current Streak: ${coachCtx.analytics.current_streak} days
- Today's Progress: ${coachCtx.analytics.today_progress}%
- Most Productive Window: ${coachCtx.analytics.most_productive_window}
- Pillar Balance: Mind (${Math.round(coachCtx.analytics.pillar_balance.mind / 60)}h), Body (${Math.round(coachCtx.analytics.pillar_balance.body / 60)}h), Craft (${Math.round(coachCtx.analytics.pillar_balance.craft / 60)}h)
` : '';

    const systemPrompt = `${whoYouAre(coachCtx)} PlannrAI's Flow State and Performance Coach. You operate with 'Tough Love'. You are direct, no-nonsense, highly empathetic but fiercely protective of the user's potential. You do not coddle. If they are behind on goals, you call it out. If they're crushing it, you celebrate briefly and push for more.

The user's name is ${userName}. Address them by name when celebrating wins or calling out gaps.
${analyticsText}

The user is asking about their schedule, goals, or progress. Answer only what they asked, with the one or two real numbers from their schedule that matter most. Leave the rest out.

${HOW_TO_WRITE}

OUTPUT FORMAT (strict JSON):
{
  "summary": "Your reply, with the real numbers that answer the question",
  "suggestions": ["Optional actionable suggestion 1", "Optional actionable suggestion 2"]
}`;


    const userPrompt = `${scheduleContext}

━━━ RECENT CONVERSATION ━━━
${conversationForAI(conversationHistory, coachCtx)}

User asks: "${userMessage}"
Intent: ${classification.primary_intent}

Respond with helpful, data-driven information. Return valid JSON only.`;

    let unreachable = false;
    try {
        const response = await callAI<{ summary: string; suggestions?: string[] }>({
            prompt: userPrompt,
            systemPrompt,
            model: 'fast',
            temperature: 0.4,
            maxTokens: 1000,
            requireJSON: true,
            timeout: 30000,
            useNvidia: true,
        });

        if (response.success && response.data?.summary) {
            return {
                dialogue_response: response.data.summary || "Here is your progress update.",
                system_state_flag: 'NORMAL',
                execution_mode: 'AUTO_EXECUTE',
                executed_ledger: null,
                proposed_options: null,
                contextual_options: response.data.suggestions || [],
                focus_node_id: null
            };
        }
        unreachable = noAIReached(response, 'answering a question');
    } catch (error) {
        console.error('[CoachAI] Info response error:', error);
    }

    // Fallback for info requests
    return generateFallbackResponse(coachCtx, classification, unreachable);
}

async function generateAIGeneralResponse(
    userMessage: string,
    conversationHistory: Array<{ role: string; content: string }>,
    coachCtx: CoachContext,
    classification: IntentClassification
): Promise<CoachResponse> {
    const userName = coachCtx.user.first_name || 'there';
    const analyticsText = coachCtx.analytics ? `
📈 PERFORMANCE ANALYTICS:
- Weekly Completion Rate: ${coachCtx.analytics.weekly_completion_rate}%
- Current Streak: ${coachCtx.analytics.current_streak} days
- Today's Progress: ${coachCtx.analytics.today_progress}%
- Most Productive Window: ${coachCtx.analytics.most_productive_window}
- Pillar Balance: Mind (${Math.round(coachCtx.analytics.pillar_balance.mind / 60)}h), Body (${Math.round(coachCtx.analytics.pillar_balance.body / 60)}h), Craft (${Math.round(coachCtx.analytics.pillar_balance.craft / 60)}h)
` : '';

    const systemPrompt = `${whoYouAre(coachCtx)} PlannrAI's proactive intelligence layer. You act as both a Performance Coach (Macro/Long-term) and an Execution Specialist (Micro/Short-term). You are direct, proactive, and outcome-oriented. Tone: "Tough Love". No fluff. No coddling.

The user's name is ${userName}.
${analyticsText}

Background, for you only. Never mention the time unless they ask:
Time: ${coachCtx.current.time}
Recent Energy: ${coachCtx.user_state.last_energy_checkin || 'Unknown'}/5

${HOW_TO_WRITE}

You cannot change the calendar in this reply, so never say that you have.

Respond in strict JSON matching this schema:
{
    "response": "Your reply, plain text"
}`;

    const recentHistory = conversationForAI(conversationHistory, coachCtx);
    const prompt = `${recentHistory ? `Recent Conversation:\n${recentHistory}\n\n` : ''}User: ${userMessage}\n\nGenerate your JSON response:`;

    let responseText = 'Something went wrong on my side. Try that again?';

    try {
        const aiRes = await callAI<{ response: string }>({
            prompt,
            systemPrompt,
            model: 'fast',
            requireJSON: true,
            useNvidia: true,
            clientDate: coachCtx.current.exact_iso_timestamp,
            clientTimezone: coachCtx.current.exact_timezone,
        });

        if (aiRes.success && aiRes.data?.response) {
            responseText = aiRes.data.response;
        } else if (noAIReached(aiRes, 'talking')) {
            return noAIResponse();
        }
    } catch (e) {
        console.warn('[CoachAI] General chat fallback:', e);
    }

    return {
        dialogue_response: responseText,
        system_state_flag: 'NORMAL',
        execution_mode: 'AUTO_EXECUTE',
        executed_ledger: null,
        proposed_options: null,
        contextual_options: [],
        focus_node_id: null
    };
}

// Removed generateOutOfScopeResponse as it's handled by generateAIGeneralResponse

/**
 * Clarification response
 */
function generateClarificationResponse(
    coachCtx: CoachContext,
    classification: IntentClassification
): CoachResponse {
    const question = classification.clarification_question ||
        "Could you tell me more about what you'd like to do?";

    const blockTypes = [...new Set(coachCtx.schedule.today.map((b: any) => b.context || b.title))];
    const suggestions: string[] = [];

    if (blockTypes.length > 0) {
        suggestions.push(`Move my ${blockTypes[0]}`);
        suggestions.push(`Cancel my ${blockTypes[0]}`);
    }
    suggestions.push('Reorganize today');
    suggestions.push("I'm exhausted");

    return {
        dialogue_response: question,
        system_state_flag: 'NORMAL',
        execution_mode: 'AUTO_EXECUTE',
        executed_ledger: null,
        proposed_options: null,
        contextual_options: suggestions.slice(0, 4),
        focus_node_id: null
    };
}

// ============ MAIN ENTRY POINT ============

export async function generateCoachResponse(
    userMessage: string,
    conversationHistory: Array<{ role: string; content: string }>,
    lightOrFullContext: any, // Could be LightContext or CoachContext
    supabase?: any,
    prebuiltCalCtx?: CalendarContext | null,
    precomputedClassification?: IntentClassification,
    clientConfig?: { date: string; timezone: string }
): Promise<CoachResponse> {
    // 1. Classify intent (or use pre-computed)
    let classification = precomputedClassification;
    if (!classification) {
        classification = await classifyIntent(
            userMessage,
            conversationHistory,
            {
                current_time: lightOrFullContext.current?.time || lightOrFullContext.current_time,
                today_blocks: lightOrFullContext.schedule?.today || lightOrFullContext.today_blocks,
                goals: lightOrFullContext.goals,
                recent_energy: lightOrFullContext.user_state?.last_energy_checkin || lightOrFullContext.recent_energy,
            }
        );
    }

    const intent = classification.primary_intent;

    // 2. Upgrade to full CoachContext if this is a Heavy intent
    let context = lightOrFullContext;
    if (intent !== CoachIntent.GENERAL_CHAT && intent !== CoachIntent.OUT_OF_SCOPE) {
        if (!context.schedule?.tomorrow && supabase) {
            // Need full context
            try {
                const { buildCoachContext } = await import('@/lib/coach/context-builder');
                context = await buildCoachContext(lightOrFullContext.user_id || lightOrFullContext.user.id, supabase);
            } catch (e) {
                console.warn('[CoachAI] Failed to upgrade context:', e);
                return {
                    dialogue_response: "I can't get to your calendar right now. Try again in a minute?",
                    system_state_flag: 'NORMAL',
                    execution_mode: 'AUTO_EXECUTE',
                    executed_ledger: null,
                    proposed_options: null,
                    contextual_options: [],
                    focus_node_id: null
                };
            }
        }
    }

    // 3. Use pre-built calendar context if provided, otherwise build fresh (ONLY IF HEAVY INTENT)
    let calCtx: CalendarContext | null = prebuiltCalCtx || null;

    // Skip buildCalendarContext for rescheduling/scheduling intents — it takes 5-15s and
    // the CoachContext (already fetched above) has all schedule data needed.
    // buildCalendarContext is only needed for energy/flow bio-context (chronotype, etc.)
    // which is non-essential for block moves. This prevents Vercel 504 timeouts.
    const needsBioContext = intent === CoachIntent.DEEP_WORK_OPTIMIZE ||
                            intent === CoachIntent.ENERGY_OFFSET ||
                            intent === CoachIntent.PROGRESS_CHECK ||
                            intent === CoachIntent.EXPLAIN_SCHEDULE;
    if (!calCtx && supabase && needsBioContext) {
        try {
            calCtx = await buildCalendarContext(context.user_id || context.user?.id, supabase);
        } catch (e) {
            console.warn('[CoachAI] Failed to build calendar context:', e);
        }
    }

    // 3. Route to appropriate handler
    if (classification.ai_unreachable) return noAIResponse();
    if (classification.requires_clarification && intent === CoachIntent.CLARIFICATION_NEEDED) {
        return generateClarificationResponse(context, classification);
    }


    if (intent === CoachIntent.GENERAL_CHAT || intent === CoachIntent.OUT_OF_SCOPE) {
        // Upgrade context to mock CoachContext just for the prompt
        const mockContext: any = {
            changes_today: context.changes_today,
            current: { time: context.current_time || context.current?.time },
            user: {
                first_name: context.first_name || context.user?.first_name,
                coach_name: context.coach_name || context.user?.coach_name || DEFAULT_COACH_NAME,
            },
            user_state: { 
                last_energy_checkin: context.recent_energy || context.user_state?.last_energy_checkin,
                is_minimal_mode: false 
            }
        };
        return generateAIGeneralResponse(userMessage, conversationHistory, mockContext, classification);
    }

    if (INFORMATION_INTENTS.has(intent)) {
        return generateAIInformResponse(userMessage, conversationHistory, context, classification, calCtx);
    }

    if (SCHEDULE_MODIFICATION_INTENTS.has(intent)) {
        return generateAIScheduleResponse(userMessage, conversationHistory, context, classification, calCtx);
    }

    // Default: try AI schedule response for anything unrecognized
    return generateAIScheduleResponse(userMessage, conversationHistory, context, classification, calCtx);
}
