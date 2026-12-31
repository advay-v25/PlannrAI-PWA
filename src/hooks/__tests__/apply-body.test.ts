jest.mock('next/navigation', () => ({ useRouter: () => ({}) }));
import { applyBody } from '../use-calendar';

/** Prompt 102: what is cleared follows from what was planned, and not from the days that happen to be in it. */
const create = (date: string) => ({ op: 'create_event', payload: { title: 'A', date } });
const week = { kind: 'week', week_start: '2026-12-21' };

it.each([
    ['from Thursday on', ['2026-12-24', '2026-12-25']],
    ['on a Sunday, with one day in it', ['2026-12-27']],
    ['with nothing new', []],
])('a week %s is sent as the week of its Monday', (_, dates) => {
    const body = applyBody({ id: 'a', plan: week, patch: { ops: dates.map(create) } }, '2026-12-27');
    expect(body).toMatchObject({ action: 'plan_week', clear_week: true, week_start: '2026-12-21' });
    expect(body).not.toHaveProperty('clear_date');
});
it('a new day clears that day', () => {
    expect(applyBody({ plan: { kind: 'day', date: '2026-12-24' }, patch: { ops: [create('2026-12-24')] } }, '2026-12-25'))
        .toMatchObject({ action: 'optimize_day', clear_date: '2026-12-24' });
});
it('a change to a day clears nothing', () => {
    const body = applyBody({ plan: { kind: 'day', date: '2026-12-24' }, patch: { delta: true, ops: [{ op: 'update_event', event_id: 'x', fields: { date: '2026-12-25' } }] } }, '2026-12-24');
    expect(body).toEqual({ action: 'optimize_day', variant_id: undefined, patch: { add: [], update: [{ id: 'x', changes: { date: '2026-12-25' } }], remove: [] } });
});
