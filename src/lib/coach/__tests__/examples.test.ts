/** Prompt 107: examples chosen for each message, and an exam that nobody is shown. */
import { readFileSync } from 'fs';
import { join } from 'path';
import exam from '@/exam/casual-exam.json';
import list from '../casual-examples.json';
import { instructions, readReading } from '../ask-ai';
import { asAnswer, examplesFor } from '../examples';

const norm = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

it('nothing of the exam is in the examples or in the instructions', () => {
    const said = new Set(list.map(e => norm(e.said)));
    expect(exam.filter(e => said.has(norm(e.said)))).toEqual([]);
    const told = ` ${norm(instructions({ user: { coach_name: 'Donna', first_name: 'Sam' } } as any))} `;
    const quoted = [...instructions({ user: { coach_name: 'Donna', first_name: 'Sam' } } as any).matchAll(/"([^"]+)"/g)].map(m => norm(m[1]));
    expect(exam.filter(e => quoted.includes(norm(e.said)) && norm(e.said).split(' ').length > 2)).toEqual([]);
    expect(exam.filter(e => norm(e.said).split(' ').length > 2 && told.includes(` ${norm(e.said)} `))).toEqual([]);
});
it('the app does not read the exam', () => {
    for (const file of ['examples.ts', 'ask-ai.ts', 'casual.ts', 'about-topic.ts', 'judge.ts']) {
        expect(readFileSync(join(__dirname, '..', file), 'utf8')).not.toMatch(/casual-exam\b(?!ples)|\/exam\//);
    }
});
it('about a third is kept for the exam', () => {
    expect(exam.length / (exam.length + list.length)).toBeGreaterThan(0.28);
});
it('the six most alike, of the same state first, and never three that mean the same', () => {
    for (const e of [...list, ...exam]) {
        const chosen = examplesFor(e.said, e.state as any);
        expect(chosen).toHaveLength(6);
        expect(chosen[0].state).toBe(e.state);
        for (const c of chosen) expect(chosen.filter(o => o.means === c.means).length).toBeLessThanOrEqual(2);
    }
    expect(examplesFor('ngl sat would be nicer', 'offered')[0].means).toBe('saturday');
});
it('every example is an answer that the app can read', () => {
    const names = new Map([['b3', { kind: 'block', id: 'one', title: 'Yoga', row: { id: 'one', title: 'Yoga' } }], ['b9', { kind: 'block', id: 'two', title: 'Painting', row: { id: 'two', title: 'Painting' } }]]) as any;
    const ctx = { current: { date: '2026-12-24' }, goals: [], topic: { blocks: ['one'] } } as any;
    for (const e of list) {
        const reading = readReading(asAnswer(e, 'b3', '2026-12-24'), names, ctx, e.said);
        expect([e.said, reading.dropped]).toEqual([e.said, 0]);
        expect([e.said, !!(reading.reply || reading.wants.length || reading.say)]).toEqual([e.said, true]);
        for (const w of reading.wants) if (w.to?.day) expect(w.to.day).toMatch(/^\d{4}-\d\d-\d\d$/);
    }
});
