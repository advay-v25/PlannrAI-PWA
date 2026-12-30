import { useState, useCallback, useEffect } from 'react';
import { asking, freshAhead, keepAhead } from '@/lib/ahead';
import { apiClient } from '@/lib/api-client';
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

    const [saveOrder] = useState(() => orderSaver(
        notes => apiClient.post('/api/todos', { action: 'reorder_todos', updates: notes.map(({ id, order_index }) => ({ id, order_index })) }),
        saved => {
            setTodos(prev => withOrder(prev, saved));
            toast.error('The new order could not be saved. Your notes are back where they were.');
        },
    ));

    const loadTodos = useCallback(async () => {
        setHasFailed(false);
        try {
            const asked = asking('notes');
            const data = await apiClient.get<TodoItem[]>('/api/todos');
            if (data) {
                if (Array.isArray(data)) keepAhead('notes', data, asked);
                setTodos(Array.isArray(data) ? data.filter(note => !leaving.has(note.id)) : []);
            }
            setIsLoading(false);
        } catch (e) {
            console.error("Failed to load todos:", e);
            setHasFailed(true);
        }
    }, []);

    useEffect(() => {
        loadTodos();
    }, [loadTodos]);

    const addTodo = async (title: string, description?: string, dueDate?: string, priority?: 'low' | 'medium' | 'high') => {
        const orderIndex = todos.length > 0 ? Math.max(...todos.map(t => t.order_index || 0)) + 1 : 0;
        const data = await apiClient.post<any>('/api/todos', { 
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
    const notSaved = (e: unknown, retry: () => void) => {
        console.error('Failed to save note:', e);
        toast.error('Your note is not saved yet.', { duration: 10_000, action: { label: 'Try again', onClick: retry } });
    };

    const toggleTodo = async (todoId: string, isCompleted: boolean) => {
        setTodos(prev => prev.map(t => t.id === todoId ? { ...t, is_completed: isCompleted } : t));
        let result: any;
        try {
            result = await apiClient.post<any>('/api/todos', { action: 'toggle_todo', todoId, isCompleted });
        } catch (e) {
            notSaved(e, () => void toggleTodo(todoId, isCompleted));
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
            await apiClient.post('/api/todos', { action: 'update_todo', todoId, ...updates });
        } catch (e) {
            notSaved(e, () => void updateTodo(todoId, updates));
            return;
        }
        dispatchAppEvent({ type: 'calendar-refresh' });
    };

    const deleteTodo = async (todoId: string) => {
        setTodos(prev => prev.filter(t => t.id !== todoId));
        await apiClient.post('/api/todos', { action: 'delete_todo', todoId });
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
                await apiClient.post('/api/todos', { action: 'delete_todo', todoId }, { keepalive: true, skipAuth: true });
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
