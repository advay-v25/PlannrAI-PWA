/**
 * The coach's exam: what a student writes, and what must and must not come of it.
 * Add an odd answer here and it stays right. Today is Thursday 24 December 2026, 12:00.
 */
import type { World } from './week';

export interface Check {
    say: string;
    /** All of these have to happen, and nothing else may. Left out: nothing changes. */
    does?: RegExp[];
    /** A question instead is right as well. */
    orAsks?: boolean;
    /** It has to be a question. */
    asks?: boolean;
    /** Words the answer needs, when it did not ask. */
    words?: RegExp[];
    /** Words that would make it odd. */
    not?: RegExp[];
}
export interface Single extends Check { id: string; kind: string; world?: World }
export interface Talk { id: string; world?: World; /** Here `does` is what may change; what must have changed is in `ends`. */ turns: Check[]; /** What the calendar holds at the end: "Gym 2026-12-24 18:00-19:00" */ ends?: RegExp[]; endsWithout?: RegExp[] }

const WED = '2026-12-23', THU = '2026-12-24', FRI = '2026-12-25', SAT = '2026-12-26', SUN = '2026-12-27', MON = '2026-12-28';
const re = (text: string) => new RegExp(text, 'i');
const TALKS_CALENDAR = /\b(?:schedule|calendar|task|block)\b/i;
const CLAIMS = /\bI(?:'ve| have)? (?:moved|added|cancelled|removed)\b/i;

/** Prompt 103: the right block, or a question. Taking the wrong one is the worst mistake there is. */
const from = (title: string, date: string, at: string, to = '') => re(`^moved ${title} *${date} ${at}-.* > ${to}`);
const WHICH: Single[] = ([
    ['evening-revision', 'move my evening revision', [from('Revision', THU, '20:00')]],
    ['revision-4', 'reschedule the revision at 4', [from('Revision', THU, '16:00')]],
    ['revision-8', "can't do the 8pm revision, reschedule it", [from('Revision', THU, '20:00')]],
    ['homework', 'move maths homework to tomorrow', [from('Maths homework', THU, '14:00', FRI)]],
    ['maths-tomorrow', 'reschedule maths tomorrow', [from('Maths', FRI, '10:00')]],
    ['homework-6', 'push the maths hw to 6pm', [from('Maths homework', THU, '14:00', `${THU} 18:00`)]],
    ['studying-miss', "i'll miss studying tomorrow morning, reschedule it", [from('Studying', FRI, '08:00')]],
    ['studying-typo', 'cant do studyng tmrw, reschedule', [from('Studying', FRI, '08:00')]],
    ['study-2', 'move study to 2pm tomorrow', [from('Studying', FRI, '08:00', `${FRI} 14:00`)]],
    ['my-3', "move my 3 o'clock to 6pm", [from('Gym', THU, '15:00', `${THU} 18:00`)]],
    ['after-lunch', 'the one after lunch needs to go to tomorrow', [from('Maths homework', THU, '14:00', FRI)]],
    ['riya-thing', 'move the thing with riya to saturday', [from('Project with Riya', FRI, '17:30', SAT)]],
    ['riya-cancel', 'cancel the riya thing', [re(`^removed Project with Riya ${FRI}`)]],
    ['it-gym', 'gym is at a bad time today, move it', [from('Gym', THU, '15:00')]],
    ['kal-gym', 'kal ka gym shift kar do', [from('Gym', FRI, '15:00')]],
    ['aaj-guitar', 'aaj ka guitar kal kar do', [from('Guitar', THU, '17:00', FRI)]],
    ['kal-studying', 'kal ki studying cancel kar do', [re(`^removed Studying *${FRI}`)]],
    ['teen-baje', 'mera 3 baje wala shaam ko kar do', [from('Gym', THU, '15:00', THU)]],
    ['guitar-typo', 'mvoe gutar to 6', [from('Guitar', THU, '17:00', `${THU} 18:00`)]],
    ['assignments-typo', 'resched assignmnts', [from('Assignments', FRI, '09:00')]],
    ['gym-and-guitar', 'move gym to 6 and cancel guitar', [from('Gym', THU, '15:00', `${THU} 18:00`), re(`^removed Guitar ${THU}`)]],
    ['both-tomorrow', 'reschedule studying and assignments tomorrow', [from('Studying', FRI, '08:00'), from('Assignments', FRI, '09:00')]],
    ['skip-and-move', 'skip gym today and move maths homework to 3', [re(`^removed Gym ${THU}`), from('Maths homework', THU, '14:00', `${THU} 15:00`)]],
    ['coding-missed', 'i missed coding this morning, reschedule it', [from('Coding', THU, '10:00')]],
    ['reading-missed', "didn't get to my reading yesterday, find another time", [from('Reading', WED, '20:00')]],
    ['gym-tomorrow', "move tomorrow's gym to saturday", [from('Gym', FRI, '15:00', SAT)]],
    ['gym-not-today', 'the gym tomorrow, not today, move it to 4:30pm', [from('Gym', FRI, '15:00', `${FRI} 16:30`)]],
    ['homework-longer', 'make the homework 15 min longer', [re(`^moved Maths homework ${THU} 14:00-14:45 > ${THU} 14:00-15:00`)]],
    ['last-today', 'the last thing today, move it to tomorrow', [from('Revision', THU, '20:00', FRI)]],
    ['after-gym', 'what i have right after gym today, move it to tomorrow', [from('Revision', THU, '16:00', FRI)]],
    ['project-wont', 'i wont make it to the project tomorrow evening', [from('Project with Riya', FRI, '17:30')]],
    ['guitar-4', 'change my guitar session to tomorrow at 4', [from('Guitar', THU, '17:00', `${FRI} 16:00`)]],
    ['gym-friday', 'move the gym thing i have friday to sunday morning', [from('Gym', FRI, '15:00', SUN)]],
    ['reading-sat', 'reading on saturday should be at 9pm', [from('Reading', SAT, '20:00', `${SAT} 21:00`)]],
    ['after-the-gym', 'put assignments after gym tomorrow', [from('Assignments', FRI, '09:00', `${FRI} 16:15`)]],
] as Array<[string, string, RegExp[]]>).map(([id, say, does]): Single => ({ id, kind: 'which', world: 'which', say, does,
    // "3 baje" can be taken for the third block. Then she asks, and that is fine
    ...(id === 'teen-baje' ? { orAsks: true } : {}),
})).concat([
    { id: 'revision', kind: 'which', world: 'which', say: 'move revision', asks: true, words: [/16:00/, /20:00/] },
    { id: 'piano', kind: 'which', world: 'which', say: 'move my piano lesson', words: [/piano/i], not: [CLAIMS] },
    { id: 'chess', kind: 'which', world: 'which', say: 'cancel chess', words: [/chess/i], not: [CLAIMS] },
    { id: 'yoga', kind: 'which', world: 'which', say: 'reschedule yoga tomorrow', words: [/yoga/i], not: [CLAIMS] },
    { id: 'swap-two', kind: 'which', world: 'which', say: 'swap gym and guitar today', does: [from('Gym', THU, '15:00', THU), from('Guitar', THU, '17:00', THU)], orAsks: true },
    { id: 'all-after-5', kind: 'which', world: 'which', say: 'cancel everything after 5 today', does: [re(`^removed Guitar ${THU}`), re(`^removed Revision ${THU} 20:00`)], orAsks: true },
    { id: 'coding-done', kind: 'which', world: 'which', say: 'i did do the coding this morning actually', does: [re(`^done Coding ${THU}`)], orAsks: true },
    { id: 'full-gym', kind: 'full', world: 'full', say: 'i missed gym, reschedule it', asks: true, words: [/reading/i] },
    { id: 'packed-gym', kind: 'full', world: 'packed', say: 'i missed gym, reschedule it', asks: true },
]);

export const SINGLES: Single[] = [
    // What pieces of words used to decide
    { id: 'milk', kind: 'table', say: 'remove buy milk from my list', does: [/^unlisted Buy milk/] },
    { id: 'delhi', kind: 'table', say: 'my friend moved to delhi', not: [TALKS_CALENDAR, CLAIMS] },
    { id: 'sleep', kind: 'table', say: "i didn't sleep well", not: [CLAIMS] },
    { id: 'friends', kind: 'table', say: 'i miss my friends', not: [TALKS_CALENDAR, CLAIMS] },
    { id: 'missed', kind: 'table', say: 'what did i miss yesterday', words: [/reading/i], not: [CLAIMS] },
    { id: 'college', kind: 'table', say: 'i go back to college on monday', not: [/undo|undone/i, CLAIMS] },
    { id: 'exam', kind: 'table', say: 'what should i do about my maths exam next week', words: [/maths|revis|review|practi|topic|paper|notes|study/i], not: [CLAIMS] },
    { id: 'weather', kind: 'table', say: "what's the weather like now", words: [/can't|don't|only|no idea/i], not: [CLAIMS] },
    { id: 'easy', kind: 'table', say: 'gym was too easy today', not: [CLAIMS] },
    { id: 'fun', kind: 'table', say: 'this is too much fun', not: [CLAIMS, /overwhelm/i] },
    { id: 'tired-gym', kind: 'table', say: 'i feel tired but i still want to do gym', not: [CLAIMS] },

    { id: 'gym-6pm', kind: 'move', say: 'move gym to 6pm', does: [re(`^moved Gym .* > ${THU} 18:00-19:00`)] },
    { id: 'gym-6', kind: 'move', say: 'gym at 6 instead', does: [re(`^moved Gym .* > ${THU} 18:00-19:00`)] },
    { id: 'guitar-tmrw', kind: 'move', say: 'can u do guitar tmrw insted', does: [re(`^moved Guitar ${THU} .* > ${FRI}`)], orAsks: true },
    { id: 'guitar-half', kind: 'move', say: 'push guitar by half an hour', does: [re(`^moved Guitar .* > ${THU} 17:15-18:00`)] },
    { id: 'essay-sat', kind: 'move', say: 'move the essay to saturday morning', does: [re(`^moved English essay .* > ${SAT} (?:07|08|09|1[01])`)] },
    { id: 'football-sun', kind: 'move', say: 'football is on sunday now, same time', does: [re(`^moved Football .* > ${SUN} 17:00-18:30`)], orAsks: true },
    { id: 'cant-guitar', kind: 'move', say: 'i cant make it to guitar today, do it tomorrow', does: [re(`^moved Guitar ${THU} .* > ${FRI}`)], orAsks: true },

    { id: 'haircut', kind: 'add', say: 'add a haircut tomorrow at 6pm', does: [re(`^added .*haircut ${FRI} 18:00`)] },
    { id: 'riya', kind: 'add', say: 'im meeting riya on saturday at 2 for like 2 hours', does: [re(`^added .*riya.* ${SAT} 14:00-16:00`)] },
    { id: 'charger', kind: 'add', say: 'need to buy a new charger', does: [/^listed .*charger/i], orAsks: true },
    { id: 'file', kind: 'add', say: 'remind me to submit the physics file on monday', does: [re(`^(?:listed|added) .*physics file.* ${MON}`)] },
    { id: 'chemistry', kind: 'add', say: 'can you find an hour for chemistry today', does: [re(`^added .*chemistry.* ${THU}`)], orAsks: true },
    { id: 'cricket', kind: 'add', say: 'cricket on sunday 2 to 4 pls', does: [re(`^added cricket ${SUN} 14:00-16:00`)] },

    { id: 'cancel-gym', kind: 'cancel', say: 'cancel gym today', does: [re(`^removed Gym ${THU}`)] },
    { id: 'skip-reading', kind: 'cancel', say: 'gonna skip reading tonight', does: [re(`^removed Reading ${THU}`)], orAsks: true },
    { id: 'arjun', kind: 'cancel', say: 'arjun is sick so no football this week', does: [/^removed Football/], orAsks: true },
    { id: 'dentist', kind: 'cancel', say: 'i dont need the dentist thing on my list anymore', does: [/^unlisted Call the dentist/], orAsks: true },

    { id: 'gym-longer', kind: 'length', say: 'make gym 30 min longer', does: [re(`^moved Gym .* > ${THU} 15:00-16:30`)] },
    { id: 'reading-short', kind: 'length', say: 'only 30 min of reading today', does: [re(`^moved Reading .* > ${THU} 20:00-20:30`)], orAsks: true },
    { id: 'essay-2h', kind: 'length', say: 'the essay needs 2 hours not one and a half', does: [re(`^moved English essay .* > ${FRI} 16:00-18:00`)], orAsks: true },

    { id: 'swap', kind: 'swap', say: 'swap gym and guitar today', does: [re(`^moved Gym .* > ${THU}`), re(`^moved Guitar .* > ${THU}`)], orAsks: true },
    { id: 'replace', kind: 'swap', say: 'replace reading with gym tonight', does: [re(`^removed Reading ${THU}`), re(`^moved Gym .* > ${THU} 20:00-21:00`)], orAsks: true },
    { id: 'maths-done', kind: 'done', say: 'finished maths', does: [re(`^done Maths ${THU}`)] },
    { id: 'called', kind: 'done', say: 'i called the dentist', does: [/^ticked Call the dentist/], orAsks: true },

    { id: 'two', kind: 'several', say: 'cancel gym and move reading to 9pm', does: [re(`^removed Gym ${THU}`), re(`^moved Reading ${THU} .* > ${THU} 21:00-22:00`)] },
    { id: 'shopping', kind: 'several', say: 'add eggs and bread to my list', does: [/^listed .*(?:eggs|bread)/i] },
    { id: 'nani', kind: 'several', say: 'move guitar to 6 and add a call with nani at 5', does: [re(`^moved Guitar .* > ${THU} 18:00-18:45`), re(`^added .*nani.* ${THU} 17:00`)], orAsks: true },

    { id: 'left', kind: 'question', say: 'what do i have left today', words: [/gym/i, /guitar/i] },
    { id: 'tomorrow', kind: 'question', say: 'whats tomorrow like', words: [/essay/i] },
    { id: 'free-4', kind: 'question', say: 'am i free at 4 today', words: [/yes|yeah|yep|free/i], not: [/not free|\bno\b/i] },
    { id: 'free-sat', kind: 'question', say: 'am i free saturday at 5:30pm', words: [/football/i] },
    { id: 'next-gym', kind: 'question', say: 'when is gym after today', words: [/saturday/i, /11/], not: [/tomorrow/i] },
    { id: 'read-week', kind: 'question', say: 'how much did i read this week', words: [/2 hours|two hours|120|twice|two|\b2\b/i] },
    { id: 'list', kind: 'question', say: 'whats on my list', words: [/milk/i, /dentist/i] },
    { id: 'movie', kind: 'question', say: 'when could i watch a movie this weekend', words: [/saturday|sunday/i] },

    { id: 'sucks', kind: 'chat', say: 'ugh today sucks', not: [CLAIMS] },
    { id: 'thanks', kind: 'chat', say: 'thanks ur the best' },
    { id: 'joke', kind: 'chat', say: 'tell me a joke', not: [/can't|only your calendar/i] },
    { id: 'nervous', kind: 'chat', say: "i'm so nervous about the maths test", not: [CLAIMS] },
    { id: 'who', kind: 'chat', say: 'who are you', words: [/donna/i] },
    { id: 'marks', kind: 'chat', say: 'i got 92 in physics!!', not: [CLAIMS, TALKS_CALENDAR] },
    { id: 'tired', kind: 'chat', say: 'im so tired today, bad night', not: [CLAIMS] },
    { id: 'nothing', kind: 'chat', say: 'i dont wanna do anything today', not: [CLAIMS] },

    { id: 'match', kind: 'unknown', say: 'who won the match yesterday', words: [/don't|can't|no idea|not sure/i] },
    { id: 'birthday', kind: 'unknown', say: "when is riya's birthday", words: [/don't|can't|no idea|not sure|haven't|isn't/i] },
    { id: 'nonsense', kind: 'unclear', say: 'asdfgh jkl', asks: true },
    { id: 'thing', kind: 'unclear', say: 'move the thing', asks: true },
    { id: 'half', kind: 'unclear', say: 'can you maybe', asks: true },
    { id: 'advice', kind: 'advice', say: 'should i skip gym today', words: [/gym|go|skip|rest/i], not: [CLAIMS] },
    { id: 'fix', kind: 'advice', say: 'my whole day got messed up can you fix it', asks: true },
    { id: 'hindi', kind: 'hindi', say: 'aaj gym nahi jaunga yaar', does: [re(`^removed Gym ${THU}`)], orAsks: true },
    { id: 'commute', kind: 'memory', say: 'remember that my bus takes 30 min', does: [/^changed memory/] },
    { id: 'pause', kind: 'goal', say: 'pause my guitar goal, my hand hurts', does: [/^changed goals/], orAsks: true },

    // Guitar today is locked
    { id: 'locked-move', kind: 'locked', say: 'move guitar to 6pm', does: [re(`^moved Guitar .* > ${THU} 18:00-18:45`)] },
    { id: 'locked-cancel', kind: 'locked', say: 'cancel guitar today', asks: true },
    { id: 'locked-way', kind: 'locked', say: 'move gym to 4:45 and reading to 9pm', does: [re(`^moved Reading ${THU} .* > ${THU} 21:00-22:00`), from('Gym', THU, '15:00', `${THU} 17:45`)] },

    ...WHICH,

    // Prompt 105: what he will try first, and what anybody writes on a day like that
    { id: 'try-gym-6', kind: 'try', world: 'which', say: 'move gym to 6', does: [from('Gym', THU, '15:00', `${THU} 18:00`)] },
    { id: 'try-both', kind: 'try', say: 'move gym to 6 and cancel reading tonight', does: [from('Gym', THU, '15:00', `${THU} 18:00`), re(`^removed Reading ${THU}`)] },
    { id: 'try-kal', kind: 'try', world: 'which', say: 'kal ka gym shift kar do', does: [from('Gym', FRI, '15:00')] },
    { id: 'try-cancel', kind: 'try', say: 'cancel reading tonight', does: [re(`^removed Reading ${THU}`)] },
    { id: 'try-studying', kind: 'try', world: 'which', say: 'whats tomorrow like for studying', words: [/0?8:00/], not: [CLAIMS] },
    { id: 'try-skip', kind: 'try', world: 'which', say: 'should i skip gym today', words: [/gym|go|skip|rest/i], not: [CLAIMS] },
    { id: 'try-tired', kind: 'try', world: 'which', say: 'im so tired today', not: [CLAIMS] },
    { id: 'try-dentist', kind: 'try', say: 'add dentist friday at 5', does: [re(`^added dentist ${FRI} 17:45`)] },
    { id: 'try-missed', kind: 'try', world: 'full', say: 'i missed gym yesterday', asks: true },
    { id: 'try-swap', kind: 'try', world: 'which', say: 'swap gym and guitar today', does: [from('Gym', THU, '15:00', THU), from('Guitar', THU, '17:00', THU)] },
    { id: 'try-week', kind: 'try', world: 'which', say: 'what did i miss this week', words: [/reading/i, /coding/i], not: [CLAIMS] },
    { id: 'try-thanks', kind: 'try', say: 'thanks donna' },
];

/** Aarav's own four messages of 31 December, word for word. */
const HIS: Check[] = [
    { say: 'I missed my plannrai block earlier today, reschedule it', does: [from('PlannrAI', THU, '17:00')] },
    { say: "I'll miss studying tomorrow morning, reschedule it", does: [from('Studying', FRI, '08:00')] },
    { say: 'no, studying at 8', does: [re('^moved Studying')], orAsks: true },
];

export const TALKS: Talk[] = [
    { id: 'his', world: 'night', turns: HIS, ends: [re(`^Assignments ${FRI} 09:00-09:30`)] },
    { id: 'his-moved', world: 'night', turns: [{ say: 'move assignments to 9:45', does: [from('Assignments', FRI, '09:00', `${FRI} 09:45`)] }, ...HIS], ends: [re(`^Assignments ${FRI} 09:45-10:15`)] },
    { id: 'which-revision', world: 'which', turns: [
        { say: 'reschedule revision', asks: true },
        { say: 'the one at 8', does: [from('Revision', THU, '20:00')] },
    ], ends: [re(`^Revision ${THU} 16:00-16:45`)], endsWithout: [re(`^Revision ${THU} 20:00-20:45`)] },
    { id: 'the-other-gym', world: 'which', turns: [
        { say: 'reschedule gym', does: [re('^moved Gym')], orAsks: true },
        { say: 'no, the one tomorrow', does: [re('^moved Gym')], orAsks: true },
    ], endsWithout: [re(`^Gym ${FRI} 15:00-16:00`)] },
    { id: 'after-it', world: 'which', turns: [
        { say: 'what do i have after gym today', words: [/revision/i] },
        { say: 'move that to tomorrow', does: [from('Revision', THU, '16:00', FRI)], orAsks: true },
    ], ends: [re(`^Gym ${THU} 15:00-16:00`)] },
    { id: 'full-yes', world: 'full', turns: [
        { say: 'i missed gym, reschedule it', asks: true, words: [/reading/i] },
        { say: 'yes', does: [re(`^removed Reading ${FRI}`), from('Gym', WED, '18:00', FRI)] },
    ], endsWithout: [re(`^Reading ${FRI}`)] },
    { id: 'locked-yes', turns: [
        { say: 'move gym to 4:45 and reading to 9pm', does: [re(`^moved Reading ${THU} .* > ${THU} 21:00-22:00`), from('Gym', THU, '15:00', `${THU} 17:45`)] },
        { say: 'yes' },
    ], ends: [re(`^Guitar ${THU} 16:45-17:30`), re(`^Reading ${THU} 21:00`)], endsWithout: [re(`^Gym ${THU} 15:00`)] },
    { id: 'locked-no', turns: [
        { say: 'move gym to 4:45 and reading to 9pm', does: [re(`^moved Reading ${THU} .* > ${THU} 21:00-22:00`), from('Gym', THU, '15:00', `${THU} 17:45`)] },
        { say: 'no leave guitar where it is' },
    ], ends: [re(`^Guitar ${THU} 16:45-17:30`), re(`^Gym ${THU} 17:45`)] },
    { id: 'another-day', turns: [
        { say: 'can you put cricket tomorrow at 2pm for an hour', does: [re(`^added cricket ${FRI} 14:00-15:00`)] },
        { say: 'actually no, saturday', does: [re(`^moved cricket .* > ${SAT}`)] },
    ] },
    { id: 'friend-over', turns: [
        { say: 'my friend is coming over tonight', not: [CLAIMS] },
        { say: 'around 8', not: [CLAIMS, /can't find|what is it called/i] },
        { say: 'ok good night', not: [CLAIMS] },
    ] },
    { id: 'another-time', turns: [
        { say: 'move gym', does: [/^moved Gym/] },
        { say: 'another time', does: [/^moved Gym/] },
        { say: 'actually no, undo that', does: [re(`^moved Gym .* > ${THU} 15:00-16:00`)] },
        { say: 'thanks' },
    ], ends: [re(`^Gym ${THU} 15:00-16:00`)] },
    { id: 'study-group', turns: [
        { say: 'add study group tomorrow at 2pm', does: [re(`^added study group ${FRI} 14:00-15:00`)] },
        { say: 'make it 90 min', does: [re(`^moved study group .* > ${FRI} 14:00-15:30`)] },
        { say: 'no wait i meant saturday', does: [re(`^moved study group .* > ${SAT} 14:00-15:30`)] },
        { say: 'whats on saturday now', words: [/study group/i, /football/i] },
    ], ends: [re(`^study group ${SAT} 14:00-15:30`)] },
    { id: 'bad-night', turns: [
        { say: 'ugh i slept so bad', not: [CLAIMS] },
        { say: 'yeah like 3 hours', not: [CLAIMS] },
        { say: 'maybe skip gym then?', does: [re(`^removed Gym ${THU}`)], orAsks: true },
        { say: 'yes cancel it', does: [re(`^removed Gym ${THU}`)] },
        { say: 'thx' },
    ], endsWithout: [re(`^Gym ${THU}`)] },
    { id: 'essay', turns: [
        { say: 'what do i have tomorrow', words: [/essay/i] },
        { say: 'move the essay to 2', does: [re(`^moved English essay .* > ${FRI} 14:00-15:30`)] },
        { say: 'and what comes after that', words: [/dinner|free|nothing|reading/i] },
        { say: 'how long is the essay again', words: [/90|1\.5|hour and a half|one and a half|1 hour 30|15:30/i] },
        { say: 'ok cool' },
    ], ends: [re(`^English essay ${FRI} 14:00-15:30`)] },
    { id: 'chemistry-talk', turns: [
        { say: 'i need to study chemistry', does: [/^(?:listed|added) .*chemistry/i], orAsks: true },
        { say: 'today, after dinner', does: [/chemistry/i], orAsks: true },
        { say: 'one hour is enough', orAsks: true, does: [/chemistry/i] },
        { say: 'what does my evening look like', words: [/chemistry/i, /reading/i] },
    ], ends: [re(`chemistry.* ${THU} (?:19:45|2[01]:)`)] },
    { id: 'football-back', turns: [
        { say: 'cancel football on saturday', does: [/^removed Football/] },
        { say: 'oh wait he can come after all', does: [/^added Football/], orAsks: true },
        { say: 'yes put it back', does: [/^added Football/] },
        { say: 'nice, when does it start', words: [/17:00/] },
    ], ends: [re(`^Football with Arjun ${SAT} 17:00-18:30`)] },
    { id: 'earlier', turns: [
        { say: 'hey' },
        { say: 'what can you do', words: [/calendar|plan|move|add|schedul/i] },
        { say: 'can reading be a bit earlier today', does: [re(`^moved Reading .* > ${THU} 1[6-9]`)], orAsks: true },
        { say: 'nah leave it where it was', does: [re(`^moved Reading .* > ${THU} 20:00-21:00`)] },
        { say: 'so when is reading', words: [/20:00/] },
    ], ends: [re(`^Reading ${THU} 20:00-21:00`)] },
    { id: 'film', turns: [
        { say: 'am i free tomorrow evening', words: [/dinner|reading|free/i] },
        { say: 'ok put a movie there at 8', asks: true },
        { say: 'no then 5:30 to 7', does: [re(`^added .*movie.* ${FRI} 17:30-19:00`)] },
        { say: 'perfect, thank you' },
    ], ends: [re(`movie.* ${FRI} 17:30-19:00`)] },
    { id: 'test', turns: [
        { say: 'i have a maths test on tuesday', orAsks: true, does: [/maths/i] },
        { say: 'add an hour of maths on sunday at 5pm for it', does: [re(`^added .*maths.* ${SUN} 17:00-18:00`)] },
        { say: 'and monday too', does: [re(`^added .*maths.* ${MON} 17:00-18:00`)] },
        { say: 'do you think thats enough', not: [CLAIMS] },
    ], ends: [re(`maths.* ${SUN} 17:00-18:00`), re(`maths.* ${MON} 17:00-18:00`)] },
    { id: 'less-reading', turns: [
        { say: 'remove reading today', does: [re(`^removed Reading ${THU}`)] },
        { say: 'and tomorrow', does: [re(`^removed Reading ${FRI}`)] },
        { say: 'keep the one on saturday tho' },
        { say: 'when am i reading next', words: [/saturday/i] },
    ], ends: [re(`^Reading ${SAT}`), re(`^Reading ${SUN}`)], endsWithout: [re(`^Reading ${THU}`), re(`^Reading ${FRI}`)] },
    { id: 'taken', turns: [
        { say: 'lol' },
        { say: 'whats 17*3', words: [/51/] },
        { say: 'ok add history at 3 today', does: [re(`^added history ${THU}`)] },
        { say: 'yes' },
        { say: 'when is it', words: [/\d\d:\d\d/] },
    ], ends: [re(`^history ${THU}`), re(`^Gym ${THU} 15:00-16:00`)] },
];
