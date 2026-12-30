import { inTurn } from '../in-turn';

const flush = () => new Promise(resolve => setImmediate(resolve));

describe('Prompt 96: changes to the same thing arrive in the order they were made', () => {
    it('the second waits for the first, also when the first fails, and another thing does not wait', async () => {
        const sent: string[] = [];
        let fail!: (e: Error) => void;
        const first = inTurn('/api/todos', () => { sent.push('first'); return new Promise<void>((_, no) => { fail = no; }); });
        const second = inTurn('/api/todos', async () => { sent.push('second'); });
        void inTurn('/api/goals', async () => { sent.push('goal'); });
        void inTurn('/api/coach/message', async () => { sent.push('coach'); });
        await flush();
        expect(sent).toEqual(['first', 'goal', 'coach']);
        fail(new Error('no'));
        await expect(first).rejects.toThrow('no');
        await second;
        expect(sent.at(-1)).toBe('second');
    });

    it('nothing waits as the page closes, or for ever', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] });
        const sent: string[] = [];
        void inTurn('/api/todos', () => { sent.push('stuck'); return new Promise(() => {}); });
        void inTurn('/api/todos', async () => { sent.push('later'); });
        void inTurn('/api/todos', async () => { sent.push('closing'); }, true);
        expect(sent).toEqual(['stuck', 'closing']);
        await jest.advanceTimersByTimeAsync(15_000);
        expect(sent).toEqual(['stuck', 'closing', 'later']);
        jest.useRealTimers();
    });
});
