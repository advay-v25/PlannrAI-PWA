import type { TodoItem } from '@/hooks/use-todos';

const isPinned = (note: TodoItem) => !!note.description?.includes('[pinned:true]');
export const colorOf = (note: TodoItem) =>
    (note.description || '').match(/^\[color:(teal|purple|orange|blue|pink)\]\s*/i)?.[1].toLowerCase() ?? 'teal';

/** How a column of notes is read: pinned first, then as they were put, then by date. */
export function byPlace(a: TodoItem, b: TodoItem): number {
    if (isPinned(a) !== isPinned(b)) return isPinned(a) ? -1 : 1;
    const order = (a.order_index ?? 0) - (b.order_index ?? 0);
    if (order !== 0) return order;
    if (a.due_date && b.due_date) {
        const due = new Date(a.due_date).getTime() - new Date(b.due_date).getTime();
        if (due !== 0) return due;
    } else if (a.due_date || b.due_date) {
        return a.due_date ? -1 : 1;
    }
    return (b.created_at || '').localeCompare(a.created_at || '');
}

/** All notes in the order they are seen, after `id` was put in the place of `over`, in the same column. */
export function moveNote(notes: TodoItem[], id: string, over: string): TodoItem[] {
    const seen = [...notes].sort(byPlace);
    const from = seen.find(n => n.id === id);
    const isInColumn = (n: TodoItem) => !!from && colorOf(n) === colorOf(from) && !n.description?.includes('[archived:true]');
    const column = seen.filter(isInColumn);
    const [at, to] = [id, over].map(wanted => column.findIndex(n => n.id === wanted));
    if (at === -1 || to === -1) return seen;
    column.splice(to, 0, ...column.splice(at, 1));
    column.sort((a, b) => Number(isPinned(b)) - Number(isPinned(a))); // it cannot go above a pinned one
    return seen.map(n => (isInColumn(n) ? column.shift()! : n));
}

type Order = Map<string, number | undefined>;
export const orderOf = (notes: TodoItem[]): Order => new Map(notes.map(n => [n.id, n.order_index]));
export const withOrder = (notes: TodoItem[], order: Order) =>
    notes.map(n => (order.has(n.id) ? { ...n, order_index: order.get(n.id) } : n));

/**
 * Saves one order at a time, so that an earlier one can never arrive after a later one.
 * When the last one fails, `goBack` gets the order that is saved.
 */
export function orderSaver(send: (notes: TodoItem[]) => Promise<unknown>, goBack: (saved: Order) => void) {
    let saved: Order;
    let next: TodoItem[] | null = null;
    let isSaving = false;
    return async (before: TodoItem[], after: TodoItem[]) => {
        next = after;
        if (isSaving) return;
        isSaving = true;
        saved = orderOf(before);
        while (next) {
            const notes: TodoItem[] = next;
            next = null;
            try {
                await send(notes);
                saved = orderOf(notes);
            } catch {
                if (!next) goBack(saved);
            }
        }
        isSaving = false;
    };
}
