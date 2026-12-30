const post = jest.fn(), get = jest.fn(), error = jest.fn(), dismiss = jest.fn(), shown = jest.fn();
jest.mock('@/hooks/use-come-back', () => ({ useComeBack: () => {} }));
jest.mock('@/lib/api-client', () => ({ apiClient: { post: (...a: any[]) => post(...a), get: (...a: any[]) => get(...a) } }));
jest.mock('@/lib/events', () => ({ dispatchAppEvent: jest.fn() }));
jest.mock('sonner', () => ({ toast: Object.assign((...a: any[]) => shown(...a), { error: (...a: any[]) => error(...a), dismiss: (...a: any[]) => dismiss(...a) }) }));

/** Just enough of React to call the hook again after its state changed. */
let slots: any[] = [], at = 0;
jest.mock('react', () => ({
    ...jest.requireActual('react'),
    useState: (first: any) => {
        const i = at++;
        if (!(i in slots)) slots[i] = typeof first === 'function' ? first() : first;
        return [slots[i], (next: any) => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
    },
    useCallback: (f: any) => f, useRef: (first: any) => { const i = at++; return slots[i] ??= { current: first }; },
    // Only the one that follows the notes
    useEffect: (f: any, deps: any[]) => { if (Array.isArray(deps[0])) f(); },
}));

import { UNDO_MS, useTodos } from '../use-todos';

/** Prompt 91 §8: a deleted note can come back whole, because the server only hears of it afterwards. */
const hook = () => { at = 0; return useTodos(); };
const notes = ['a', 'b', 'c'].map((id, i) => ({ id, title: id, description: '[color:pink] x', is_completed: false, order_index: i, due_date: '2026-12-30', assigned_block_id: 'block' }));
const ids = () => hook().todos.map(n => n.id).sort().join('');
const undo = (call = 0) => shown.mock.calls[call][1].action.onClick();

beforeEach(async () => {
    jest.useFakeTimers();
    [post, get, error, dismiss, shown].forEach(m => m.mockReset());
    post.mockResolvedValue({});
    get.mockResolvedValue(notes);
    slots = [];
    await hook().loadTodos();
});
afterEach(async () => { await jest.runAllTimersAsync(); jest.useRealTimers(); });

it('is off the screen at once, and off the server when Undo is over', async () => {
    hook().deleteTodoWithUndo('b');
    expect(ids()).toBe('ac');
    await jest.advanceTimersByTimeAsync(UNDO_MS - 1);
    expect(post).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(post).toHaveBeenCalledWith('/api/todos', { action: 'delete_todo', todoId: 'b' }, { keepalive: true, skipAuth: true });
});

it('Undo brings back everything of it, and nothing is sent', async () => {
    hook().deleteTodoWithUndo('b');
    undo();
    await jest.advanceTimersByTimeAsync(UNDO_MS * 2);
    expect(hook().todos.find(n => n.id === 'b')).toEqual(notes[1]);
    expect(post).not.toHaveBeenCalled();
});

it('Undo after it was sent does nothing', async () => {
    hook().deleteTodoWithUndo('b');
    await jest.advanceTimersByTimeAsync(UNDO_MS);
    undo();
    expect(ids()).toBe('ac');
});

it('loading again in the meantime does not show it', async () => {
    hook().deleteTodoWithUndo('b');
    await hook().loadTodos();
    expect(ids()).toBe('ac');
});

it('two at once: each has its own Undo', async () => {
    hook().deleteTodoWithUndo('a');
    hook().deleteTodoWithUndo('b');
    undo(0);
    await jest.advanceTimersByTimeAsync(UNDO_MS);
    expect(ids()).toBe('ac');
    expect(post).toHaveBeenCalledTimes(1);
});

it('is back when the server refuses, and says so', async () => {
    post.mockRejectedValue(new Error('no'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    hook().deleteTodoWithUndo('b');
    await jest.advanceTimersByTimeAsync(UNDO_MS);
    expect(ids()).toBe('abc');
    expect(error).toHaveBeenCalledTimes(1);
});

it('the server is told of a new due date under the name it knows (§9)', async () => {
    await hook().updateTodo('b', { dueDate: '2027-01-04' });
    expect(post).toHaveBeenLastCalledWith('/api/todos', expect.objectContaining({ action: 'update_todo', todoId: 'b', dueDate: '2027-01-04' }));
    expect(hook().todos.find(n => n.id === 'b')!.due_date).toBe('2027-01-04');
    const board = require('fs').readFileSync('src/components/todos/MindspaceBoard.tsx', 'utf8');
    expect(board).toMatch(/dueDate: editDueDate \|\| null/);
    expect(board).not.toMatch(/due_date:/);
});

it('Prompt 94: a change that was not saved stays on the screen, says so, and can be sent again', async () => {
    post.mockRejectedValueOnce(new Error('offline'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await hook().updateTodo('a', { title: 'a long thought' });
    expect(hook().todos.find(n => n.id === 'a')!.title).toBe('a long thought');
    expect(error.mock.calls[0][0]).toBe('Your note is not saved yet.');
    error.mock.calls[0][1].action.onClick();
    expect(post).toHaveBeenLastCalledWith('/api/todos', { action: 'update_todo', todoId: 'a', title: 'a long thought' });
});
