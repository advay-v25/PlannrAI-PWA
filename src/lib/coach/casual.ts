import { DAY_WORDS } from './block-resolver';
import { findDates, findTimes } from './destination';
import { asksAboutOption, asksAdvice, goodbye } from './understand';
import { inFull } from './which';

/**
 * Short answers the way people text: "bet", "sat works", "nah another day", "6 baje". Only when the
 * whole message is one of these does the code read it. With one other word in it, it goes to the AI.
 */

/** What was said before the message, as far as it matters for reading it. */
export type State = 'offered' | 'asked yes or no' | 'asked which day' | 'asked which one' | 'moved' | 'question' | 'nothing';

/** Slang, short forms and Hinglish, in the words the rest of the code knows. */
const IN_WORDS: Array<[RegExp, string | ((...m: string[]) => string)]> = [
    [/👍|👌|✅|💯|🙌|🫡/gu, ' yes '], [/👎|❌/gu, ' no '], [/🙏|❤️?|🥰/gu, ' thanks '],
    [/[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F]/gu, ' '],
    [/[’‘`]/g, "'"], [/(\p{L})\1{2,}/gu, '$1'],
    [/\b(?:u|yu)\b/g, 'you'], [/\bur\b/g, 'your'], [/\b(?:pls|plz|plss|plis)\b/g, 'please'], [/\b(?:smth|smthn|sth|sumn)\b/g, 'something'],
    [/\bdiff\b/g, 'different'], [/\b(?:tn|2nite)\b/g, 'tonight'], [/\b(?:eve|evng)\b/g, 'evening'], [/\b(?:mrng|morn)\b/g, 'morning'], [/\b(?:aft|arvo)\b/g, 'afternoon'],
    [/\b(?:dnt)\b/g, "don't"], [/\bcu?dn'?t\b/g, "couldn't"], [/\b(don|can|won|doesn|isn|didn|wouldn|couldn|wasn|haven|hasn)t\b/g, "$1't"], [/\bcannot\b/g, "can't"], [/\bdoes not\b/g, "doesn't"], [/\bdo not\b/g, "don't"], [/\bim\b/g, "i'm"], [/\b(id|ill)\b/g, w => (w === 'id' ? "i'd" : "i'll")],
    [/\b(?:nvm|nvmd|nm)\b/g, 'never mind'], [/\b(?:idk|dunno|idek)\b/g, "i don't know"], [/\bidc\b/g, "i don't care"],
    [/\bmon\b/g, 'monday'], [/\btues?\b/g, 'tuesday'], [/\bweds?\b/g, 'wednesday'], [/\bthurs?\b/g, 'thursday'], [/\bfri\b/g, 'friday'], [/\bsat\b/g, 'saturday'], [/\bsun\b/g, 'sunday'],
    [/\blil\b/g, 'little'], [/\bpost (?=breakfast|lunch|dinner|school|college|class|work|gym)/g, 'after '], [/\bpre (?=breakfast|lunch|dinner|school|college|class|work|gym)/g, 'before '],
    // "Good night" is said before this
    [/\bnight\b/g, 'evening'],
    // Hinglish
    [/\baaj\b/g, 'today'], [/\bkal\b/g, 'tomorrow'], [/\bsubah\b/g, 'morning'], [/\bdop[ae]har\b/g, 'afternoon'], [/\b(?:shaa?m|raat)\b/g, 'evening'],
    [/\b(\p{L}+|\d{1,2}(?::\d\d)?) ke baad\b/gu, 'after $1'], [/\b(\p{L}+|\d{1,2}(?::\d\d)?) (?:se|ke) (?:pehle|pahle)\b/gu, 'before $1'],
    [/\bthod[aie]\b/g, 'a bit'], [/\bbaad(?: (?:mein|me|main))?\b/g, 'later'], [/\b(?:pehle|pahle|jaldi)\b/g, 'earlier'],
    [/\bonce i(?:['’]?ve| have)?(?: eaten| had| finished| done)* (?=breakfast|lunch|dinner|school|college|class|work|gym)/g, 'after '],
    [/\bkoi bhi\b/g, 'any'], [/\bkabhi bhi\b/g, 'anytime'], [/\b(?:kuch|koi|kisi|kissi)(?: aur| dusra| doosra)\b/g, 'another'], [/\baur (?=time|din|day|koi)/g, 'another '], [/\bdin\b/g, 'day'],
    [/\b(?:nahi|nahin|nai|nhi)\b/g, 'no'], [/\b(?:haan|haa|han|ha ji|ji haan|haanji)\b/g, 'yes'],
];

const DAY = `(?:day after tomorrow|${DAY_WORDS})`;
const HOUR = String.raw`(?:\d{1,2}(?::\d\d)?(?: ?(?:am|pm))?)`;

/** What a piece of the message means. Taken out in this order. */
type Piece = 'another day' | 'not then' | 'another time' | 'later' | 'earlier' | 'pick' | 'no' | 'yes' | 'thanks' | 'undo';
const PIECES: Array<[Piece, RegExp]> = [
    ['undo', /\b(?:undo(?: (?:it|that|this))?|(?:go|change it|put it|take it|take that) back|wapas(?: (?:kar|karo|kardo|kar do|kar de|le lo))?|wait no|(?:i )?(?:wasn't|didn't) mean(?:t)?(?: to do)?(?: (?:that|it|this))?)\b/g],
    ['not then', new RegExp(String.raw`\b(?:not(?: on)?|(?:i )?can't(?: do| make)?(?: it)?(?: on)?|any(?:thing| ?time| day)? (?:but|except)) (?:${DAY})\b`, 'g')],
    ['not then', new RegExp(String.raw`\b(?:${DAY})(?:'?s| is| looks)? (?:really |too |so |super |already |totally )?(?:doesn't work|won't work|(?:a )?(?:no go|no good|bad|packed|full|busy|out|crazy|hectic|taken|not (?:good|possible|great|ideal))|no)\b`, 'g')],
    ['another day', /\b(?:(?:do|try|pick|find|on|some|any|a|an)(?: a| an)? )?(?:another|other|different|new|dusr[aei]|doosr[aei]) days?\b/g],
    ['another time', /\b(?:(?:some|any|a|an|have|got|find|show|give)(?: (?:me|any|an|a))? )?(?:another|other|different|new|dusr[aei]|doosr[aei]) (?:times?|slots?|ones?|places?|options?)\b|\b(?:some|any)(?:thing|where|time) (?:else|different)\b|\bwhat else\b/g],
    ['another time', new RegExp(String.raw`\bnot (?:then|that(?: time| one)?|at ${HOUR}|${HOUR})\b|\b(?:that|it|this|that one|that time)?(?:'s| is)? ?(?:doesn't|won't|don't)(?: really)? (?:work|fit|suit)(?: (?:for )?me)?\b|\b(?:i )?can't (?:then|make (?:it|that))\b|\b(?:busy|not free|not around) then\b|\b(?:bad|wrong) time\b|\b(?:no|not) (?:so |that |very |really )?(?:good|great|ideal)\b|\bno go\b|\bi can't do (?:that|it)(?: time)?\b`, 'g')],
    ['later', /\b(?:(?:it'?s |that'?s )?(?:way |bit |a bit |kinda )?too (?:early|soon)|(?:push|move) (?:it|that|this) (?:more|back(?: a bit)?|a (?:bit|little))(?! (?:earlier|sooner|forward)))\b/g],
    ['earlier', /\b(?:it'?s |that'?s )?(?:way |bit |a bit |kinda )?too late\b/g],
    ['pick', /\b(?:you (?:pick|choose|decide|tell me)|(?:your|ur) (?:call|choice|pick)|up to you|(?:tu|tum|aap) (?:hi )?(?:dekh|bata|decide)(?: (?:le|lo|lena|kar|karo|kar le|kar lo|do|de))?|surprise me|(?:i )?(?:don't|doesn't) (?:care|mind|matter)|(?:it )?doesn't matter|what(?:ever|evs)(?: works)?|whichever|wherever|when(?:ever)?(?: (?:i'm|you're|it's|its|i am))? free|whenever|any ?time|any ?day|any(?: one)?(?: is)?(?: (?:fine|works|ok|good))?|(?:i )?(?:don't know|have no idea|no idea)|not sure|no preference|best one)\b/g],
    ['no', /\b(?:no need|no thanks|no thank you|never ?mind|forget (?:it|that|about it)|(?:just )?leave (?:it|that)(?: (?:be|alone|there|then|as it is|as is))?|drop it|don't(?: (?:bother|worry(?: about it)?|do (?:it|that)))?|rehne? (?:de|do|dena)|rahne? (?:de|do)|chhod(?: (?:de|do))?|chod(?: (?:de|do))?|not (?:now|rn|right now)|maybe (?:later|not)|i'm (?:good|fine|ok|okay)|i'll pass|pass|mat(?: (?:kar|karo))?|no|nah|nope|naah|na|nay|nuh uh|noo)\b/g],
    ['thanks', /\b(?:thanks|thank you|thank u|thx|ty|tysm|tyy|tq|cheers|shukriya|dhanyavaad|dhanyawad|(?:you're|your|you) (?:the best|a lifesaver|a legend|amazing|great)|love (?:it|you)|nice(?: one)?)\b/g],
    ['yes', /\b(?:yes|yeah|yea|yep|yup|yess|yass|yas|ya|ye|yeh|yessir|k|kk|ok|okay|oki|okie|okk|alr|alright|aight|bet|sure|for sure|fosho|fs|ofc|of course|definitely|absolutely|deal|say less|why not|(?:go|let's go|lets go) for it|go ahead|(?:let's |lets |cool |please )?do (?:it|that|this)|sounds (?:good|great|fine|right|like a plan)|(?:kar|kr) ?(?:de|do|dena|dijiye)|theek(?: hai| h)?|thik(?: hai| h)?|sahi(?: hai| h)?|chalega|chalo|perf|perfect|cool|great|good|fine|works|that works|lgtm|sgtm|i'm (?:down|in)|down)\b/g],
];
/** Says nothing by itself, next to one of the pieces above. */
const FILLER = new Set(`a an the hmm hm mhm um uh uhh umm er oh ah eh lol lmao haha so well then though tho actually instead rather just please maybe perhaps probably ig guess i i'd say think honestly tbh ngl man bro bruh dude yaar bhai buddy
    it it's its that that's thats this is be will would should should'll could can we you me my for to on at in by around about like more make put move do doing let let's lets how what if ok hai h ho ko pe par mein me kar karo kardo de do karna karenge dunga dungi karunga lunga
    better best good great fine works work working ideal easier nicer prefer want wanna gonna going need with and or still really very pretty totally kinda sorta sorry meant mean now right ish somewhere sometime early`.split(/\s+/));

/** These say where, next to a day or a time */
const KEPT = new Set('to at on in by around about the'.split(' '));

const blank = (text: string, found: Array<{ index: number; length: number }>) =>
    [...text].map((c, i) => (found.some(f => i >= f.index && i < f.index + f.length) ? ' ' : c)).join('');

/** In the words the rest of the code knows. */
export const inPlainWords = (typed: string): string =>
    IN_WORDS.reduce((rest, [short, full]) => rest.replace(short, full as string), inFull(typed.normalize('NFC')).toLowerCase())
        .replace(/[!…;"“”()]+/g, ' ').replace(/\s+/g, ' ').trim();

export interface Short {
    /** What they mean, in words that `requests.ts` reads */
    text: string;
    means: 'yes' | 'no' | 'another day' | 'not then' | 'another time' | 'later' | 'earlier' | 'pick' | 'place' | 'thanks' | 'undo';
}

/** Days they rule out, anywhere in a message: "im dead today do another day". `other`: any but the one she offered. */
export function daysRefused(typed: string): { days: string[]; other: boolean } {
    // The comma stays: "cant make it, saturday instead" does not rule out Saturday
    const plain = inPlainWords(typed).replace(/[.?]+/g, ' ').replace(/\s+/g, ' ');
    const pattern = (piece: Piece) => PIECES.filter(([p]) => p === piece).map(([, r]) => r);
    return { days: pattern('not then').flatMap(r => plain.match(r) ?? []).flatMap(m => m.match(new RegExp(DAY, 'g')) ?? []), other: pattern('another day').some(r => (plain.match(r) ?? []).length > 0) };
}
/** What is left without the days they rule out: "today's packed, sat would be nicer" is about Saturday. */
export const withoutRefusals = (typed: string): string => PIECES.filter(([p]) => p === 'not then' || p === 'another day')
    .reduce((rest, [, r]) => rest.replace(r, ' '), inPlainWords(typed));
export const wantsAnother = (typed: string): boolean => PIECES.filter(([p]) => p === 'another time' || p === 'no').some(([, r]) => (inPlainWords(typed).match(r) ?? []).length > 0);
const THEN = String.raw`(?:then|(?:at|around|during) (?:that|the same|this) (?:time|hour)|that time|(?:us|usi|ussi) (?:time|waqt)|tab)`;
/** Something else is on at that time: "I've my piano lesson then", "it overlaps with school". Not "I have time then". */
const CLASHES = [
    /\b(?:it|that|this|which|they|time|slot)(?:'?s|'?ll| will| would| be| is| kinda| totally)* (?:clash\w*|overlap\w*|collid\w*|conflict\w*|(?:right )?(?:in the middle of|during|when i(?:'m| am| have|'ve| go)))\b/,
    new RegExp(String.raw`\b(?:have|have got|'ve|'ve got|got|there'?s|having) (?!(?:it|this|that|you|time|nothing|no|none|space|room|to (?:go|say|admit))\b)(?:[\p{L}\d'-]+ ){1,5}${THEN}(?=$|[ ,.!])`, 'u'),
    new RegExp(String.raw`\b(?!(?:it|that|this|what|time|everything|nothing|free)\b)[\p{L}'-]+(?:'s| is| starts| hai| hoti hai| hota hai) (?:on |also )?${THEN}(?=$|[ ,.!])`, 'u'),
    new RegExp(String.raw`(?:^|[ ,])${THEN} (?:(?:my|to|toh|meri|mera) )?(?!(?:time|free|khali)\b)[\p{L}'-]+ (?:hai|h|hoti hai|hota hai)\b`, 'u'),
];
export const clashes = (typed: string): boolean => {
    const plain = inPlainWords(typed);
    return !plain.includes('?') && !/\b(?:free|nothing|cancel\w*|not (?:clash|overlap)\w*|(?:doesn't|don't|won't) (?:clash|overlap|collide|conflict))\b/.test(plain) && CLASHES.some(c => c.test(plain));
};
/** What was meant, in the word the AI gives for it. */
export function shortFor(reply: string): Short | null {
    const word = reply.trim().toLowerCase();
    const known: Record<string, Short> = {
        yes: { means: 'yes', text: 'yes' }, no: { means: 'no', text: 'no' }, 'another day': { means: 'another day', text: 'another day' }, 'another time': { means: 'another time', text: 'no, another time' },
        later: { means: 'later', text: 'no, later' }, earlier: { means: 'earlier', text: 'no, earlier' }, 'you pick': { means: 'pick', text: 'you pick' }, undo: { means: 'undo', text: 'undo' }, thanks: { means: 'thanks', text: 'thanks' },
    };
    return known[word] ?? (/^not \w+day\b|^not to(?:day|morrow)\b/.test(word) ? { means: 'not then', text: word } : null);
}
/** To "Which one?": the first, the second, or both. */
export function readWhich(typed: string, /** HH:MM, of each she named */ starts: string[] = []): number | 'both' | null {
    const plain = inPlainWords(typed).replace(/[.,?]+/g, ' ').trim();
    // "The 10 one"
    const hour = plain.match(/^(?:the |at )*(\d{1,2})(?::(\d\d))? ?(am|pm)?(?: (?:one|wal[aei]|please))*$/);
    if (hour) {
        const fits = starts.flatMap((s, i) => (+s.slice(0, 2) % 12 === +hour[1] % 12 && s.slice(3, 5) === (hour[2] ?? '00') && (!hour[3] || (hour[3] === 'pm') === +s.slice(0, 2) >= 12) ? [i] : []));
        return fits.length === 1 ? fits[0] : null;
    }
    const m = plain.match(/^(?:(?:um+|uh+|hmm*|the|move|do|yes|ok|just|lol|cancel) )*(?:(both|dono|all|all of (?:them|em)|both of (?:them|em))|(first|1st|pehl[aei]|former)|(second|2nd|dusr[aei]|doosr[aei]|latter))(?: (?:one|wal[aei]|please|then|ig|i guess))*$/);
    return m ? (m[1] ? 'both' : m[2] ? 0 : 1) : null;
}

/** Null when there is anything in it that is not one of these, or when it can mean two things. */
export function readShort(typed: string, state: State, today: string): Short | null {
    if (typed.length > 60 || state === 'nothing' || state === 'question' || state === 'asked which one') return null;
    // "Is tomorrow better?" asks, and "good evening" greets
    if (asksAboutOption(typed) || asksAdvice(typed) || goodbye(typed) || /^\W*(?:good (?:morning|afternoon|evening|night)|should)\b/i.test(typed)) return null;
    const plain = inPlainWords(typed).replace(/\?+$/g, '').replace(/[.?]+/g, ' ').replace(/\s*,\s*/g, ' , ').replace(/\s+/g, ' ').replace(/^[ ,]+|[ ,]+$/g, '');
    if (!plain) return null;

    const found: Piece[] = [], days: string[] = [];
    let rest = plain;
    for (const [piece, pattern] of PIECES) {
        rest = rest.replace(pattern, m => {
            if (piece === 'not then') days.push(...m.match(new RegExp(DAY, 'g')) ?? []);
            found.push(piece);
            return ' ';
        });
    }
    // A place: a day, a time, a part of the day, "after dinner"
    let place = rest.replace(/\b(\d{1,2})ish\b/g, '$1').replace(/\b([1-9]|1[0-2])([0-5]\d)\b(?!:)/g, '$1:$2');
    // A bare hour, unless it is a length or a date
    place = place.replace(/(?<![\d:/]|\b(?:at|by|before|after|around|about|from|to) )\b(\d{1,2})\b(?![:/\d]|\s*(?:am|pm|st|nd|rd|th|min\w*|m|h|hrs?|hours?|days?|weeks?|(?:of )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)))/g, (h, n) => (+n >= 1 && +n <= 23 ? `at ${h}` : h));
    if (findDates(place, today).some(d => !d.date)) return null;
    place = place.replace(/\b(?:that|this) one\b/g, 'it');
    let left = blank(place, [...findDates(place, today), ...findTimes(place)]);
    left = left.replace(/\b(?:after|before) (?:i |i've |ive |have |had )*(?:my )?(?:breakfast|lunch|dinner|school|college|class|work|gym)\b/g, ' ')
        .replace(new RegExp(`\\b(?:${DAY})(?:'?s)?\\b`, 'g'), ' ').replace(/\b(?:morning|afternoon|evening|night)(?:'?s)?\b/g, ' ');
    const hasPlace = left !== place;
    const way = /\blater\b/.test(left) ? 'later' : /\b(?:earlier|sooner)\b/.test(left) ? 'earlier' : null;
    left = left.replace(/\b(?:later|earlier|sooner|a bit|bit|little|slightly|any)\b/g, ' ');
    if (left.split(/[^\p{L}\p{N}']+/u).some(w => w && !FILLER.has(w))) return null;

    const kinds = new Set<Piece>(found);
    if (way) kinds.add(way);
    const said = (...list: Piece[]) => list.some(k => kinds.has(k));
    const asked = place.replace(/\b(today|tomorrow|tonight|\p{L}+day|morning|afternoon|evening)'?s\b/gu, '$1').split(/\s+/)
        .filter(w => w !== ',' && (KEPT.has(w) || !FILLER.has(w.replace(/[^\p{L}']/gu, '')))).join(' ').replace(/(?:^|\s)(?:to|on|in|by|around|about|the)$/, '').trim();

    if (said('undo')) return state === 'moved' && !hasPlace && !said('pick', 'another day') ? { means: 'undo', text: 'undo' } : null;
    if (said('later', 'earlier')) {
        if (said('another day', 'not then', 'pick') || said('later') === said('earlier')) return null;
        const direction = said('later') ? 'later' : 'earlier';
        // "Later" to "Should I?" is not now
        if (state === 'asked yes or no' && direction === 'later' && !hasPlace && !found.includes('later')) return { means: 'no', text: 'no, leave it' };
        if (state === 'asked which day' && !hasPlace) return null;
        // After a move it can be about anything: "later!" is also goodbye
        if (state === 'moved' && !hasPlace && ![...kinds].some(k => k !== 'yes' && k !== way) && !found.includes('later') && !/\b(?:bit|little|slightly|can|make|more)\b/.test(place)) return null;
        const day = place.match(new RegExp(DAY))?.[0], part = place.match(/\b(?:morning|afternoon|evening)\b/)?.[0];
        const bit = /\b(?:bit|little|slightly)\b/.test(plain) ? 'a bit ' : '';
        return { means: direction, text: `no, ${bit}${direction}${day ? ` ${day}` : ''}${part && !day?.includes(part) ? ` ${part}` : ''}` };
    }
    if (said('not then') || said('another day')) {
        if (hasPlace) return null;
        return said('not then') ? { means: 'not then', text: `not ${days.join(' or ')}` } : { means: 'another day', text: 'another day' };
    }
    if (hasPlace) {
        if (said('another time', 'pick', 'thanks')) return null;
        // "No 6" is about where it is now. "Yes 6" is just 6
        const no = said('no') || /\b(?:meant|sorry|actually)\b/.test(plain) ? 'no, ' : '';
        return { means: 'place', text: `${no}${asked}` };
    }
    if (said('another time')) return said('pick') ? null : { means: 'another time', text: 'no, another time' };
    if (said('pick')) return { means: 'pick', text: 'you pick' };
    if (said('no')) {
        // "No it's fine" is a no. "No yes" is neither
        return /\b(?:yes|yeah|yep|sure|do it|go ahead)\b/.test(plain) ? null : { means: 'no', text: 'no' };
    }
    if (said('thanks')) return state === 'moved' || !said('yes') ? { means: 'thanks', text: 'thanks' } : { means: 'yes', text: 'yes' };
    if (said('yes')) {
        if (state === 'asked which day') return null;
        return state === 'moved' ? (/\b(?:yes|yeah|yep|do it|go ahead)\b/.test(plain) ? null : { means: 'thanks', text: /\b(?:ok|okay|k|kk|alright|aight|alr)\b/.test(plain) ? 'ok' : 'thanks' }) : { means: 'yes', text: 'yes' };
    }
    return null;
}
