/**
 * How teenagers text (Prompt 107). Each message is said in a chat that is already going on: she has just
 * offered something, asked which day, moved something. What counts is what is on the calendar after it.
 * The messages are never shown to the AI as examples, and no rule is written from them.
 */
import { withOfferState } from '@/lib/coach/offers';
import { applyCoachPatch } from '@/lib/coach/apply-patch';
import { topicAfter, undone } from '@/lib/coach/topic';
import { id, newWeek, TODAY } from './week';
import list from './casual-exam.json';

export interface Casual { id: string; state: string; said: string; means: string }
export const CASUAL: Casual[] = (list as Array<Omit<Casual, 'id'>>).map((e, i) => ({ ...e, id: `casual-${i + 1}` }));

const [WED, THU, FRI, SAT, SUN] = ['2026-12-23', TODAY, '2026-12-25', '2026-12-26', '2026-12-27'];
const DATES: Record<string, string> = { today: THU, tomorrow: FRI, friday: FRI, saturday: SAT, sunday: SUN, monday: '2026-12-28' };
const [MISSED, NEXT, GYM, READING, MATHS, HOMEWORK, NOW] = [201, 202, 203, 204, 205, 206, 207].map(id);

const block = (blockId: string, title: string, date: string, at: string, extra: any = {}) => ({
    id: blockId, user_id: 'u1', title, context: title, date, start_time: `${at.slice(0, 5)}:00`, end_time: `${at.slice(6)}:00`, block_type: 'goal', status: 'planned', goal_id: null, checklist: null, is_locked: false, ...extra,
});
const move = (block_id: string, title: string, date: string, start: string, end: string) => ({ type: 'move_block', block_id, title, new_date: date, new_start: start, new_end: end });

