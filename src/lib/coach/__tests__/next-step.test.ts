import { decideNextStep, type Question, type Situation } from '../next-step';

const clear: Situation = { target: 'clear', destination: 'given', slot: 'free', unasked: false, destructive: false };
const decide = (changes: Partial<Situation>, asked: Question[] = []) => decideNextStep({ ...clear, ...changes }, asked);

describe('decideNextStep', () => {
    it.each<[string, Partial<Situation>]>([
        ['a clear request', {}],
        ['"you pick"', { destination: 'chosen' }],
        ['cancelling a named block', { destination: 'not_needed', slot: 'not_needed', destructive: true }],
    ])('acts on %s', (_name, s) => expect(decide(s)).toEqual({ step: 'act', guess: false }));

    it.each<[string, Partial<Situation>, Question]>([
        ['an unclear block', { target: 'unclear' }, 'which'],
        ['no destination', { destination: 'missing' }, 'when'],
        ['a taken slot', { slot: 'taken' }, 'taken'],
        ['replacing something nobody mentioned', { unasked: true, destructive: true }, 'confirm'],
        ['several things missing, one at a time', { target: 'unclear', destination: 'missing' }, 'which'],
    ])('asks about %s', (_name, s, question) => expect(decide(s)).toEqual({ step: 'ask', question }));

    it('asks about a taken slot once', () => expect(decide({ slot: 'taken' }, ['taken'])).toEqual({ step: 'act', guess: true }));

    it('never asks a third question, whatever is missing', () => {
        const values = {
            target: ['clear', 'unclear'], destination: ['given', 'chosen', 'missing', 'not_needed'],
            slot: ['free', 'taken', 'not_needed'], flags: [true, false],
        } as const;
        for (const target of values.target) for (const destination of values.destination) for (const slot of values.slot)
            for (const unasked of values.flags) for (const destructive of values.flags) for (const modelAsks of values.flags) {
                const next = decideNextStep({ target, destination, slot, unasked, destructive, modelAsks }, ['open', 'open']);
                expect(next.step).not.toBe('ask');
                if (next.step === 'act' && next.guess) expect(unasked || destructive).toBe(false);
            }
    });
});
