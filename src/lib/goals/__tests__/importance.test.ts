import { importanceLabel, importanceOf, importanceRank, keepPlaces, mostImportantGoalsFirst } from '../importance';

describe('importanceOf', () => {
    it.each([
        ['high', 'high'], ['medium', 'medium'], ['low', 'low'],
        [10, 'high'], [7, 'high'], [6, 'medium'], [4, 'medium'], [3, 'low'], [0, 'low'],
        [null, 'medium'], [undefined, 'medium'], ['', 'medium'], ['urgent', 'medium'],
    ])('%p is %s', (importance, expected) => {
        expect(importanceOf({ importance })).toBe(expected);
    });

    it('uses the older column only when nothing else is saved', () => {
        expect(importanceOf({ importance: null, priority: 'high' })).toBe('high');
        expect(importanceOf({ importance: 'low', priority: 'high' })).toBe('low');
    });
});

it('ranks no goal last, and has words for each', () => {
    expect([{ importance: 'high' }, { importance: 'medium' }, { importance: 'low' }, null, undefined].map(importanceRank)).toEqual([0, 1, 2, 3, 3]);
    expect((['high', 'medium', 'low'] as const).map(importanceLabel)).toEqual(['High priority', 'Medium priority', 'Low priority']);
});

type G = { id: string; importance?: string | number | null };
const ids = (goals: G[]) => goals.map(g => g.id).join('');
const goals: G[] = [{ id: 'a', importance: 'low' }, { id: 'b' }, { id: 'c', importance: 'high' }, { id: 'd', importance: 5 }, { id: 'e', importance: 'low' }, { id: 'f', importance: 9 }];

describe('the order of the goals', () => {
    it('is high, medium, low, and equal ones stay as they came', () => {
        expect(ids(mostImportantGoalsFirst(goals))).toBe('cfbdae');
    });

    it('does not change the list it is given', () => {
        const before = [...goals];
        const frozen = Object.freeze([...goals]) as G[];
        mostImportantGoalsFirst(frozen);
        keepPlaces(frozen, ['e']);
        expect(goals).toEqual(before);
    });
});

describe('while a card is open', () => {
    const shown = mostImportantGoalsFirst(goals);
    const places = shown.map(g => g.id);
    const change = (id: string, importance: string) => goals.map(g => (g.id === id ? { ...g, importance } : g));

    it('a goal stays where it is when its priority changes, and moves once it is closed', () => {
        const now = change('e', 'high');
        expect(ids(keepPlaces(now, places))).toBe('cfbdae');
        expect(keepPlaces(now, places).at(-1)?.importance).toBe('high');
        expect(ids(mostImportantGoalsFirst(now))).toBe('cefbda');
    });

    it('stays when the server sends the goals in another order, or puts the old priority back', () => {
        expect(ids(keepPlaces([...change('e', 'high')].reverse(), places))).toBe('cfbdae');
        expect(ids(keepPlaces(goals, places))).toBe('cfbdae');
    });

    it('a new goal comes at the end, however important it is', () => {
        const now = [{ id: 'x', importance: 'low' }, ...goals, { id: 'y', importance: 'high' }];
        expect(ids(keepPlaces(now, places))).toBe('cfbdaeyx');
    });

    it('a deleted goal, or one that is in another pillar now, only leaves', () => {
        expect(ids(keepPlaces(goals.filter(g => g.id !== 'b'), places))).toBe('cfdae');
    });

    it('a goal that comes from another pillar moves nothing either', () => {
        const mind = goals.slice(0, 3), body = goals.slice(3);
        const bodyPlaces = mostImportantGoalsFirst(body).map(g => g.id);
        expect(ids(keepPlaces(mind.slice(0, 2), ['c', 'b', 'a']))).toBe('ba');
        expect(ids(keepPlaces([mind[2], ...body], bodyPlaces))).toBe('fdec');
    });
});
