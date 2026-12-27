import { useState, useCallback, useEffect } from 'react';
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

export function useTodos() {
    const [todos, setTodos] = useState<TodoItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);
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
            const data = await apiClient.get<TodoItem[]>('/api/todos');
            if (data) {
                setTodos(Array.isArray(data) ? data : []);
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

    const toggleTodo = async (todoId: string, isCompleted: boolean) => {
        setTodos(prev => prev.map(t => t.id === todoId ? { ...t, is_completed: isCompleted } : t));
        const result = await apiClient.post<any>('/api/todos', { action: 'toggle_todo', todoId, isCompleted });
        dispatchAppEvent({ type: 'calendar-refresh' });

        // Cross-feature: If calendar block was synced, dispatch recompute
        if (result?.calendar_synced) {
            dispatchAppEvent({
                type: 'schedule-recompute',
                payload: { trigger: 'todo_completed' }
            });
        }
    };

    const updateTodo = async (todoId: string, updates: { title?: string, description?: string, dueDate?: string, priority?: 'low' | 'medium' | 'high', isCompleted?: boolean }) => {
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
        await apiClient.post('/api/todos', { action: 'update_todo', todoId, ...updates });
        dispatchAppEvent({ type: 'calendar-refresh' });
    };

    const deleteTodo = async (todoId: string) => {
        setTodos(prev => prev.filter(t => t.id !== todoId));
        await apiClient.post('/api/todos', { action: 'delete_todo', todoId });
        dispatchAppEvent({ type: 'calendar-refresh' });
    };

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
        reorderTodos
    };
}
