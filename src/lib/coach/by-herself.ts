import { say, type CoachEnv, type Outcome } from './act';
import { moveTopic } from './about-topic';
import { hasEnded, isDestinationAt, isImmutableTarget, toWords } from './block-resolver';
import { carryOut, moveIt } from './carry-out';
import { inPlainWords } from './casual';
import type { CoachContext } from './context-builder';
import { statedLength } from './busy-window';
import { splitClauses } from './clauses';
import { findDates, findTimes, parseDestination } from './destination';
import { blocksIn } from './facts';
import { held } from './held';
import { isPutOff, notThen, refusesItsDay, withoutItsDay, withoutNotThen } from './not-then';
import type { CoachRequest } from './pending';
import { describeImmutableBlock } from './response-generator';
import { topicOf, type Topic } from './topic';
import { asksAdvice } from './understand';
import { daysSaid, fixedOne, inFull, namedIn, partsSaid, pointsAt, sameTitle, sameWord, unknownWords, type Look } from './which';
import { dayName, nameIs, timeAndDay } from './wording';

/**
 * Donna never asks when. The AI likes to: "When would you like to fit SiteSmith in?" So when it asks
 * back, or when none answers, the code looks at what they wrote: which block or goal, and what should
 * happen to it. Where it goes is found on the calendar, and there is Undo.
 */

/** What should happen. `away`: not on that day. `missing`: it is not there, or not going to be. `missed`: it did not happen. */
export type Deed = 'away' | 'missing' | 'missed' | 'move' | 'remove' | 'done';

