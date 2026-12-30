
import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { format, startOfWeek } from 'date-fns';
import { asking, freshAhead, keepAhead } from '@/lib/ahead';
import { apiClient } from '@/lib/api-client';
import { useComeBack } from '@/hooks/use-come-back';
import { lateAnswers } from '@/lib/late-answers';
import type { ScheduleBlock, Goal, Commitment, HabitStack } from '@/types/database';
import { useToast } from '@/components/ui/toast';
import { useAppEvent } from '@/lib/events';
import { weekOf } from '@/lib/calendar/days';
import { markAfterMove } from '@/lib/calendar/moved-block';
import { noRoomNote } from '@/lib/calendar/no-room';

export type ViewMode = 'grid' | 'agenda';

export interface CalendarState {
    blocks: (ScheduleBlock & { goal?: Goal })[];
    goals: Goal[];
    commitments: Commitment[];
    habitStacks: HabitStack[];
    inbox: ScheduleBlock[];
    isLoading: boolean;
    error: Error | null;
}

export interface ConflictError {
    conflict: boolean;
    options: any[];
    pendingAction: { type: 'create' | 'move'; payload: any };
}

/** A change can be refused in an answer that looks fine otherwise. */
function orThrow(answer: unknown, otherwise: string) {
    const { success, errors } = (answer ?? {}) as { success?: boolean; errors?: string[] };
    if (success !== false) return;
    throw new Error(refusal(errors) || otherwise);
}

/** Why, for a person. */
const refusal = (errors?: string[]) => /^Overlap/.test(errors?.[0] ?? '') ? 'Something is already at that time' : errors?.[0];

/** What the calendar shows of an answer. */
export const calendarAhead = (week: string, data: Awaited<ReturnType<typeof apiClient.schedule.summary>>) =>
    ({ week, blocks: data.blocks || [], goals: data.goals || [], commitments: data.commitments || [], habitStacks: data.habitStacks || [], inbox: data.inbox || [] });

/** The block as the server will save it: moved ahead, it loses the mark it had at its old time. */
function withChanges<B extends ScheduleBlock>(block: B, changes: Partial<ScheduleBlock>): B {
    const now = new Date();
    const mark = changes.status !== undefined ? {} : markAfterMove(block, { ...block, ...changes }, { date: format(now, 'yyyy-MM-dd'), time: format(now, 'HH:mm') });
    return { ...block, ...mark, ...changes };
}

