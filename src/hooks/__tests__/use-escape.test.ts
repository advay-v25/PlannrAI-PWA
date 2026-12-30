import { closeTop, putOnTop } from '../use-escape';

const key = (k = 'Escape', x = {}) => ({ key: k, defaultPrevented: false, isComposing: false, ...x });

describe('Escape', () => {
    it('does nothing when no window is open', () => {
        expect(closeTop(key(), false)).toBe(false);
    });

    it('closes only the window on top, and then the one below', () => {
        const below = jest.fn(), top = jest.fn();
        const offBelow = putOnTop(below), offTop = putOnTop(top);
        closeTop(key(), false);
        expect([below, top].map(f => f.mock.calls.length)).toEqual([0, 1]);
        offTop();
        closeTop(key(), false);
        expect(below).toHaveBeenCalledTimes(1);
        offBelow();
    });

    it('leaves another key, a used key, a word being composed and a question on top alone', () => {
        const close = jest.fn();
        const off = putOnTop(close);
        closeTop(key('Enter'), false);
        closeTop(key('Escape', { defaultPrevented: true }), false);
        closeTop(key('Escape', { isComposing: true }), false);
        closeTop(key(), true);
        expect(close).not.toHaveBeenCalled();
        off();
    });

    it('goes on with the right one when a window below closes first', () => {
        const below = jest.fn(), top = jest.fn();
        const offBelow = putOnTop(below), offTop = putOnTop(top);
        offBelow();
        closeTop(key(), false);
        expect(top).toHaveBeenCalledTimes(1);
        offTop();
    });
});
