import { shiftDate } from './block-resolver';
import type { State } from './casual';
import list from './casual-examples.json';
import type { CoachContext } from './context-builder';
import { weekdayOf, type Names } from './facts';

/**
 * The free models cannot be trained by us, but they copy well. For each message the AI gets the few
 * examples that are most like it, in the form of its own answer. How to add one: UNATTENDED_REPORT.md,
 * section 37.
 */

interface Example { state: string; said: string; means: string }
const EXAMPLES = list as Example[];
const HOW_MANY = 6;

const wordsIn = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, '').split(/\s+/).filter(Boolean);
const threes = (text: string) => {
    const t = ` ${wordsIn(text).join(' ')} `;
    return new Set(Array.from({ length: Math.max(0, t.length - 2) }, (_, i) => t.slice(i, i + 3)));
};
const share = <T>(a: Set<T>, b: Set<T>) => (a.size + b.size === 0 ? 0 : (2 * [...a].filter(x => b.has(x)).length) / (a.size + b.size));
const KNOWN = EXAMPLES.map(e => ({ ...e, words: new Set(wordsIn(e.said)), threes: threes(e.said), length: e.said.length }));

/** The ones most like it: said in the same place first, then the words, the letters and the length. No two that say the same for the same reason. */
export function examplesFor(message: string, state: State, many = HOW_MANY): Example[] {
    const words = new Set(wordsIn(message)), letters = threes(message);
    const near = KNOWN.map(e => ({
        e, score: (e.state === state ? 3 : 0) + share(words, e.words) + share(letters, e.threes) + 0.3 * (Math.min(e.length, message.length) / Math.max(e.length, message.length, 1)),
    })).sort((a, b) => b.score - a.score);
    const chosen: Example[] = [];
    for (const { e } of near) {
        // Three of one meaning say enough, and the others show what else it could be
        if (chosen.filter(c => c.means === e.means).length < 2) chosen.push(e);
        if (chosen.length === many) break;
    }
    return chosen;
}

const PARTS = ['morning', 'afternoon', 'evening'];
/** "saturday 17:00", "sunday morning", "after dinner" */
function where(means: string, today: string): Record<string, string> {
    const to: Record<string, string> = {};
    if (means === 'after dinner') return { after: 'dinner' };
    for (const word of means.split(' ')) {
        if (/^\d\d:\d\d$/.test(word)) to.time = word;
        else if (PARTS.includes(word)) to.part = word;
        else to.day = dayOf(word, today);
    }
    return to;
}
const dayOf = (word: string, today: string) => (word === 'today' ? today : word === 'tomorrow' ? shiftDate(today, 1)
    : [1, 2, 3, 4, 5, 6, 7].map(n => shiftDate(today, n)).find(d => weekdayOf(d).toLowerCase() === word) ?? word);
const REPLIES: Record<string, string> = { yes: 'yes', 'no, leave it': 'no', 'another day': 'another day', 'another time': 'another time', later: 'later', earlier: 'earlier', 'you pick': 'you pick', undo: 'undo', 'the first': 'first', 'the second': 'second', both: 'both' };
const SAID = '<your words>';

/** In the form of its answer. `it`: the short name of what they are talking about. */
export function asAnswer({ means, state }: Example, it: string, today: string): object {
    const change = (...wants: object[]) => ({ kind: 'change', wants });
    if (REPLIES[means]) return { kind: 'change', reply: REPLIES[means] };
    if (/^not \w+$/.test(means)) return { kind: 'change', reply: means };
    if (means === 'chat' || means === 'question') return { kind: means, say: SAID };
    if (means === 'thanks') return { kind: 'chat', say: SAID };
    if (means === 'ask, change nothing') return { kind: 'unclear', say: '<a short question>' };
    if (means === 'cancel that') return change({ do: 'remove', id: it });
    if (means === 'make that shorter') return change({ do: 'move', id: it, to: { length: 30 } });
    const that = means.match(/^move that to (.+)$/);
    if (that) return change({ do: 'move', id: it, to: where(that[1], today) });
    const add = means.match(/^add (\w+) (.+)$/);
    if (add) return change({ do: 'add', title: add[1], to: where(add[2], today) });
    if (state === 'nothing') return change({ do: /^cancel/.test(means) ? 'remove' : /^done/.test(means) ? 'done' : 'move', id: means.includes('Gym') ? 'b9' : 'b3', ...(/^move/.test(means) ? { to: null } : {}) });
    return change({ do: 'move', id: it, to: where(means, today) });
}

/** Without a topic the examples have names that nobody has: b3 there is not the b3 of the facts. */
const invented = (text: string) => text.replace(/stud(?:ying|ied)/gi, 'yoga').replace(/\bgym('?s)?\b/gi, 'painting$1');

export function exampleLines(message: string, ctx: Pick<CoachContext, 'topic' | 'current'>, names: Names): string {
    const topic = ctx.topic ?? null, state: State = topic?.state ?? 'nothing';
    const it = [...names].find(([, n]) => n.id === topic?.blocks[0])?.[0] ?? 'b3';
    return examplesFor(message, state).map(e => `"${e.state === 'nothing' ? invented(e.said) : e.said}" ${JSON.stringify(asAnswer(e, it, ctx.current.date))}`).join('\n');
}
