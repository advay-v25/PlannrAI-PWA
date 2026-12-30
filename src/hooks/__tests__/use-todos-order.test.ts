const post = jest.fn(), get = jest.fn(), error = jest.fn();
jest.mock('@/hooks/use-come-back', () => ({ useComeBack: () => {} }));
jest.mock('@/lib/api-client', () => ({ apiClient: { post: (...a: any[]) => post(...a), get: (...a: any[]) => get(...a) } }));
jest.mock('@/lib/events', () => ({ dispatchAppEvent: jest.fn() }));
jest.mock('sonner', () => ({ toast: Object.assign(jest.fn(), { error: (...a: any[]) => error(...a), dismiss: () => {} }) }));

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

import { useTodos, type TodoItem } from '../use-todos';
import { byPlace, moveNote } from '@/lib/note-order';

/** Prompt 85 §2: a new order of notes shows at once, and what is seen is what is saved. */

const hook = () => { at = 0; return useTodos(); };
const note = (id: string, order_index: number | undefined, description = '[color:teal] ', extra: any = {}): TodoItem => ({ id, title: id, description, is_completed: false, order_index, ...extra });
const seen = (color = 'teal') => hook().todos.filter(n => n.description!.includes(`[color:${color}]`)).sort(byPlace).map(n => n.id).join('');
const move = (id: string, over: string) => { const h = hook(); return h.reorderTodos(moveNote(h.todos, id, over)); };
const sent = (call: number) => [...post.mock.calls[call][1].updates].sort((a, b) => a.order_index - b.order_index).map(u => u.id).join('');
const later = () => { let done!: () => void, fail!: () => void; const promise = new Promise<void>((y, n) => { done = y; fail = () => n(new Error('no')); }); return { promise, done, fail }; };
const settle = () => new Promise(done => setImmediate(done));

const load = async (notes: TodoItem[]) => { slots = []; get.mockResolvedValue(notes); await hook().loadTodos(); };
beforeEach(async () => {
    [post, get, error].forEach(m => m.mockReset());
    post.mockResolvedValue({ success: true });
    await load([note('a', 0), note('x', 1, '[color:pink] '), note('b', 2), note('c', 3), note('y', 4, '[color:pink] ')]);
});

it('shows the new order before it is saved, and sends exactly that', async () => {
    const answer = later();
    post.mockReturnValueOnce(answer.promise);
    const saving = move('c', 'a');
    expect(seen()).toBe('cab');
    expect(seen('pink')).toBe('xy');
    expect(post.mock.calls[0][1].updates).toEqual(hook().todos.map(({ id, order_index }) => ({ id, order_index })));
    answer.done();
    await saving;
    expect(seen()).toBe('cab');
    expect(error).not.toHaveBeenCalled();
});

it('goes up as well as down', async () => {
    await move('a', 'c');
    expect(seen()).toBe('bca');
    await move('a', 'c');
    expect(seen()).toBe('bac');
});

it('gives the old order back when saving fails, says so, and keeps what else was changed', async () => {
    const answer = later();
    post.mockReturnValueOnce(answer.promise);
    const saving = move('c', 'a');
    await hook().updateTodo('b', { title: 'New title' });
    await hook().deleteTodo('a');
    answer.fail();
    await saving;
    expect(seen()).toBe('bc');
    expect(hook().todos.find(n => n.id === 'b')!.title).toBe('New title');
    expect(error).toHaveBeenCalledTimes(1);
});

it('ends two quick moves in the order that is seen, and saves that last', async () => {
    const first = later();
    post.mockReturnValueOnce(first.promise);
    const saving = move('c', 'a');
    void move('b', 'c');
    void move('a', 'b');
    expect(seen()).toBe('abc');
    expect(post).toHaveBeenCalledTimes(1); // the next one waits, or it could arrive first
    first.done();
    await saving;
    await settle();
    expect(post).toHaveBeenCalledTimes(2);
    expect(sent(1).replace(/[xy]/g, '')).toBe('abc');
});

it.each([['the first', true, false, 'bca'], ['the second', false, true, 'cab'], ['both', true, true, 'abc']])('two quick moves of which %s fails', async (_name, one, two, end) => {
    const [first, second] = [later(), later()];
    post.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const saving = move('c', 'a');       // cab
    void move('b', 'c');                 // bca
    expect(seen()).toBe('bca');
    if (one) first.fail(); else first.done();
    await settle();
    expect(seen()).toBe('bca');
    if (two) second.fail(); else second.done();
    await saving;
    expect(seen()).toBe(end);
    expect(error).toHaveBeenCalledTimes(two ? 1 : 0);
});

it('keeps pinned notes on top, also in what is saved', async () => {
    await load([note('a', 0), note('b', 1), note('p', 5, '[color:teal] [pinned:true] '), note('q', 6, '[color:teal] [pinned:true] ')]);
    await move('b', 'p');
    expect(seen()).toBe('pqba');
    expect(sent(0)).toBe('pqba');
    await move('p', 'a');
    expect(seen()).toBe('qpba');
});

it('does not change the other columns, also when their notes never had an order', async () => {
    await load([note('a', 0), note('b', 0, undefined, { created_at: '2026-01-02' }), note('x', undefined, '[color:pink] ', { created_at: '2026-01-01' }),
        note('y', undefined, '[color:pink] ', { created_at: '2026-01-05' }), note('z', undefined, '[color:pink] ', { due_date: '2026-02-01' })]);
    expect([seen(), seen('pink')]).toEqual(['ba', 'zyx']);
    await move('a', 'b');
    expect([seen(), seen('pink')]).toEqual(['ab', 'zyx']);
});
