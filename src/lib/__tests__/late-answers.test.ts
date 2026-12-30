import { lateAnswers } from '../late-answers';

const deferred = () => { let done!: () => void; const promise = new Promise<void>(resolve => { done = resolve; }); return { promise, done }; };
const loadAgain = jest.fn();
let late: ReturnType<typeof lateAnswers>;
beforeEach(() => { loadAgain.mockClear(); late = lateAnswers(loadAgain); });

test('only the answer to the last question counts', () => {
    const first = late.ask(), second = late.ask();
    expect(second()).toBe(true);
    expect(first()).toBe(false);
    expect(loadAgain).not.toHaveBeenCalled();
});

test('an answer from before a change does not undo it, and is asked for again once that is saved', async () => {
    const counts = late.ask(), save = deferred();
    const saved = late.change(save.promise);
    expect(counts()).toBe(false);
    expect(loadAgain).not.toHaveBeenCalled();
    save.done();
    await saved;
    expect(loadAgain).toHaveBeenCalledTimes(1);
});

test('also when it comes after the change was saved', async () => {
    const counts = late.ask();
    await late.change(Promise.resolve());
    expect(counts()).toBe(false);
    expect(loadAgain).toHaveBeenCalledTimes(1);
});

test('it waits for all changes, also when one fails', async () => {
    const counts = late.ask(), one = deferred();
    const first = late.change(one.promise), second = late.change(Promise.reject(new Error('no')));
    counts();
    await expect(second).rejects.toThrow('no');
    expect(loadAgain).not.toHaveBeenCalled();
    one.done();
    await first;
    expect(loadAgain).toHaveBeenCalledTimes(1);
});
