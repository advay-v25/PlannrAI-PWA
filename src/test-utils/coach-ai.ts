/**
 * What the coach's model answers, for route tests: tests name blocks by their id, and this turns
 * that into the short names (b1, t2) that the facts in the request gave them.
 */
type Request = { systemPrompt: string; messages?: Array<{ role: string; content: string }> };

/** Each short name in the facts, with the day it stands under. */
function named(systemPrompt: string) {
    let date = '';
    return systemPrompt.slice(systemPrompt.indexOf('Facts from the app')).split('\n').flatMap((line): Array<{ short: string; date: string; start?: string; rest: string }> => {
        // "Goals: g1 Reading, g2 Gym"
        if (line.startsWith('Goals: ')) return [...line.matchAll(/(g\d+) (.+?)(?=, g\d+ |$)/g)].map(m => ({ short: m[1], date, start: undefined, rest: m[2] }));
        date = line.match(/^(?:Today, |Tomorrow, )?[A-Z][a-z]+day (\d{4}-\d\d-\d\d)$/)?.[1] ?? date;
        const m = line.match(/^(?:[A-Z][a-z]+day (\d{4}-\d\d-\d\d) )?([bgtc]\d+) (?:(\d\d:\d\d)-\d\d:\d\d )?(.+)$/);
        return m ? [{ short: m[2], date: m[1] ?? date, start: m[3], rest: m[4] }] : [];
    });
}

function shortFor(request: Request, db: any, id: string, table: string): string {
    const row = db?.tables[table]?.find((r: any) => r.id === id);
    const title = row?.title ?? id;
    const hit = named(request.systemPrompt).find(n => n.short[0] === { schedule_blocks: 'b', goals: 'g', todos: 't', commitments: 'c' }[table]
        && (n.rest === title || n.rest.startsWith(`${title} (`) || n.rest.startsWith(`${title},`) || n.rest.startsWith(`${title}.`) || n.rest.startsWith(`${title} `))
        && (table !== 'schedule_blocks' || !row || (n.date === row.date && n.start === row.start_time.slice(0, 5))));
    return hit?.short ?? 'b999';
}

const long = (start?: string, end?: string) => (start && end ? Number(end.slice(0, 2)) * 60 + Number(end.slice(3, 5)) - Number(start.slice(0, 2)) * 60 - Number(start.slice(3, 5)) : 0);

function op(request: Request, db: any, raw: any): any {
    const type = String(raw.type || raw.op).replace(/_event$/, '_block');
    const data = raw.data || raw.payload || {};
    const changes = raw.changes || raw.fields || {};
    const block = raw.block_id || raw.event_id;
    const id = (table: string, of: string) => shortFor(request, db, of, table);
    const row = db?.tables.schedule_blocks?.find((b: any) => b.id === block);
    switch (type) {
        // The tests say where it ends up. The AI only says what it read, and the code holds that to the message
        case 'create_block': return { do: 'add', title: data.title, to: data.date || data.start_time ? { day: data.date, time: data.start_time, ...(long(data.start_time, data.end_time) ? { length: long(data.start_time, data.end_time) } : {}) } : null, goal: data.goal_id && id('goals', data.goal_id) };
        case 'move_block': {
            const minutes = long(raw.new_start, raw.new_end);
            const to = {
                ...(raw.new_date && raw.new_date !== row?.date ? { day: raw.new_date } : {}),
                ...(raw.new_start && raw.new_start.slice(0, 5) !== row?.start_time.slice(0, 5) ? { time: raw.new_start } : {}),
                ...(minutes && row && minutes !== long(row.start_time, row.end_time) ? { length: minutes } : {}), ...raw.to,
            };
            return { do: 'move', id: id('schedule_blocks', block), to: Object.keys(to).length ? to : null };
        }
        case 'swap': return { do: 'swap', id: id('schedule_blocks', block), with: id('schedule_blocks', raw.with) };
        case 'replace': return { do: 'replace', id: id('schedule_blocks', block), ...(raw.with ? { with: id('schedule_blocks', raw.with) } : { title: raw.title }) };
        case 'update_block':
            if (changes.status === 'done') return { do: 'done', id: id('schedule_blocks', block) };
            if (changes.start_time || changes.end_time) return op(request, db, { type: 'move_block', block_id: block, new_date: changes.date, new_start: changes.start_time ?? row?.start_time, new_end: changes.end_time ?? row?.end_time });
            return { do: 'change', id: id('schedule_blocks', block), title: changes.title };
        case 'delete_block': return { do: 'remove', id: id('schedule_blocks', block) };
        case 'create_todo': return { do: 'add_task', title: data.title, due: data.due_date };
        case 'update_todo': return changes.is_completed ? { do: 'done', id: id('todos', raw.todo_id) } : { do: 'change', id: id('todos', raw.todo_id), ...changes };
        case 'delete_todo': return { do: 'remove', id: id('todos', raw.todo_id) };
        case 'create_goal': return { do: 'add_goal', ...data };
        case 'update_goal': return { do: 'change', id: id('goals', raw.goal_id), ...changes };
        case 'delete_goal': return { do: 'remove', id: id('goals', raw.goal_id) };
        case 'replan_day': case 'replan_week': return { do: 'replan', scope: type.slice(7) };
        case 'update_settings': return { do: 'settings', ...data };
        case 'update_memory': return { do: 'remember', key: raw.key, value: raw.value };
        case 'create_anchor': return { do: 'add_commitment', title: data.title, start: data.start_time, end: data.end_time, days: data.days_of_week };
        case 'delete_anchor': return { do: 'remove', id: id('commitments', raw.anchor_id) };
        default: throw new Error(`No such operation in the new answer: ${type}`);
    }
}

export interface Says {
    kind?: 'chat' | 'question' | 'change' | 'unclear';
    say?: string;
    ops?: any[];
    /** Left out: yes when Donna's last message was a question. */
    answers?: boolean;
}

/** A successful reply of callAI. */
export function coachAnswer(request: Request, { kind = 'change', say = 'Done.', ops = [], answers }: Says, db?: any) {
    const last = request.messages?.at(-1);
    return {
        success: true,
        data: {
            kind, say, answers: answers ?? (last?.role === 'assistant' && /\?(?: \(offered: .*\))?$/.test(last.content)),
            wants: ops.map(o => op(request, db, o)),
        },
    };
}
