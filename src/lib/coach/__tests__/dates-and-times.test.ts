/** Prompt 99: "17:15 maybe" was read as the 15th of May. */
import { findDates } from '../destination';

it.each<[string, string[]]>([
    ['i need to study history, 17:15 maybe', []],
    ['at 5 marks', []],
    ['on 15 may', ['2027-05-15']],
    ['5 January', ['2027-01-05']],
    ['Sept 3rd', ['2027-09-03']],
    ['25 Dec', ['2026-12-25']],
])('%s', (line, dates) => {
    expect(findDates(line, '2026-12-24').map(d => d.date)).toEqual(dates);
});
