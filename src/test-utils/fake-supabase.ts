/**
 * In-memory stand-in for the Supabase query builder, for route tests.
 *
 * It applies filters for real, so a missing `.gte('date', …)` shows up as
 * deleted rows. Pass `columns` for a table and selecting or writing anything else
 * fails the whole query with `data: null`, which is how PostgREST behaves.
 */
type Row = Record<string, any>;

/** Plain columns, and `json_column->>key`. */
const read = (row: Row, column: string) => {
    const [name, key] = column.split('->>');
    return key ? row[name]?.[key] : row[name];
};

const COACH_MODES = ['execute', 'propose', 'ask', 'refuse', 'choice', 'refusal', 'executed', 'acknowledge', 'clarify'];

/** The coach_messages constraints that rejected rows in production without anyone noticing. */
function violation(table: string, row: Row, tables: Record<string, Row[]>): string | null {
    if (table !== 'coach_messages') return null;
    if (row.mode != null && !COACH_MODES.includes(row.mode)) return 'violates check constraint "coach_messages_mode_check"';
    if (row.patch_version_id && !tables.schedule_versions?.some(v => v.id === row.patch_version_id)) {
        return 'violates foreign key constraint "coach_messages_patch_version_id_fkey"';
    }
    return null;
}

/** Everything Donna answered in this test; never-asks-when.ts looks at it after each one. */
export const said: string[] = [];

export function fakeSupabase(tables: Record<string, Row[]>, columns: Record<string, string[]> = {}) {
    let nextId = 1;

    function from(table: string) {
        const rows = (tables[table] ||= []);
        const filters: Array<(r: Row) => boolean> = [];
        const orders: Array<{ column: string; ascending: boolean }> = [];
        let action: 'select' | 'insert' | 'update' | 'delete' = 'select';
        let payload: any;
        let error: { message: string } | null = null;
        let limit = Infinity;
        let offset = 0;
        let single = false;
        let upsertKeys: string[] | null = null;

        const run = () => {
            if (error) return { data: null, error, count: null };
            const matches = (r: Row) => filters.every(f => f(r));
            let result: Row[];
            const written = action === 'insert' ? [payload].flat() : action === 'update' ? [payload] : [];
            const known = columns[table];
            const extra = known && written.flatMap(r => Object.keys(r)).find(k => !known.includes(k));
            if (extra) return { data: null, error: { message: `Could not find the '${extra}' column of '${table}'` }, count: null };
            const broken = written.map(r => violation(table, r, tables)).find(Boolean);
            if (broken) return { data: null, error: { message: broken }, count: null };
            if (action === 'insert' && !upsertKeys && [payload].flat().some((r: Row) => r.id && rows.some(row => row.id === r.id))) {
                return { data: null, error: { message: `duplicate key value violates unique constraint "${table}_pkey"` }, count: null };
            }
            if (action === 'insert') {
                result = [payload].flat().map((r: Row) => {
                    const existing = upsertKeys && rows.find(row => upsertKeys!.every(k => row[k] === r[k]));
                    if (existing) return Object.assign(existing, r);
                    const row = { id: `new-${nextId++}`, ...r };
                    rows.push(row);
                    if (table === 'coach_messages' && r.role === 'assistant' && typeof r.content === 'string') said.push(r.content);
                    return row;
                });
            } else if (action === 'delete') {
                result = rows.filter(matches);
                tables[table] = rows.filter(r => !result.includes(r));
            } else {
                result = rows.filter(matches);
                if (action === 'update') result.forEach(r => Object.assign(r, payload));
            }
            result = [...result].sort((a, b) => {
                for (const { column, ascending } of orders) {
                    if (a[column] === b[column]) continue;
                    return (a[column] < b[column] ? -1 : 1) * (ascending ? 1 : -1);
                }
                return 0;
            }).slice(offset, offset + limit);
            // Copies, like a real response: callers may change what they get back
            const data = structuredClone(result);
            return { data: single ? data[0] ?? null : data, error: null, count: data.length };
        };

        const filter = (test: (value: any, arg: any) => boolean) => (column: string, arg: any) => {
            filters.push(r => test(read(r, column), arg));
            return query;
        };
        const query: any = {
            select(list = '*') {
                const known = columns[table];
                if (known && list !== '*' && !list.includes('(')) {
                    const unknown = list.split(',').map((c: string) => c.trim().split(':').pop()!).find((c: string) => !known.includes(c));
                    if (unknown) error = { message: `column ${table}.${unknown} does not exist` };
                }
                return query;
            },
            insert(value: any) { action = 'insert'; payload = value; return query; },
            update(value: any) { action = 'update'; payload = value; return query; },
            upsert(value: Row | Row[], { onConflict }: { onConflict?: string } = {}) {
                if (Array.isArray(value)) {
                    action = 'insert';
                    payload = value;
                    upsertKeys = (onConflict || 'id').split(',').map(k => k.trim());
                    return query;
                }
                onConflict ??= 'user_id' in value ? 'user_id' : 'id';
                const keys = onConflict.split(',').map(k => k.trim());
                const existing = rows.find(r => keys.every(k => r[k] === value[k]));
                payload = value;
                action = existing ? 'update' : 'insert';
                if (existing) filters.push(r => r === existing);
                return query;
            },
            delete() { action = 'delete'; return query; },
            eq: filter((v, a) => v === a),
            // SQL semantics: NULL matches neither side of <>
            neq: filter((v, a) => v != null && v !== a),
            gt: filter((v, a) => v > a),
            gte: filter((v, a) => v >= a),
            lt: filter((v, a) => v < a),
            lte: filter((v, a) => v <= a),
            in: filter((v, a) => a.includes(v)),
            is: filter((v, a) => (v ?? null) === a),
            not(column: string, operator: string, arg: any) {
                if (operator !== 'is') throw new Error(`fakeSupabase: .not(…, '${operator}') is not supported`);
                filters.push(r => (read(r, column) ?? null) !== arg);
                return query;
            },
            /** Only `column.is.null` and `column.eq.true|false`. */
            or(list: string) {
                const parts = list.split(',').map(part => {
                    const [column, operator, value] = part.split('.');
                    const arg = ({ null: null, true: true, false: false } as Record<string, boolean | null>)[value];
                    if (!['is', 'eq'].includes(operator) || arg === undefined) throw new Error(`fakeSupabase: .or('${list}') is not supported`);
                    return (r: Row) => (read(r, column) ?? null) === arg;
                });
                filters.push(r => parts.some(p => p(r)));
                return query;
            },
            order(column: string, opts?: { ascending?: boolean }) {
                orders.push({ column, ascending: opts?.ascending !== false });
                return query;
            },
            limit(n: number) { limit = n; return query; },
            range(from: number, to: number) { offset = from; limit = to - from + 1; return query; },
            single() { single = true; return query; },
            maybeSingle() { single = true; return query; },
            then: (resolve: any, reject: any) => Promise.resolve().then(run).then(resolve, reject),
        };
        return query;
    }

    return { from, tables } as any;
}