const MY = String.raw`(?:(?:my|the|any|some|that|out on|to|in|on|for|doing|today's|tonight's|tomorrow's) )*`;
/** A few words in between: "find some time today for X" */
const FEW = String.raw`(?:(?!X\b)[\w':]+ ){0,4}`;
const DAY = String.raw`(?:today|tonight|tomorrow|kal|parso|this (?:morning|afternoon|evening)|(?:next )?\w+day)`;
const MOVES = String.raw`(?:move|shift|push|postpone|delay|reschedule|resched|slide|bump|relocate|rearrange)`;
/** The name of the block is an X here, and so is "it". */
const DEEDS: Array<[Deed, RegExp[]]> = [
    ['missed', [
        String.raw`\b(?:missed|forgot(?: all)?(?: about)?|forgot to do|didn't (?:even )?(?:do|get to|make|make it to|finish|manage|go to|have time for)|couldn't (?:do|get to|make|make it to|finish|manage|go to)|never (?:did|got to)) ${MY}X\b`,
        String.raw`\bX ${FEW}(?:no|nahi) (?:hua|hui|kiya|ki|(?:ho|kar|kr) pa(?:y|ay)[ai])\b`, String.raw`\bX (?:\w+ )?(?:miss ho|reh|rah|chhoot|choot) (?:gay[ai]|gaa?)\b`,
    ].map(p => new RegExp(p))],
    ['away', [
        String.raw`\b(?:can't|can not|cannot|won't|not able to|unable to)(?: (?:even|really|be able to|possibly))* (?:do|make|make it to|make it for|get to|get around to|go to|go for|go|come to|attend|finish|fit|fit in|manage|be at|be doing|start|work on|have time for) ${MY}X\b`,
        String.raw`\bX ${FEW}(?:can't|won't|isn't|ain't|aint|is not|not)(?: (?:gonna|going to|be))* (?:happen|happening|work out|possible|doable)\b`,
        String.raw`\bX ${FEW}(?:doesn't|won't|isn't|ain't|not)(?: (?:gonna|going to|be|get|getting|really))* (?:done|work|working|fit)\b`,
        String.raw`\b(?:can't|won't|isn't|ain't|aint|not) (?:gonna |going to )?(?:happening|happen) ${FEW}X\b`,
        String.raw`\bnot (?:gonna |going to |be )*(?:do|doing|make|making|make it to|making it to|get to|getting to|attend|attending|go to|going to|go for|going for|manage) ${MY}X\b`,
        String.raw`\b(?:no|don't have|won't have)(?: (?:any|the|enough|much))? (?:time|energy)(?: ${DAY})?(?: left)? (?:for|to do|to make) ${MY}X\b`, String.raw`\bX ${FEW}no time\b`,
        String.raw`\btoo (?:busy|tired|sick|ill|exhausted|drained|sore|sleepy) ${FEW}(?:for|to do|to go to) ${MY}X\b`,
        String.raw`\b(?:i'll|i will|gonna|going to|have to|gotta|will|imma) (?:\w+ )?miss (?:out on )?${MY}X\b`, String.raw`\bmiss ${MY}X (?:on )?${DAY}\b`,
        String.raw`\bX ${FEW}(?:no|nahi|nhi) (?:hoga|hogi|karna|(?:ho|kar|kr|ja) ?(?:pa\w*g[ai]\w*|sak\w*|rah\w*)?)(?! pa(?:y|ay)[ai]\b)`,
        String.raw`\bno (?:ho|kar|kr) ?(?:pa\w*g[ai]\w*|sak\w*) X\b`, String.raw`\bX (?:\w+ )?(?:miss ho|reh|rah) ja(?:y|e)\w*\b`,
    ].map(p => new RegExp(p))],
    ['missing', [String.raw`^${FEW}missing ${MY}X\b`, String.raw`\bX (?:is |'s )?missing\b`].map(p => new RegExp(p))],
    ['remove', [
        String.raw`\b(?:cancel|cancelling|canceling|skip|skipping|delete|remove|drop|dropping|scrap|ditch|ditching|get rid of|call off) ${MY}X\b`, String.raw`\btake ${MY}X off\b`,
        String.raw`\bX (?:\w+ )?(?:cancel|skip|hata) ?(?:kar|kr|do|de|ho)\w*\b`, String.raw`^no X ${DAY}\b`, String.raw`\bX(?: is|'s)? off ${DAY}\b`,
    ].map(p => new RegExp(p))],
    ['done', [
        String.raw`^${FEW}(?:finished|completed|done with|wrapped up) ${MY}X\b`, String.raw`^(?:(?:ok|okay|yes|hey|so|and|just|already|i|i've|actually) )*did ${MY}X(?: (?:today|already|earlier|yesterday|this morning))?(?: \.)?$`, String.raw`\bX (?:is |'s )?(?:all )?done\b`, String.raw`\bX (?:ho gay[ai]|kar li(?:y[ae])?)\b`,
    ].map(p => new RegExp(p))],
    ['move', [
        String.raw`\b${MOVES} (?!on\b)${FEW}X\b`, String.raw`\bX ${FEW}(?:move|shift|postpone|reschedule|badal|aage|daal|dal|rakh) ?(?:kar|kr|de|do|ho)\w*\b`,
        String.raw`\b(?:put|bring|switch|do|have|make|schedule|plan) ${MY}X (?=.*(?:\b${DAY}\b|\blater\b|\bearlier\b|\bsomewhere\b|\bsome ?time\b|\banother\b|\binstead\b|\d|\bafter\b|\bbefore\b))`,
        String.raw`\b(?:find|make|get|give|need) ${FEW}(?:time|times|space|slot|spot|room|place|gap|hour|window|day|home) ${FEW}X\b`,
        String.raw`\b(?:fit|squeeze|slot|sneak) ${FEW}X\b`, String.raw`\b(?:new|another|different|other|better) (?:time|day|slot|spot|place) ${FEW}X\b`,
        String.raw`\bX ${FEW}(?:needs?|has|gotta|must|should|got|have)(?: to)? (?:(?:go |be )?(?:somewhere|some other|some time|elsewhere)|(?:go |be )?(?:to |on )?${DAY}|be moved|move|moved|moving|shifting|rescheduling|get moved|go to another|(?:a |an )?(?:new|different|better|other|another)? ?(?:time|day|slot|place|spot|home))\b`,
        String.raw`\bX (?:to |on |at |for )?(?:somewhere|some ?time|some other|another|a different) ?(?:else|time|day|slot|place)?\b`, String.raw`\bX (?:to |on |for )?${DAY}(?: (?:morning|afternoon|evening))? (?:instead|please|then)\b`,
        String.raw`\bX ${FEW}(?:ke liye|ko) ${FEW}(?:time|jagah|slot)\b`,
    ].map(p => new RegExp(p))],
];

