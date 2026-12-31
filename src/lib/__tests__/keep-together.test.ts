import { keepTogether } from '../keep-together';

const parts = (text: string) => keepTogether(text).split(' ').map(part => part.replace(/\u00a0/g, ' ').replace(/\u2060/g, ''));

test('a number is on one line with its unit', () => {
    expect(parts('100% of 4 blocks done, 1h 15m on 2 days before 9 AM')).toEqual(['100%', 'of', '4 blocks', 'done,', '1h 15m', 'on', '2 days', 'before', '9 AM']);
    expect(keepTogether('(08:00–10:00)')).toBe('(08:00\u2060–\u206010:00)');
});

test('everything else may break as before', () => {
    const text = 'Gym on 3 mornings — not a well-known day. 20 more';
    expect(keepTogether(text)).toBe(text);
});
