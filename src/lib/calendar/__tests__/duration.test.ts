import { durationMinutes } from '../utils';

it.each([
    ['22:00', '02:00', 240], ['23:00:00', '00:00:00', 60], ['09:00', '10:30', 90], ['09:00', '09:00', 0], [null, null, 0],
])('Prompt 96: a block from %s to %s takes %i minutes, never less than nothing', (start_time, end_time, minutes) => {
    expect(durationMinutes({ start_time, end_time })).toBe(minutes);
});