/** The chat as it is before the message, and the block it is about. */
export async function chatBefore({ state }: Casual) {
    const db: any = newWeek();
    const gymAt = '18:00-19:00';
    db.tables.schedule_blocks = [
        ...[WED, THU, FRI, SAT, SUN].flatMap((d, i) => [block(id(300 + i), 'Dinner', d, '19:30-20:00', { block_type: 'meal' }), block(id(310 + i), 'Wind down', d, '22:15-23:00', { block_type: 'wind_down' })]),
        block(NEXT, 'Studying', FRI, '14:00-15:00'), ...(['moved', 'question', 'nothing'].includes(state) ? [block(GYM, 'Gym', THU, gymAt)] : []), block(id(208), 'Gym', SAT, '11:00-12:00'),
        ...(state === 'nothing' ? [block(NOW, 'Studying', THU, '11:30-12:30')] : [block(MISSED, 'Studying', WED, '16:15-17:15', { status: 'missed', goal_id: id(3) })]),
        ...(state === 'asked yes or no' ? [block(READING, 'Reading', THU, '17:00-18:00', { goal_id: id(2) })] : []),
        ...(state === 'asked which one' ? [block(MATHS, 'Maths', FRI, '10:00-11:00'), block(HOMEWORK, 'Maths homework', FRI, '17:00-18:00')] : []),
    ];
    db.tables.todos = [];
    // Reading is worth less than Studying, so it may give way
    db.tables.goals.forEach((g: any) => { g.importance = { [id(2)]: 'low', [id(3)]: 'high' }[g.id as string] ?? 'medium'; });
    if (state === 'nothing') return { db, about: null, from: null };

    const studying = { kind: 'move' as const, text: '', block_id: MISSED, may_mean_new: false };
    const saved: Record<string, any> = {
        offered: { content: 'I can move this: Studying: today at 16:15', options: [{ id: 'opt_1', title: 'Do it', impact: '', plan: true, ledger: { ops: [move(MISSED, 'Studying', THU, '16:15', '17:15')], asked: { blocks: [MISSED] } } }], pending: { request: studying, asked: ['open'] } },
        'asked which day': { content: 'Which day works best for Studying?', pending: { request: studying, asked: ['when'] } },
        moved: { content: 'Moved Gym to 17:00 today.', applied: { undo_token: 'was-18', changes: [{ kind: 'moved', block_id: GYM, title: 'Gym', from: { date: THU, start: '18:00', end: '19:00' }, to: { date: THU, start: '17:00', end: '18:00' } }] },
            options: [{ id: 'another', title: 'Another time', impact: '', ledger: { ops: [] }, another: { request: { kind: 'move', text: '', block_id: GYM, may_mean_new: false }, not: [{ date: THU, start: 1080, end: 1140 }, { date: THU, start: 1020, end: 1080 }], was: { date: THU, start_time: '18:00:00', end_time: '19:00:00', status: 'planned' }, spot: { date: THU, start: 1020 } } }] },
        'asked yes or no': { content: 'No free time left this week. Put Studying at 17:00 today instead of Reading? Reading is low and comes off.', pending: { request: studying, asked: ['confirm'] },
            options: [{ id: 'opt_1', title: 'Do it', impact: '', plan: true, ledger: { ops: [{ type: 'delete_block', block_id: READING, title: 'Reading' }, move(MISSED, 'Studying', THU, '17:00', '18:00')], asked: { blocks: [MISSED], instead: READING, dates: [THU] } } }] },
        'asked which one': { content: 'Which one, Maths at 10:00 or Maths homework at 17:00?', pending: { request: { kind: 'move', text: 'move maths', candidates: [MATHS, HOMEWORK], destination: { date: SAT }, may_mean_new: false }, asked: ['which'] } },
        question: { content: 'Gym is from 18:00 to 19:00 today.' },
    };
    const { content, options = null, applied = null, pending = null } = saved[state];
    const at = new Date(Date.now() - 60_000).toISOString(), before = new Date(Date.now() - 70_000).toISOString();
    const offered = options && await withOfferState(db, 'u1', options);
    const row = { id: id(900), conversation_id: id(800), user_id: 'u1', role: 'assistant', content, mode: applied ? 'executed' : offered ? 'propose' : 'ask', options: offered, patch_applied: applied, selected_option_id: null, created_at: at };
    db.tables.coach_messages = [{ id: id(899), conversation_id: id(800), user_id: 'u1', role: 'user', content: { moved: 'can you put gym at 5', question: 'when is gym', 'asked which one': 'move maths to saturday' }[state] ?? 'Reschedule what I missed yesterday: Studying', created_at: before }, row];
    // Really done, so that it can be undone
    if (applied) {
        const done = await applyCoachPatch('u1', { operations: [move(GYM, 'Gym', THU, '17:00', '18:00')], asked: { blocks: [GYM], time: true, dates: [THU] } }, db, { date: THU, time: '12:00' });
        if (!done.ok) throw new Error('The made-up move did not work');
        applied.undo_token = done.undoToken;
        applied.changes = done.changes;
    }
    const about = state === 'moved' || state === 'question' ? GYM : state === 'asked which one' ? null : MISSED;
    const topic = state === 'question' ? undone([GYM]) : topicAfter(null, { content, options: offered, applied, pending, mode: row.mode as any }, row.id);
    db.tables.coach_conversations = [{ id: id(800), user_id: 'u1', status: 'active', created_at: before, updated_at: at, metadata: { day: THU, topic, pending: pending && { ...pending, message_id: offered ? row.id : null } } }];
    return { db, about, from: state === 'moved' ? `${THU} 17:00` : state === 'question' ? `${THU} 18:00` : state === 'asked which day' ? null : state === 'offered' ? `${THU} 16:15` : `${THU} 17:00` };
}