/** Thinking out loud, a wish, or the past: nothing is asked. */
const UNDECIDED = /\b(?:might|maybe|perhaps|not sure|don't know (?:if|whether|about)|thinking (?:of|about)|wish|hope|hopefully|wonder\w*|(?:could|should|would)(?:'ve| have)|used to|remember when|imagine|unless|if|except|supposed to be (?:fun|easy)|tempted|feel(?:s|ing)? like|shayad)\b/;
/** "Don't move gym", "can't skip gym" */
const NOT_THAT = /\b(?:can't|won't|don't|not|never|shouldn't|didn't|no need to|not gonna|not going to)(?: (?:\w+ )?)(?:miss|missing|skip|skipping|cancel\w*|move|moving|shift|push|postpone|drop|forget|touch|wait|change|reschedule|believe|stand|even|tell|complain)\b/;
/** It names it, and says nothing about when: what it has or needs, what it should become, or something that is only from it, about it or like it. */
const NOT_ABOUT_WHEN = new RegExp([
    // "Gym got new machines", not "gym got rained out", "gym needs to wait", "gym needs a new home"
    String.raw`\bX ${FEW}(?:has|have|had|got|gets|needs|need|wants|gives|made|makes)(?: me)? (?!to\b|moving\b|shifting\b|rescheduling\b|\w+(?:ed|en)\b|\S+ (?:up|out|off|down|over)\b)(?!.*\b(?:time|times|day|slot|spot|place|home|hour|gap|later|earlier|elsewhere|another|break from)\b)\w`,
    // "My gym buddy"
    String.raw`\bX (?:budd(?:y|ies)|friends?|teacher|coach|trainer|partner|bag|shoes|clothes|streak)\b(?!.*\bX\b)`,
    String.raw`\bX (?:should|could|will|would|can|might|must) (?!(?:\S+ ){0,3}?(?:somewhere|another|other|later|earlier|elsewhere|instead|moved?|on|at|to|before|after|${DAY})\b)`,
    String.raw`\b(?<!(?:rid|out|forgot|forgot all) )(?:from|about|of|like|than) ${MY}X\b`, String.raw`\bX ${FEW}on (?:my|the|your) (?!calendar|plan|schedule|weekend)\w+`,
].join('|'));
/** Telling her how it went, how it is, or what they did: no request, whatever the AI makes of it. */
const TELLS = new RegExp([
    String.raw`\bX (?:(?!,|and\b|but\b|i\b)\S+ ){0,6}(?:is|was|are|were|be|been|feels?|felt|looks?|looked|sounds?|seems?|seemed|goes|made|helped|gave|taught|went (?:\w+ )?(?:well|great|good|fine|ok|okay|bad|badly|amazing|awesome|perfect\w*|smooth\w*|better|terribl\w*|awful|horribl\w*))\b`,
    // "Gym smells weird", "gym helps": what it does
    String.raw`\bX (?:(?:in|on|at|really|just|always|still|later|\w+ly) (?:\w+ )?)*(?!needs|has|his|this|is|was|always|sometimes|us|ours|yours|sess|class|plus|pls|as|its|instead)\w{2,}[^s\W]s\b`,
    String.raw`\b(?:love|loved|loving|like|liked|hate|hated|enjoy\w*|proud|excited|happy|glad|obsessed|nervous|scared|stoked|hyped|worr\w*|remember|dreamt|dreamed|thank\w*|miss)\b`,
    String.raw`\b(?:i|we|i've|we've)(?: (?:just|finally|already|really|also))? (?!missed|skipped|forgot|slept|overslept|needed|wanted|moved|double|promised|planned|booked|scheduled|agreed|need)(?:\w{2,}ed|did|made|had|got|told|built|spent|went|won|sent|wrote|started|began|learnt|met|saw|showed|gave|understand|know) `,
    String.raw`\b(?:i'm|i am) (?!busy|out|away|sick|ill|tired|gonna|going|not|late|free|stuck|travel\w*|exhausted|leaving|in\b)`,
    // "gym bahut hard tha"
    String.raw`\bX .*(?:\bth[ai]\b|\bthe(?= \.|$)|\b(?:maza|mazaa) \w+|\b(?:aay|lag|mil)[aie]\b(?! hai)|(?<!\b(?:karn[aie]|jan[aie]|den[aie]|rakhn[aie]|rah[aie]|daaln[aie]) )\bhai\b)`,
    String.raw`\b\w+s me\b`, String.raw`\b(?:lol|lmao|haha\w*)\b`,
].join('|'));
/** In the way, spoilt, too late: then it is about when after all */
const SPOILT = /\b(?:clash\w*|overlap\w*|conflict\w*|collid\w*|in the way|too (?:late|early)|bad time|a problem|messed up|ruined|cancelled|(?:be|been|get|is|was) (?:moved|shifted|postponed)|re-?schedul\w*|impossible|no go|off|somewhere else|another (?:time|day)|not (?:happening|possible|working)|during|same time|on top of|in the middle of|not|nahi|isn't|wasn't|didn't|can't|won't|doesn't|ain't|no|later(?! in\b)|earlier)\b/;
/** Is something asked at all? Only for when the AI saw a change and the message does not say which. */
export function onlyTells(typed: string, titles: string[]): boolean {
    const plain = inPlainWords(typed).replace(/\bain?'?t\b/g, "ain't"), text = titles.length > 0 ? withX(plain, titles) : words(plain);
    if (asksAdvice(typed) || (ASKS.test(text) && !POLITELY.test(text)) || (typed.includes('?') && !POLITELY.test(text))) return true;
    if (STAYS.test(text) || UNDECIDED.test(text) || NOT_THAT.test(text) || SOMEBODY_ELSE.test(text) || HABIT.test(text) || NOT_ABOUT_WHEN.test(text)) return true;
    return TELLS.test(text) && !SPOILT.test(text);
}
const STAYS = /\b(?:keep|leave(?! X out)|stays?|staying)\b/;
const HABIT = /\b(?:always|usually|often|sometimes|never(?! (?:got|did|made|had|happened|started|went))|every time)\b/;
/** "Missing gym so much" */
const LONGING = /\b(?:so much|so bad|badly|already|lately|the old|those days|vibes)\b|\blol\b|\bhaha\b/;
/** "My friend can't make it to gym" */
const SOMEBODY_ELSE = /\b(?:he|she|they|friends?|coach|buddy|partner|mom|mum|dad|brother|sister|trainer|teacher|sir|everyone|everybody|nobody|someone|bro|people)(?:'s)? (?:\w+ )?(?:can't|won't|isn't|cancel\w*|missed|missing|is|are|said|says|wants?|told|didn't|couldn't|no)\b/;
const ASKS = /^\W*(?:(?:so|and|ok|okay|hey|wait|but|btw) )*(?:what(?!ever)|when(?!ever)|why|how(?! about)|who|where(?!ver)|which|whens|whats|hows|is|are|am|was|were|did|does|has|do (?:i|you|we|they)|have (?:i|you|we|they))\b/;
/** "Can you move gym?" is asked politely, "can i skip gym?" is a question. */
const POLITELY = /\b(?:can|could|will|would) (?:you|we|i|it|X|that|this)\b|\bplease\b|\bhow about\b/;
const PERMISSION = /\b(?:can|could|may) i\b|\b(?:ok|okay|fine|allowed) (?:if|to)\b/;

/** "What happens if i miss gym?" Not "can you move gym?" */
export const onlyAsks = (typed: string): boolean => { const plain = inPlainWords(typed); return ASKS.test(plain) && !POLITELY.test(plain); };

const words = (text: string) => text.replace(/[,;:]+(?= |$)/g, ' ,').replace(/[.?!]+(?= |$)/g, ' .').replace(/\s+/g, ' ').trim();
/** "missing sitesmith today" is "missing X today". */
function withX(plain: string, titles: string[]): string {
    const own = titles.flatMap(toWords).filter(w => w.length > 1);
    const text = words(plain).split(' ').map(w => {
        const bare = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/'s$/, '');
        return bare && own.some(t => sameWord(bare, t)) ? 'X' : w;
    }).join(' ');
    // "Gym and reading" is one thing for both. "Cancel gym, reading is enough" is two
    return text.replace(/\bX(?: X)+\b/g, 'X').replace(/\bX(?: (?:,|(?:, )?(?:and|aur|&)) X)*(?: ,)? (?:and|aur|&) X\b/g, 'X').replace(/\bX (?:block|session|class|wala)\b/g, 'X');
}
const PRONOUN = /\b(?:it|that one|this one|that|this(?! (?:morning|afternoon|evening|week|time))|isko|usko|ise|use|ye|yeh|wo|woh)\b/;
/** "aaj nahi hoga", "wont happen today": what will not happen is what they were talking about. */
const NOTHING_NAMED = /^(?:(?:sorry|ok|okay|no|actually|bro|yaar|man) )*(?:(?:today|tonight|tomorrow|kal) )?(?:can't(?: do| make)?|won't(?: be able to)?(?: do| make)?|won't happen|ain't happening|not (?:happening|possible|gonna happen)|no time|no (?:hoga|ho|kar)(?: pa\w*g[ai]\w*)?)(?: (?:today|tonight|tomorrow))?(?: (?:sorry|yaar|bro|man|please))*(?: \.)?$/;

/** Null when nothing is asked, or when it is more than one thing. */
export function readDeed(typed: string, titles: string[]): Deed | null {
    const plain = inPlainWords(typed).replace(/\bain?'?t\b/g, "ain't");
    const named = titles.length > 0;
    let text = named ? withX(plain, titles) : words(plain).replace(PRONOUN, 'X');
    if (!text.includes('X')) {
        if (named || !NOTHING_NAMED.test(text)) return null;
        return 'away';
    }
    // The name in two places: two things are said about it
    if ((text.match(/\bX\b/g) ?? []).length > 1) {
        if (titles.length > 1) return null;
        text = text.replace(/\b(?:it|that)\b/g, 'X');
        if (named) text = text.slice(0, text.indexOf('X') + 1) + text.slice(text.indexOf('X') + 1).replace(/\bX\b/g, 'it');
    }
    if (asksAdvice(typed) || UNDECIDED.test(text) || NOT_THAT.test(text) || SOMEBODY_ELSE.test(text) || (ASKS.test(text) && !POLITELY.test(text))) return null;
    if (typed.includes('?') && !POLITELY.test(text)) return null;
    if (NOT_ABOUT_WHEN.test(text)) return null;
    // One or the other, a part of it, or not that one: more than the code can tell
    if (/\b(?:or|instead of|rather than|all|every\w*|each|both|goals?)\b/.test(text)) return null;
    const found = new Set(DEEDS.filter(([, patterns]) => patterns.some(p => p.test(text))).map(([deed]) => deed));
    if (found.has('missing') && LONGING.test(text)) return null;
    // "Missing X today, move it to sat": where it goes is said as well
    if (/\b(?:move|shift|push|put|reschedule|do) it\b/.test(text) && [...found].some(d => d !== 'remove' && d !== 'done')) found.add('move');
    if (/\b(?:cancel|skip|drop|delete|remove) it\b|\btake it off\b/.test(text)) found.add('remove');
    if (found.has('done')) return found.size === 1 ? 'done' : null;
    // "Skipping gym today, put it some other time"
    if (isPutOff(text) && !found.has('done')) return 'away';
    if (found.has('remove')) return found.has('move') || (PERMISSION.test(text) && typed.includes('?')) || /\d|\b(?:not|but|half|part|and|then|onto|into|until|till|for now)\b/.test(text) ? null : 'remove';
    // "Couldn't do gym, find another time": it is moved, and it was missed
    return (['missed', 'away', 'missing', 'move'] as const).find(d => found.has(d)) ?? null;
}

const nameOf = (b: any): string => (b?.title || b?.context || '').trim();

/** The blocks, the goal and the task of the name they wrote. */
interface About { rows: any[]; titles: string[]; goals: any[]; todo?: any }
function about(text: string, blocks: any[], ctx: Pick<CoachContext, 'goals'> & Partial<Pick<CoachContext, 'todos'>>): About {
    const beside = parseDestination(text, { today: '2000-01-01', calendarDate: '2000-01-01' }, true)?.near?.name;
    const own = <B>(list: B[]) => list.filter(b => !beside || namedIn(beside, [b]).length === 0);
    const rows = own(namedIn(text, blocks.filter(b => !isImmutableTarget(b))));
    let goals = own(namedIn(text, (ctx.goals || []).filter((g: any) => (g.status ?? 'active') === 'active')));
    // A block of that goal has another name, or the goal has the name of the block
    const ofGoal = rows.length > 0 ? rows : blocks.filter(b => goals.some((g: any) => g.id === b.goal_id) && !isImmutableTarget(b));
    if (rows.length > 0) goals = goals.filter((g: any) => rows.some(b => sameTitle(b, g) || b.goal_id === g.id));
    const titles = [...new Set([...rows.map(nameOf), ...goals.map((g: any) => g.title as string)])];
    const todos = titles.length > 0 ? [] : own(namedIn(text, (ctx.todos || []).filter((t: any) => !t.is_completed)))
        .filter((t: any) => toWords(t.title).every(w => toWords(text).some(s => sameWord(s, w))));
    return { rows: ofGoal, titles: titles.length > 0 ? titles : todos.map((t: any) => t.title), goals, ...(todos.length === 1 ? { todo: todos[0] } : {}) };
}

/** Does the message name a block, a goal or a task? Then "Which block do you mean?" is no answer. */
export const namesSomething = (message: string, ctx: CoachContext): string[] => about(inFull(message), blocksIn(ctx), ctx).titles;

/** "today's", "aaj ka" */
const OWNED = /^(?:['’]s| ka| ki| ke| wal[aei])\b/i;
/** What they said about where it goes, in the way the AI gives it. */
function placeIn(text: string, env: CoachEnv) {
    const open = withoutNotThen(text), read = parseDestination(open, env, true);
    // "Aaj ka gym kal pe", "today's gym to tomorrow": the first day only says which one
    const said = daysSaid(open, env), going = said.filter(d => !OWNED.test(open.slice(d.index + d.word.length)));
    const day = (going.length > 0 ? going : said).flatMap(d => d.dates.find(x => x >= env.today) ?? [])[0];
    const [part] = partsSaid(open);
    const near = read?.near && { [read.near.side]: read.near.name };
    const length = statedLength(open);
    return { ...(length ? { length } : {}), ...(day ? { day } : {}), ...(read?.times ? { time: read.times[0] } : {}), ...(part ? { part } : {}), ...near };
}

export interface ByHerself {
    outcome: () => Promise<Outcome | null>;
    /** It is not on the calendar on that day: nothing the AI took instead is right */
    absent: boolean;
    deed: Deed;
    /** Only the AI's question says that something is asked */
    asked?: boolean;
    /** The one block that it is about */
    only?: string;
}

/** Null when nothing is asked for, or when nobody can know what it is about. */
export async function byHerself(env: CoachEnv, typed: string, before: string, { alone, change }: { /** No AI read it: only what is clear to the last word, and nothing is taken off */ alone?: boolean; /** The AI asked for a time, so it saw a change */ change?: boolean } = {}): Promise<ByHerself | null> {
    const ctx = await env.context();
    const message = inFull(typed), blocks = blocksIn(ctx), topic = topicOf(env.conversation);
    let found = about(message, blocks, ctx);
    let deed = readDeed(typed, found.titles), open = message;
    const asked = !deed;
    // It names one thing, and the AI asked where that goes: then it goes somewhere
    if (!deed && change && found.titles.length > 0 && found.titles.every(t => sameTitle({ title: t }, { title: found.titles[0] })) && !onlyTells(typed, found.titles)) {
        const isItsDay = (part: string) => daysSaid(part, env).some(d => found.rows.some(b => d.dates.includes(b.date)) && !isDestinationAt(part, d.index));
        deed = refusesItsDay(message, isItsDay) ? 'away' : 'move';
        // Then "tonight" is no place either
        if (deed === 'away') open = withoutItsDay(message, isItsDay);
    }
    if (!deed || findDates(message, env.today).some(d => !d.date)) return null;
    if (alone && (deed === 'remove' || deed === 'done' || (/\b(?:earlier|sooner|later)\b/i.test(message) && !isPutOff(message)) || findTimes(message).length > 0 || statedLength(message)
        || unknownWords(splitClauses(message.replace(/\b(?:cuz|coz|bc)\b/gi, 'because')).filter(c => !c.reason || namedIn(c.text, found.titles.map(title => ({ title }))).length > 0).map(c => c.text).join(' '),
            [...blocks, ...found.titles.map(title => ({ title }))]).length > 0)) return null;

    let where = message;
    if (found.titles.length === 0) {
        // "Move it": what they were talking about
        if (topic?.blocks.length && blocks.some(b => topic.blocks.includes(b.id))) return { deed, absent: false, outcome: () => onTopic(env, topic, deed, message) };
        const goals = topic?.title ? (ctx.goals || []).filter((g: any) => sameTitle(g, { title: topic.title })) : [];
        found = goals.length > 0 ? { rows: [], titles: goals.map((g: any) => g.title), goals } : about(inFull(before), blocks, ctx);
        // The last two messages name exactly one
        if (found.titles.length === 0 || !found.titles.every(t => sameTitle({ title: t }, { title: found.titles[0] }))) return null;
        where = before;
    } else if (/\b(?:lunch|dinner|breakfast|sleep)\b/i.test(message) && found.rows.length === 0 && found.goals.length === 0) return null;

    const requests: CoachRequest[] = [], notes: string[] = [];
    let absent = false;
    for (const title of found.titles) {
        const one = { title }, goal = found.goals.find((g: any) => sameTitle(g, one)) ?? (found.titles.length === 1 ? found.goals[0] : undefined);
        // The name of a goal and the block of that goal are one thing
        if (!found.rows.some(b => sameTitle(b, one)) && found.titles.length > 1 && goal && found.rows.some(b => b.goal_id === goal.id)) continue;
        const rows = found.rows.filter(b => sameTitle(b, one) || (goal && b.goal_id === goal.id && !found.rows.some(o => sameTitle(o, one))));
        const verdict = forOne(env, { deed, message, open, where, title, goal, todo: found.todo, rows, blocks, topic });
        if ('note' in verdict) notes.push(verdict.note);
        else requests.push(verdict.request);
        absent ||= verdict.absent;
    }
    if (requests.length === 0 && notes.length === 0) return null;
    return {
        absent, deed, asked, only: requests.length === 1 && notes.length === 0 ? requests[0].block_id : undefined,
        outcome: async () => {
            if (requests.length === 0) return say(notes.join(' '));
            const outcome = await carryOut(env, requests, []);
            return notes.length > 0 ? { ...outcome, content: `${outcome.content} ${notes.join(' ')}` } : outcome;
        },
    };
}

type Verdict = { absent: boolean } & ({ request: CoachRequest } | { note: string });
function forOne(env: CoachEnv, { deed, message, open, where, title, goal, todo, rows, blocks, topic }: {
    deed: Deed; message: string; /** The part of it that can say where it goes */ open: string; where: string; title: string; goal?: any; todo?: any; rows: any[]; blocks: any[]; topic: Topic | null;
}): Verdict {
    const to = placeIn(open, env), refused = notThen(message).join(', ');
    // "Missing X today", "missed X yesterday", "cancel X tomorrow": that day says which one. "Fit X in tomorrow" says where it goes
    const isDay = (dates: string[]) => rows.some(b => dates.includes(b.date));
    const theirs = (d: { index: number; word: string }) => OWNED.test(where.slice(d.index + d.word.length));
    const goesThere = (d: { index: number; word: string }) => isDestinationAt(where, d.index) || /^\s*(?:instead|works)\b/i.test(where.slice(d.index + d.word.length));
    const saidDays = daysSaid(where, env), inRefused = saidDays.filter(d => new RegExp(`\\b${d.word}\\b`, 'i').test(refused));
    const whichOne = (deed === 'away' || deed === 'missing') && (inRefused.length > 0 || isPutOff(message)) ? inRefused
        : saidDays.filter(d => (deed !== 'move' ? !goesThere(d) || saidDays.length === 1
            : inRefused.includes(d) || (isDay(d.dates) && (theirs(d) || (/\b(?:move|shift|push|postpone|delay|re-?schedule)\b(?! kar)/i.test(message) && !goesThere(d))))));
    const text = whichOne.map(d => d.word).join(' ');
    const goes = deed === 'move' && to.day && !whichOne.some(d => d.dates.includes(to.day!)) ? { date: to.day } : {};
    const look: Look = { blocks: rows, clock: env, kind: deed === 'remove' ? 'cancel' : deed === 'done' ? 'done' : 'move', topic: topic?.blocks };
    const parts = deed === 'move' ? partsSaid(refused) : partsSaid(where);
    const said = `${deed === 'missed' ? 'missed ' : ''}${nameOf(rows[0]) || title} ${text} ${parts.join(' ')}`;
    const { fits, elsewhere } = rows.length > 0 ? pointsAt(said, goes, { ...look, blocks: rows.map(b => ({ ...b, title: nameOf(rows[0]) || title })) }) : { fits: [], elsewhere: false };
    const real = fits.map(f => rows.find(b => b.id === f.id)).filter(b => b && b.status !== 'done');

    const day = whichOne.flatMap(d => d.dates).find(d => d >= env.today);
    const onDay = !day ? '' : ` ${/^[A-Z]/.test(dayName(day, env.today)) ? 'on ' : ''}${dayName(day, env.today)}`;
    if (!elsewhere && real.length === 0 && fits.length > 0) return { absent: false, note: `${nameIs(title)} done already.` };
    if (!elsewhere && real.length > 0) {
        const kind = deed === 'remove' ? 'cancel' as const : deed === 'done' ? 'done' as const : 'move' as const;
        const { destination, minutes } = kind === 'move' && open ? held(to, real[0], open, env) : { destination: null, minutes: undefined };
        // "I can't do gym and reading tomorrow": the day is for both
        const off = (deed === 'away' || deed === 'missing') && whichOne.length > 0 && (partsSaid(message).length === 0 || /\btonight\b/i.test(message))
            ? whichOne.flatMap(d => d.dates).map(date => ({ date, start: 0, end: 1440 })) : [];
        return { absent: false, request: { kind, text: message, destination, minutes, may_mean_new: false, ...(off.length > 0 ? { not: off } : {}), ...(real.length === 1 ? { block_id: real[0].id } : { candidates: real.slice(0, 5).map(b => b.id) }) } };
    }

    // It is not there on that day
    const [next] = rows.filter(b => !hasEnded(b, env) && (b.status || 'planned') === 'planned').sort((a, b) => `${a.date} ${a.start_time}`.localeCompare(`${b.date} ${b.start_time}`));
    const isThere = next ? `${nameIs(nameOf(next))} at ${timeAndDay(next.date, next.start_time, env.today)}` : '';
    if (deed === 'remove' || deed === 'done') return { absent: false, note: next ? `${isThere}, and there's none${onDay || ' before that'}.` : `${title} isn't on your calendar${onDay}, so there's nothing to take off.` };
    // "Can't do gym today", and it is on Friday: that is already so. "Missing gym today" says that it should be there
    if (next && (deed !== 'missing' && deed !== 'move' || (!goal && !todo))) return { absent: true, note: `${isThere}, and there's none${onDay || ' before that'}.` };
    if (!goal && !todo) return { absent: true, note: `${title} isn't on your calendar${onDay} any more.` };
    const notOn = deed === 'away' ? whichOne.flatMap(d => d.dates) : [];
    const { destination, minutes } = held(to, null, withoutNotThen(message), env);
    const place = deed === 'missing' && destination ? { ...destination, date: destination.date === day ? undefined : destination.date } : destination;
    return {
        absent: true,
        request: {
            kind: 'add', text: message, title, destination: place && Object.values(place).some(v => v !== undefined) ? place : null, leftToDonna: true, absent: `your calendar${next ? onDay : ''}`,
            minutes: minutes ?? (Number(goal?.minutes_per_day) || undefined), not: notOn.map(date => ({ date, start: 0, end: 1440 })),
            ...(goal ? { details: { block_type: 'goal', goal_id: goal.id, pillar: goal.category || goal.pillar } } : {}),
        },
    };
}

async function onTopic(env: CoachEnv, topic: Topic, deed: Deed, message: string): Promise<Outcome | null> {
    if (deed === 'remove' || deed === 'done') {
        return carryOut(env, topic.blocks.map(block_id => ({ kind: deed === 'remove' ? 'cancel' : 'done', text: message, block_id })), []);
    }
    const read = parseDestination(withoutNotThen(message), env, true), [part] = partsSaid(withoutNotThen(message));
    const day = daysSaid(withoutNotThen(message), env).flatMap(d => d.dates.find(x => x >= env.today) ?? [])[0];
    const to = read || part || day ? { ...(part && !read?.times ? { part } : {}), ...(day ? { date: day === env.today ? env.calendarDate : day } : {}), ...read } : null;
    return moveTopic(env, message, to, undefined);
}

/** The meal or the commitment they want gone: she can only say that it stays. */
export async function staysAsItIs(env: CoachEnv, message: string): Promise<Outcome | null> {
    const text = inFull(message), blocks = blocksIn(await env.context());
    const fixed = fixedOne(text, {}, { blocks, clock: env, kind: 'move' });
    const deed = fixed && readDeed(message, [nameOf(fixed)]);
    return deed && deed !== 'done' && deed !== 'missed' ? say(describeImmutableBlock(fixed, undefined, deed === 'remove' ? 'cancel' : 'move')) : null;
}

/**
 * Nothing was asked, or she cannot tell what: it stays, and one tap moves it. Null when no block of
 * theirs is named, or when it could be several things.
 */
export async function leaveIt(env: CoachEnv, message: string, content?: string): Promise<Outcome | null> {
    const ctx = await env.context(), text = inFull(message);
    const { rows, titles } = about(text, blocksIn(ctx), ctx);
    if (rows.length === 0 || titles.length === 0 || !rows.every(b => sameTitle(b, rows[0]))) return null;
    const said = daysSaid(text, env).flatMap(d => d.dates), open = rows.filter(b => (b.status || 'planned') === 'planned' && !hasEnded(b, env));
    const [block] = [...(open.some(b => said.includes(b.date)) ? open.filter(b => said.includes(b.date)) : open)].sort((a, b) => `${a.date} ${a.start_time}`.localeCompare(`${b.date} ${b.start_time}`));
    if (!block) return null;
    return { ...say(content ?? `I've left ${nameOf(block)} where it is.`), options: [moveIt(block, refusesItsDay(text, part => daysSaid(part, env).some(d => d.dates.includes(block.date))))] };
}
