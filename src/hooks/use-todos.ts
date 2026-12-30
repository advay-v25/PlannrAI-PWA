import { useState, useCallback, useEffect, useRef } from 'react';
import { asking, freshAhead, keepAhead } from '@/lib/ahead';
import { apiClient } from '@/lib/api-client';
import { useComeBack } from '@/hooks/use-come-back';
import { lateAnswers } from '@/lib/late-answers';
import { toast } from 'sonner';
import { dispatchAppEvent } from '@/lib/events';
import { orderSaver, withOrder } from '@/lib/note-order';

export interface TodoItem {
    id: string;
    title: string;
    description?: string | null;
    is_completed: boolean;
    assigned_block_id?: string | null;
    due_date?: string | null;
    priority?: 'low' | 'medium' | 'high';
    created_at?: string;
    order_index?: number;
}

/** How long a deleted note can be put back. */
export const UNDO_MS = 6000;
/** Notes that are off the screen, and only gone from the server when the time for Undo is over. */
const leaving = new Map<string, () => Promise<void>>();
const deleteTheRest = () => { for (const finish of [...leaving.values()]) void finish(); };

export function useTodos() {
    const [ahead] = useState(() => freshAhead('notes'));
    const [todos, setTodos] = useState<TodoItem[]>(() => ahead?.filter(note => !leaving.has(note.id)) ?? []);
    const [isLoading, setIsLoading] = useState(!ahead);
    /** They could not be loaded: not the same as having none. */
    const [hasFailed, setHasFailed] = useState(false);

    const reload = useRef(() => {});
    const [late] = useState(() => lateAnswers(() => reload.current()));
    /** As they are on the screen now, for what happens later. */
    const shown = useRef(todos);
    useEffect(() => { shown.current = todos; }, [todos]);
    const post = <T,>(body: object, options?: Parameters<typeof apiClient.post>[2]) => late.change(options ? apiClient.post<T>('/api/todos', body, options) : apiClient.post<T>('/api/todos', body));

    const [saveOrder] = useState(() => orderSaver(
        notes => post({ action: 'reorder_todos', updates: notes.map(({ id, order_index }) => ({ id, order_index })) }),
        saved => {
            setTodos(prev => withOrder(prev, saved));
            toast.error('The new order could not be saved. Your notes are back where they were.');
        },
    ));

    const loadTodos = useCallback(async (isQuiet?: unknown) => {
        if (isQuiet !== true) setHasFailed(false);
        let counts = () => true;
        try {
            const asked = asking('notes');
            counts = late.ask();
            const data = await apiClient.get<TodoItem[]>('/api/todos');
            if (!counts()) return;
            if (data) {
                if (Array.isArray(data)) keepAhead('notes', data, asked);
                setTodos(Array.isArray(data) ? data.filter(note => !leaving.has(note.id)) : []);
            }
            setIsLoading(false);
        } catch (e) {
            if (!counts()) return;
            console.error("Failed to load todos:", e);
            if (isQuiet === true) return;
            setHasFailed(true);
        }
    }, [late]);

    useEffect(() => {
        reload.current = () => void loadTodos();
        loadTodos();
    }, [loadTodos]);
    useComeBack(() => { if (!isLoading) void loadTodos(true); });

    const addTodo = async (title: string, description?: string, dueDate?: string, priority?: 'low' | 'medium' | 'high') => {
        const orderIndex = todos.length > 0 ? Math.max(...todos.map(t => t.order_index || 0)) + 1 : 0;
        const data = await post<any>({
            action: 'create_todo', 
            title,
            description,
            dueDate,
            priority,
            orderIndex
        });
        // apiClient unwraps the ApiEnvelope, so `data` is the raw todo row directly
        if (data && data.id) {
            setTodos(prev => [...prev, data]);
            dispatchAppEvent({ type: 'calendar-refresh' });

            // Cross-feature: Suggest blocking time for high-priority today-due todos
            if (data.calendar_suggestion && data.calendar_suggestion_message) {
                toast(data.calendar_suggestion_message, {
                    action: {
                        label: 'Block Time',
                        onClick: () => {
                            dispatchAppEvent({
                                type: 'schedule-recompute',
                                payload: { trigger: 'todo_block_time' }
                            });
                        },
                    },
                    duration: 8000,
                });
            }
        }
    };

    /** What was written stays on the screen, or it would be lost. */
    const notSaved = (todoId: string, e: unknown, retry: () => void) => {
        console.error('Failed to save note:', e);
        // Nothing else tells it, so it stays until the note is saved
        toast.error('Your note is not saved yet.', { id: `note-${todoId}`, duration: Infinity, action: { label: 'Try again', onClick: retry } });
    };

    const toggleTodo = async (todoId: string, isCompleted: boolean) => {
        setTodos(prev => prev.map(t => t.id === todoId ? { ...t, is_completed: isCompleted } : t));
        let result: any;
        try {
            result = await post<any>({ action: 'toggle_todo', todoId, isCompleted });
            toast.dismiss(`note-${todoId}`);
        } catch (e) {
            notSaved(todoId, e, () => { if (shown.current.find(t => t.id === todoId)?.is_completed === isCompleted) void toggleTodo(todoId, isCompleted); });
            return;
        }
        dispatchAppEvent({ type: 'calendar-refresh' });

        // Cross-feature: If calendar block was synced, dispatch recompute
        if (result?.calendar_synced) {
            dispatchAppEvent({
                type: 'schedule-recompute',
                payload: { trigger: 'todo_completed' }
            });
        }
    };

    const updateTodo = async (todoId: string, updates: { title?: string, description?: string, /** 2026-12-30. Null for none. */ dueDate?: string | null, priority?: 'low' | 'medium' | 'high', isCompleted?: boolean }) => {
        setTodos(prev => prev.map(t => {
            if (t.id === todoId) {
                return {
                    ...t,
                    title: updates.title !== undefined ? updates.title : t.title,
                    description: updates.description !== undefined ? updates.description : t.description,
                    due_date: updates.dueDate !== undefined ? updates.dueDate : t.due_date,
                    priority: updates.priority !== undefined ? updates.priority : t.priority,
                    is_completed: updates.isCompleted !== undefined ? updates.isCompleted : t.is_completed
                };
            }
            return t;
        }));
        try {
            await post({ action: 'update_todo', todoId, ...updates });
            toast.dismiss(`note-${todoId}`);
        } catch (e) {
            notSaved(todoId, e, () => {
                // As it is by now: it may have been changed again, and that was saved
                const now = shown.current.find(t => t.id === todoId);
                if (!now) return;
                const { title, description, due_date: dueDate, priority, is_completed: isCompleted } = now;
                const all = { title, description: description ?? '', dueDate, priority, isCompleted };
                void updateTodo(todoId, Object.fromEntries(Object.entries(all).filter(([field]) => field in updates)));
            });
            return;
        }
        dispatchAppEvent({ type: 'calendar-refresh' });
    };

    const deleteTodo = async (todoId: string) => {
        setTodos(prev => prev.filter(t => t.id !== todoId));
        await post({ action: 'delete_todo', todoId });
        dispatchAppEvent({ type: 'calendar-refresh' });
    };

    /** At once off the screen, with Undo. The server only hears of it when that is over, so that everything can come back. */
    const deleteTodoWithUndo = (todoId: string) => {
        const note = todos.find(t => t.id === todoId);
        if (!note || leaving.has(todoId)) return;
        const putBack = () => setTodos(prev => prev.some(t => t.id === todoId) ? prev : [...prev, note]);
        const timer = setTimeout(() => void finish(), UNDO_MS);
        let isDecided = false;
        const finish = async () => {
            if (isDecided) return;
            isDecided = true;
            clearTimeout(timer);
            toast.dismiss(shown);
            try {
                // The page may be closing: then there is no time to look up the session, and the cookie does as well
                await post({ action: 'delete_todo', todoId }, { keepalive: true, skipAuth: true });
                dispatchAppEvent({ type: 'calendar-refresh' });
            } catch (e) {
                console.error('Failed to delete note:', e);
                putBack();
                toast.error('The note could not be deleted. It is back where it was.');
            } finally {
                leaving.delete(todoId);
            }
        };
        const undo = () => {
            if (isDecided) return;
            isDecided = true;
            clearTimeout(timer);
            leaving.delete(todoId);
            putBack();
        };
        leaving.set(todoId, finish);
        setTodos(prev => prev.filter(t => t.id !== todoId));
        const shown = toast('Note deleted', { duration: UNDO_MS, action: { label: 'Undo', onClick: undo } });
    };

    // Whoever leaves the notes or the app has decided
    useEffect(() => {
        const onHidden = () => { if (document.hidden) deleteTheRest(); };
        document.addEventListener('visibilitychange', onHidden);
        return () => {
            document.removeEventListener('visibilitychange', onHidden);
            deleteTheRest();
        };
    }, []);

    const reorderTodos = async (reorderedTodos: TodoItem[]) => {
        // The columns sort by this, so it has to be the new one at once
        const placed = reorderedTodos.map((t, index) => ({ ...t, order_index: index }));
        setTodos(placed);
        await saveOrder(todos, placed);
    };

    return {
        todos,
        isLoading,
        hasFailed,
        loadTodos,
        addTodo,
        toggleTodo,
        updateTodo,
        deleteTodo,
        deleteTodoWithUndo,
        reorderTodos
    };
}