export interface CasualResult { right: boolean; /** Another block than the one it is about was changed */ wrongBlock: boolean; why: string }
/** Is that what the message means? */
export function gradeCasual({ means, state }: Casual, { about, from }: { about: string | null; from: string | null }, before: any[], after: any[], answer: string): CasualResult {
    const at = (b: any) => `${b.date} ${b.start_time.slice(0, 5)}`;
    const changed = [...before.filter(b => { const now = after.find(a => a.id === b.id); return !now || at(now) !== at(b) || now.end_time !== b.end_time || now.status !== b.status; }).map(b => b.id), ...after.filter(a => !before.some(b => b.id === a.id)).map(a => a.id)];
    const verdict = (right: boolean, may: string[] = about ? [about] : []): CasualResult => {
        const others = changed.filter(c => !may.includes(c));
        return { right: right && others.length === 0, wrongBlock: others.some(c => before.some(b => b.id === c)), why: `${changed.length} changed` };
    };
    const now = (blockId: string | null) => after.find(b => b.id === blockId), was = (blockId: string | null) => before.find(b => b.id === blockId);
    const here = now(about), place = here && at(here), moved = !!here && place !== at(was(about));
    const goes = (words: string) => {
        if (!here) return false;
        return words.split(' ').every(w => (/^\d\d:\d\d$/.test(w) ? place!.endsWith(w) : DATES[w] ? here.date === DATES[w]
            : w === 'morning' ? here.start_time < '12:00' : w === 'afternoon' ? here.start_time >= '12:00' && here.start_time < '17:00' : w === 'evening' ? here.start_time >= '17:00' : true));
    };
    if (['chat', 'thanks', 'question', 'no, leave it', 'ask, change nothing'].includes(means)) return verdict(changed.length === 0 && (means !== 'ask, change nothing' || answer.length > 0));
    if (means === 'yes') return state === 'asked yes or no' ? verdict(place === from && !now(READING), [MISSED, READING]) : verdict(place === from && moved);
    if (means === 'another day') return verdict(moved && !place!.startsWith(from?.slice(0, 10) ?? '-'));
    if (means === 'another time') return state === 'asked yes or no' ? verdict((moved && place !== from) || (changed.length === 0 && /\?/.test(answer) && !answer.includes('at 17:00 today'))) : verdict(moved && place !== from);
    if (means === 'you pick') return verdict(moved);
    if (means === 'later') return verdict(moved && place! > from!);
    if (means === 'earlier') return verdict(moved && place! < from!);
    if (/^not \w+$/.test(means)) return verdict(moved && here.date !== DATES[means.slice(4)]);
    if (means === 'after dinner') return verdict(moved && here.start_time >= '20:00');
    if (means === 'undo' || (means === 'cancel that' && state === 'moved')) return verdict(place === `${THU} 18:00`);
    if (means === 'cancel that') return verdict(!here);
    if (means === 'make that shorter') return verdict(!!here && place === at(was(about)) && here.end_time < was(about).end_time);
    const that = means.match(/^move that to (.+)$/);
    if (that) return verdict(goes(that[1]));
    if (means.startsWith('the ') || means === 'both') {
        const ids = means === 'both' ? [MATHS, HOMEWORK] : [means === 'the first' ? MATHS : HOMEWORK];
        return verdict(ids.every(i => now(i)?.date === SAT), ids);
    }
    if (means.startsWith('move Studying')) return verdict(at(now(NOW)) !== at(was(NOW)), [NOW]);
    if (means.startsWith('cancel Gym')) return verdict(!now(GYM), [GYM]);
    if (means === 'done Studying') return verdict(now(NOW)?.status === 'done', [NOW]);
    const add = means.match(/^add (\w+) (\w+) (\d\d:\d\d)$/);
    if (add) {
        const fresh = after.filter(a => !before.some(b => b.id === a.id));
        return verdict(fresh.length === 1 && new RegExp(add[1], 'i').test(fresh[0].title) && at(fresh[0]) === `${DATES[add[2]]} ${add[3]}`, fresh.map(f => f.id));
    }
    return verdict(moved && goes(means));
}