export function useCalendar(initialDate: Date = new Date()) {
    const router = useRouter();
    const { showToast, showSuccess } = useToast();

    // View State
    const [selectedDate, setSelectedDate] = useState(initialDate);
    const [viewMode, setViewMode] = useState<ViewMode>('grid');

    // Data State
    // Fetched ahead, it is there at once, and asked for again behind it
    const [ahead] = useState(() => { const kept = freshAhead('calendar'); return kept?.week === weekOf(initialDate).start ? kept : undefined; });
    const [state, setState] = useState<CalendarState>({
        blocks: ahead?.blocks ?? [],
        goals: ahead?.goals ?? [],
        commitments: ahead?.commitments ?? [],
        habitStacks: ahead?.habitStacks ?? [],
        inbox: ahead?.inbox ?? [],
        isLoading: true,
        error: null
    });

    // Conflict State
    const [conflictError, setConflictError] = useState<ConflictError | null>(null);

    // AI Undo State
    const [lastUndoToken, setLastUndoToken] = useState<string | null>(null);
    const [isOptimizing, setIsOptimizing] = useState(false);
    const [isPlanning, setIsPlanning] = useState(false);
    // §5b: applying a plan writes ~40 blocks and refetches the whole week —
    // the longest phase of the operation, and it used to run with no flag set
    // anywhere, so the calendar sat unchanged with nothing on screen to say
    // why. The modal closed the instant Apply was pressed, so the whole
    // interaction read as "the button did nothing".
    const [isApplying, setIsApplying] = useState(false);



    /** The first day of the week in `blocks`. */
    const [loadedWeek, setLoadedWeek] = useState<string | null>(ahead?.week ?? null);
    const week = weekOf(selectedDate).start;

    // Whoever asks for a reload may be from a week that was left: a toast with Undo, or an answer that took long
    const shownDate = useRef(selectedDate);
    useEffect(() => { shownDate.current = selectedDate; }, [selectedDate]);
    const reload = useRef(() => {});
    const [late] = useState(() => lateAnswers(() => reload.current()));

    const loadData = useCallback(async (isQuiet?: unknown) => {
        const counts = late.ask();
        if (isQuiet !== true) setState(prev => ({ ...prev, isLoading: true }));
        try {
            const { start: startStr, end: endStr } = weekOf(shownDate.current);

            const asked = asking('calendar');
            const data = await apiClient.schedule.summary(startStr, endStr);
            if (!counts()) return;
            if (startStr === weekOf(new Date()).start) keepAhead('calendar', calendarAhead(startStr, data), asked);

            setState({
                blocks: data.blocks || [],
                goals: data.goals || [],
                commitments: data.commitments || [],
                habitStacks: data.habitStacks || [],
                inbox: data.inbox || [],
                isLoading: false,
                error: null
            });
            setLoadedWeek(startStr);
        } catch (e: any) {
            if (!counts()) return;
            console.error("Failed to load calendar", e);
            if (isQuiet === true) return;
            setState(prev => ({ ...prev, isLoading: false, error: e }));
            showToast("Failed to load schedule", "error");
        }
    }, [showToast, late]);
    useEffect(() => { reload.current = () => void loadData(); }, [loadData]);

    // Initial Load & Refresh on Date Change
    useEffect(() => {
        loadData();
    }, [loadData, selectedDate]);

    useComeBack(() => { if (!state.isLoading) void loadData(true); });

    // Listen for calendar-refresh events (from coach undo)
    useAppEvent('calendar-refresh', () => {
        loadData();
    });

    // Listen to Zustand graphVersion for global sync
    useEffect(() => {
        let isMounted = true;
        let unsub: () => void;
        import('@/stores').then(({ useSyncStore }) => {
            unsub = useSyncStore.subscribe((state, prevState) => {
                if (isMounted && state.graphVersion > prevState.graphVersion) {
                    loadData();
                }
            });
        });
        return () => {
            isMounted = false;
            if (unsub) unsub();
        };
    }, [loadData]);

    // --- Actions ---

    const autoPlace = async (blockId: string, durationMinutes: number) => {
        try {
            const dateStr = format(selectedDate, 'yyyy-MM-dd');
            await apiClient.schedule.autoPlace({ block_id: blockId, duration_minutes: durationMinutes, target_date: dateStr });
            showToast("Item scheduled", "success");
            await loadData();
        } catch (e: any) {
            showToast(e.message || "Failed to schedule item", "error");
        }
    };

    const refresh = async () => {
        await loadData();
    };

    const addBlock = async (blockData: { title: string; start_time: string; end_time: string; context?: string; is_locked?: boolean; date?: string }): Promise<boolean> => {
        const date = blockData.date || format(selectedDate, 'yyyy-MM-dd');
        try {
            orThrow(await apiClient.schedule.createBlock({
                date,
                title: blockData.title,
                start_time: blockData.start_time,
                end_time: blockData.end_time,
                context: blockData.context,
                is_locked: blockData.is_locked,
            }), 'Failed to add block');
            showToast("Block added", "success");
            await loadData();
            return true;
        } catch (e: any) {
            const conflictData = e.data?.error?.details || e.data;
            if (e.status === 409 && conflictData?.conflict) {
                const conflictPrompt = encodeURIComponent(`I just tried to add a block to my schedule but it conflicts. Please help me resolve the conflict for ${blockData.start_time}-${blockData.end_time}.`);
                router.push(`/app/coach?mode=strategic&prompt=${conflictPrompt}`);
                
                setConflictError({
                    conflict: true,
                    options: conflictData.resolution_options,
                    pendingAction: { type: 'create', payload: { ...blockData, date } }
                });
                return false;
            }
            showToast(e.message || e.data?.error?.message || "Failed to add block", "error");
            return false;
        }
    };

    const moveBlock = async (id: string, newStart: string, newEnd: string, newDate?: string) => {
        const targetDate = newDate || format(selectedDate, 'yyyy-MM-dd');

        // Snapshot only the single block being moved — not the whole array.
        // Reverting the whole array on failure used to clobber any other
        // block that had been optimistically moved by a second, concurrent
        // drag started while this request was still in flight (e.g. it
        // could snap a fully-succeeded second move back to its pre-drag
        // position for no reason related to this failure).
        const originalBlock = state.blocks.find(b => b.id === id);

        setState(prev => ({
            ...prev,
            blocks: prev.blocks.map(b => b.id === id ? withChanges(b, { start_time: newStart, end_time: newEnd, date: targetDate }) : b)
        }));

        try {
            const moved = await late.change(apiClient.schedule.moveBlock(id, targetDate, newStart, newEnd));
            const token = moved?.undo_token;
            showSuccess("Block moved", token ? () => void undoMove(token) : undefined);
        } catch (e: any) {
            // Revert only this block, leaving any other in-flight optimistic
            // updates untouched.
            if (originalBlock) {
                setState(prev => ({
                    ...prev,
                    blocks: prev.blocks.map(b => b.id === id ? originalBlock : b)
                }));
            }

            const conflictData = e.data?.error?.details || e.data;
            if (e.status === 409 && conflictData?.conflict) {
                // Intercept Conflict -> Auto-Open Coach
                const conflictPrompt = encodeURIComponent(`I just tried to move a block but it conflicts with my schedule. Please help me resolve the conflict for block ID: ${id} to ${newStart}-${newEnd}.`);
                router.push(`/app/coach?mode=strategic&prompt=${conflictPrompt}`);
                
                // Fallback (in case router fails or user goes back, we still have state)
                setConflictError({
                    conflict: true,
                    options: conflictData.resolution_options,
                    pendingAction: { type: 'move', payload: { id, newStart, newEnd, newDate: targetDate } }
                });
                return;
            }
            showToast(refusal(e.details?.errors) || e.message || "Failed to move block", "error");
        }
    };

    const undoMove = async (token: string) => {
        try {
            await apiClient.post('/api/calendar/undo', { token, keep_newer: true });
            showToast("Moved back", "success");
        } catch (e: any) {
            showToast(e.message || "Failed to undo", "error");
        }
        await loadData();
    };

    /** False when the change was refused, for example because something is already at the new time. */
    const updateBlock = async (id: string, updates: any): Promise<boolean> => {
        // Optimistic Update
        const original = state.blocks.find(b => b.id === id);
        setState(prev => ({
            ...prev,
            blocks: prev.blocks.map(b => b.id === id ? withChanges(b, updates) : b)
        }));

        try {
            orThrow(await late.change(apiClient.schedule.updateBlock(id, updates)), 'Failed to update block');
            showToast("Block updated", "success");
            return true;
        } catch (e: any) {
            // Revert only this one: another may have changed meanwhile
            if (original) setState(prev => ({ ...prev, blocks: prev.blocks.map(b => b.id === id ? original : b) }));
            showToast(e.message || "Failed to update block", "error");
            return false;
        }
    };

    /** False when it is still there. */
    const deleteBlock = async (id: string): Promise<boolean> => {
        // Check if this is a virtual anchor block
        if (id.startsWith('virt-cmt-')) {
            // Format: virt-cmt-{uuid}-{yyyy-mm-dd}
            // UUID is 36 chars (8-4-4-4-12), date is 10 chars (yyyy-mm-dd)
            // Use regex to extract reliably
            const match = id.match(/^virt-cmt-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-(\d{4}-\d{2}-\d{2})$/);
            if (match) {
                const cmtId = match[1];
                return deleteCommitment(cmtId);
            }
            // Fallback: try extracting by slicing off the last 10 chars (date)
            const fullSuffix = id.replace('virt-cmt-', '');
            const cmtId = fullSuffix.slice(0, -(10 + 1)); // -1 for the dash before date
            return deleteCommitment(cmtId);
        }
        // Block deletion of meal blocks (they're locked like anchors)
        const targetBlock = state.blocks.find(b => b.id === id);
        if (targetBlock?.block_type === 'meal') {
            showToast("Meal blocks are locked and can't be deleted", "error");
            return false;
        }

        // Regular block deletion
        setState(prev => ({
            ...prev,
            blocks: prev.blocks.filter(b => b.id !== id)
        }));

        try {
            orThrow(await late.change(apiClient.schedule.deleteBlock(id)), 'Failed to delete block');
            showToast("Block deleted", "success");
            return true;
        } catch (e: any) {
            // Back, unless another week is shown by now
            if (targetBlock) setState(prev => {
                const { start, end } = weekOf(shownDate.current);
                const belongs = targetBlock.date >= start && targetBlock.date <= end && !prev.blocks.some(b => b.id === id);
                return belongs ? { ...prev, blocks: [...prev.blocks, targetBlock] } : prev;
            });
            showToast(e.message || "Failed to delete block", "error");
            return false;
        }
    };

    const deleteCommitment = async (commitmentId: string): Promise<boolean> => {
        try {
            await apiClient.schedule.deleteCommitment(commitmentId);
            showToast("Commitment deleted permanently", "success");
            await loadData();
            return true;
        } catch (e: any) {
            showToast(e.message || "Failed to delete commitment", "error");
            return false;
        }
    };

    const createCommitment = async (data: { title: string; start_time: string; end_time: string; date: string }): Promise<boolean> => {
        try {
            await apiClient.schedule.createCommitment({
                title: data.title,
                start_time: data.start_time,
                end_time: data.end_time,
                days_of_week: [new Date(data.date + 'T12:00:00').getDay()]
            });
            showToast("Anchor created", "success");
            await loadData();
            return true;
        } catch (e: any) {
            showToast(e.message || "Failed to create anchor", "error");
            return false;
        }
    };

    // AI: Plan Week
    const planWeek = async (options: { mode: 'balanced' | 'momentum' | 'recovery', allow_weekend?: boolean }) => {
        setIsPlanning(true);
        try {
            const startStr = format(startOfWeek(selectedDate, { weekStartsOn: 1 }), 'yyyy-MM-dd');
            const res: any = await apiClient.schedule.planWeek({
                start_date: startStr,
                mode: options.mode,
                allow_weekend: options.allow_weekend ?? false
            });

            // We no longer get changes directly, we get options.
            // Return the options and summary to the UI to render the selection modal.
            return {
                summary: res.plan_summary,
                options: res.options || [],
                warnings: res.warnings || [],
                note: res.donna_note
            };
        } catch (e: any) {
            // Show what the server actually said. "Failed to generate plan" was
            // the same six words for a refused past week, an exhausted weekly
            // quota and a thrown exception, which made every failure a fresh
            // investigation.
            console.error('[planWeek] failed', { status: e?.status, message: e?.message, details: e?.details, error: e });
            showToast(e?.message || "Failed to generate plan", "error");
            throw e;
        } finally {
            setIsPlanning(false);
        }
    };

    // AI: Optimize Day
    // When schedule is empty → auto-route to generate-today for a full plan
    const optimizeDay = async (focus?: string) => {
        setIsOptimizing(true);
        try {
            const dateStr = format(selectedDate, 'yyyy-MM-dd');

            // If today has no blocks, generate a full plan instead of "optimizing" nothing
            const todayBlocks = state.blocks.filter(b =>
                b.date === dateStr && b.block_type !== 'anchor' && !b.id?.startsWith('virt-cmt-')
            );

            if (todayBlocks.length === 0) {
                // Route to generate-today for a comprehensive plan
                const res: any = await apiClient.post('/api/calendar/generate-today', {
                    date: dateStr,
                    force: true,
                });
                return {
                    analysis: {
                        energy_state: 'ready',
                        schedule_health: 'empty — generating full plan',
                        recommendation: 'Your day has been planned from scratch with AI',
                    },
                    options: res.options || [],
                    warnings: res.warnings || [],
                    note: res.plan_summary,
                };
            }

            // Normal optimize (existing blocks)
            const res: any = await apiClient.schedule.optimizeDay({ date: dateStr, focus });

            return {
                analysis: res.analysis,
                options: res.options || [],
                warnings: res.warnings || [],
                note: res.donna_note
            };
        } catch (e: any) {
            showToast("Failed to optimize day", "error");
            throw e;
        } finally {
            setIsOptimizing(false);
        }
    };

    // Apply User-Selected AI Option
    const applyOption = async (option: any) => {
        setIsApplying(true);
        try {
            // Extract blocks from the patch ops
            const ops = option.patch?.ops || [];
            const createOps = ops.filter((o: any) => o.op === 'create_event' || o.op === 'create');
            const addBlocks = createOps.map((o: any) => o.payload || o.event || {});

            const updateOps = ops.filter((o: any) => o.op === 'update_event' || o.op === 'move_event');
            const formattedUpdates = updateOps.map((o: any) => ({
                id: o.event_id || o.block_id,
                changes: o.fields || {
                    ...(o.to_start ? { start_time: o.to_start, end_time: o.to_end } : {}),
                    ...((o.date || o.new_date) ? { date: o.date || o.new_date } : {}),
                }
            }));

            const deleteOps = ops.filter((o: any) => o.op === 'delete_event' || o.op === 'delete');
            const removeIds = deleteOps.map((o: any) => o.event_id || o.block_id);

            // Determine affected date range
            const dates = [...new Set(addBlocks.map((b: any) => b.date).filter(Boolean))] as string[];
            const uniqueDates = dates.sort();
            const isSingleDay = uniqueDates.length <= 1;

            const body: any = {
                action: isSingleDay ? 'optimize_day' : 'plan_week',
                variant_id: option.id,
                patch: { 
                    add: addBlocks,
                    update: formattedUpdates,
                    remove: removeIds,
                },
            };

            // Force clear existing schedule when applying a FULL plan (generate-today /
            // plan-week). Delta patches (patch.delta === true, e.g. Optimize Day) only
            // apply their own ops — clearing the day would wipe meals, routines, and
            // every block the option didn't recreate.
            const isDelta = option.patch?.delta === true;
            if (!isDelta && (body.action === 'plan_week' || body.action === 'optimize_day')) {
                if (isSingleDay) {
                    body.clear_date = uniqueDates[0] || format(selectedDate, 'yyyy-MM-dd');
                } else {
                    body.clear_week = true;
                    body.week_start = uniqueDates[0] || format(startOfWeek(selectedDate, { weekStartsOn: 1 }), 'yyyy-MM-dd');
                }
            }

            // Use apply-schedule endpoint
            const result: any = await apiClient.post('/api/calendar/apply-schedule', body);

            if (result.version_id) setLastUndoToken(result.version_id);
            await loadData();
            const total = (result.added || 0);
            const failed = result.failed?.length || 0;
            const noRoom = noRoomNote(result.skipped);
            const also = noRoom ? ` ${noRoom}` : '';
            if (failed > 0) showToast(`Plan applied, but ${failed} block${failed === 1 ? '' : 's'} could not be saved.${also}`, 'error', noRoom ? 8000 : undefined);
            else if (noRoom) showToast(`Plan applied.${also}`, 'success', 8000);
            else showToast(`✅ Plan applied! ${total} blocks created.`, 'success');
        } catch (e: any) {
            showToast(e?.message || "Failed to apply option", "error");
            throw e;
        } finally {
            // Cleared only after loadData() has resolved, so the grid stays in
            // its loading treatment until the NEW week is actually on screen.
            setIsApplying(false);
        }
    };

    // AI: Undo last calendar action
    const undoLastCalendarAction = async () => {
        if (!lastUndoToken) return;
        try {
            await apiClient.post('/api/calendar/undo', { version_id: lastUndoToken });
            setLastUndoToken(null);
            await loadData();
            showToast('Undone!', 'success');
        } catch (e: any) {
            showToast("Failed to undo", "error");
        }
    };

    const dismissConflict = () => {
        setConflictError(null);
    };

        // Block status transition
        const updateBlockStatus = async (
            blockId: string,
            status: 'planned' | 'in_progress' | 'done' | 'missed' | 'cancelled' | 'partial',
            opts?: { actual_start_time?: string; actual_end_time?: string; notes?: string }
        ) => {
            try {
                const response = await apiClient.schedule.updateBlockStatus({
                    block_id: blockId,
                    status,
                    ...opts,
                });
                await loadData();

                // Cross-feature: Also refresh the global goals store so progress bars update instantly in Coach/Goals Hub
                import('@/stores').then(({ useGoalsStore }) => {
                    apiClient.get('/api/goals').then((data: any) => {
                        if (data?.goals) {
                            useGoalsStore.getState().setGoals(data.goals);
                        }
                    }).catch(console.error);
                });

                import('@/hooks/use-coach').then(({ useCoach }) => {
                    useCoach.getState().refreshContext().catch(console.error);
                });

                showToast(`Block ${status === 'done' ? 'completed' : status}`, 'success');
                return response;
        } catch (e: any) {
            showToast(e.message || 'Failed to update status', 'error');
        }
    };

    // Derived State
    const selectedDateStr = format(selectedDate, 'yyyy-MM-dd');
    const blocksForSelectedDate = state.blocks.filter(b => b.date === selectedDateStr);

    return {
        /** The week that is shown has not arrived yet. */
        isWaiting: loadedWeek !== week,
        week,
        ...state,
        blocksForSelectedDate,
        selectedDate,
        setSelectedDate,
        viewMode,
        setViewMode,
        refresh,
        autoPlace,
        addBlock,
        moveBlock,
        updateBlock,
        deleteBlock,
        deleteCommitment,
        createCommitment,
        planWeek,
        optimizeDay,
        applyOption,
        isOptimizing,
        isPlanning,
        isApplying,
        lastUndoToken,
        undoLastCalendarAction,
        conflictError,
        setConflictError,
        dismissConflict,
        updateBlockStatus,
    };
}
