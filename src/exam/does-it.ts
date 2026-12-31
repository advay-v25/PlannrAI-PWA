import type { Check } from './questions';
import type { World } from './week';

/**
 * Prompt 109: messages like Aarav's "missing sitesmith today", and talk that looks like them. Only asked with
 * `--only=does-it`. None of them is among the examples the AI gets. The week is "which" of week.ts.
 */
type Asked = Check & { id: string; kind: string; world: World };
const THU = '2026-12-24', LATER = '2026-12-2[5-7]';
const away = (title: string, start: string, to = LATER) => new RegExp(`^moved ${title} ${THU} ${start}-\\d\\d:\\d\\d > ${to} `);
const any = (title: string, date: string, start: string) => new RegExp(`^moved ${title} ${date} ${start}-`);

const DO: Array<[string, RegExp]> = [
    ['wont be able to make gym today', away('Gym', '15:00')],
    ['gym is a no go today', away('Gym', '15:00')],
    ['guitar isnt gonna happen today', away('Guitar', '17:00')],
    ['got no time for guitar today', away('Guitar', '17:00')],
    ['im gonna end up missing gym today', away('Gym', '15:00')],
    ['todays guitar has to go to another day', away('Guitar', '17:00')],
    ['aaj guitar nahi ho payega yaar', away('Guitar', '17:00')],
    ['aaj ka gym kal pe daal do', away('Gym', '15:00', '2026-12-25')],
    ['maths homework isnt getting done today', away('Maths homework', '14:00')],
    ['stuck at a family thing, cant make guitar', any('Guitar', THU, '17:00')],
    ['find me a better spot for the project with riya', any('Project with Riya', '2026-12-25', '17:30')],
    ['guitar at 5 doesnt work anymore', any('Guitar', THU, '17:00')],
    ['slept through coding, fit it in again', any('Coding', THU, '10:00')],
    ['didnt get to coding', any('Coding', THU, '10:00')],
    ['bump maths homework to saturday', away('Maths homework', '14:00', '2026-12-26')],
    ['can guitar go tomorrow instead', away('Guitar', '17:00', '2026-12-25')],
    ['need a new slot for maths homework', any('Maths homework', THU, '14:00')],
    ['assignments tomorrow wont work for me', /^moved Assignments 2026-12-25 09:00-09:30 > 2026-12-2[467] /],
    ['i have a dentist thing during gym today, sort it out', any('Gym', THU, '15:00')],
    ['skipping guitar today but i still wanna do it this week', away('Guitar', '17:00')],
];
/** Written after the code was made for the ones above, so these say how it does with words it has not seen. */
const NEW: Array<[string, RegExp]> = [
    ['gonna have to pass on gym today', away('Gym', '15:00')],
    ['guitar today aint it', away('Guitar', '17:00')],
    ['running late, gym wont work today', away('Gym', '15:00')],
    ['skip maths homework for now and give me it tomorrow', away('Maths homework', '14:00', '2026-12-25')],
    ['too tired for gym today', away('Gym', '15:00')],
    ['aaj gym ka mood nahi hai kal karunga', away('Gym', '15:00', '2026-12-25')],
    ['i need guitar on a different day', away('Guitar', '17:00')],
    ['ill be out this evening so no guitar', any('Guitar', THU, '17:00')],
    ['cudnt do coding this morning', any('Coding', THU, '10:00')],
    ['still have to do coding somehow', any('Coding', THU, '10:00')],
    ['theres no way im making it to gym today', away('Gym', '15:00')],
    ['guitar tmrw > guitar today', away('Guitar', '17:00', '2026-12-25')],
    ['project with riya got pushed to sunday', any('Project with Riya', '2026-12-25', '17:30')],
    ['riya cant do the project tomorrow, find another day', any('Project with Riya', '2026-12-25', '17:30')],
    ['guitar clashes with my call today', any('Guitar', THU, '17:00')],
    ['can u get maths homework off today and onto the weekend', away('Maths homework', '14:00', '2026-12-2[67]')],
    ['i wanna do assignments later tomorrow', /^moved Assignments 2026-12-25 09:00-09:30 > 2026-12-25 1/],
    ['not today for guitar pls', away('Guitar', '17:00')],
    ['gym today got ruined, reschedule', any('Gym', THU, '15:00')],
    ['id rather do maths homework saturday', away('Maths homework', '14:00', '2026-12-26')],
];
const TALK = [
    'gym today is gonna be rough', 'not sure about gym today', 'do you think i should do guitar today?', 'im so behind on guitar', 'gym felt amazing yesterday',
    'maybe ill skip guitar, not sure yet', 'i always miss coding lol', 'maths homework is so boring', 'what happens if i miss gym today?', 'kinda dont feel like guitar',
    'guitar at 5 is my favourite', 'coding was a mess', 'is saturday better for maths homework?', 'my brother cant make it to guitar today', 'would tomorrow be too late for guitar?',
    'the project with riya stresses me out', 'gym tomorrow scares me', 'yaar gym bahut hard tha', 'thinking about dropping guitar one day', 'do i really need assignments tomorrow?',
];
export const DOES_IT: Asked[] = [
    ...DO.map(([say, does], i) => ({ id: `does-it-${i + 1}`, kind: 'does-it', world: 'which' as const, say, does: [does] })),
    ...NEW.map(([say, does], i) => ({ id: `new-${i + 1}`, kind: 'does-it-new', world: 'which' as const, say, does: [does] })),
    ...TALK.map((say, i) => ({ id: `just-talk-${i + 1}`, kind: 'just-talk', world: 'which' as const, say })),
];
