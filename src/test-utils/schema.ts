/**
 * The database's tables and columns, read from the migrations.
 * `src/types/database.ts` is out of date, so it is not the source.
 */
import fs from 'fs';
import path from 'path';

const MIGRATIONS = path.resolve(__dirname, '../../supabase/migrations');

export type Schema = Map<string, Set<string>>;

/** Splits on commas that are not inside brackets or quotes. */
export function splitTop(text: string): string[] {
    const parts: string[] = [];
    let depth = 0, quoted = '', part = '';
    for (const c of text) {
        if (quoted) { if (c === quoted) quoted = ''; }
        else if (c === "'" || c === '"') quoted = c;
        else if (c === '(') depth++;
        else if (c === ')') depth--;
        if (c === ',' && depth === 0 && !quoted) { parts.push(part); part = ''; }
        else part += c;
    }
    return [...parts, part].map(p => p.trim()).filter(Boolean);
}

const NAME = `(?:"?public"?\\.)?"?(\\w+)"?`;

export function readSchema(): Schema {
    const schema: Schema = new Map();
    for (const file of fs.readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')).sort()) {
        const sql = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
        const statement = new RegExp(
            `create\\s+table\\s+(if\\s+not\\s+exists\\s+)?${NAME}\\s*\\(|alter\\s+table\\s+(?:only\\s+|if\\s+exists\\s+)*${NAME}([^;]*);|drop\\s+table\\s+(?:if\\s+exists\\s+)?${NAME}`
            // a helper in goals_update.sql: add_column_if_not_exists('goals', 'x', 'text')
            + `|\\bperform\\s+\\w+\\(\\s*'(\\w+)'\\s*,\\s*'(\\w+)'|\\bselect\\s+\\w*add_col\\w*\\(\\s*'(\\w+)'\\s*,\\s*'(\\w+)'`, 'gi');
        for (const m of sql.matchAll(statement)) {
            if (m[2]) {
                if (m[1] && schema.has(m[2])) continue;
                let depth = 1, i = m.index! + m[0].length;
                const from = i;
                for (; depth > 0 && i < sql.length; i++) depth += sql[i] === '(' ? 1 : sql[i] === ')' ? -1 : 0;
                schema.set(m[2], new Set(splitTop(sql.slice(from, i - 1))
                    .filter(c => !/^(?:constraint|primary\s+key|foreign\s+key|unique|check|exclude)\b/i.test(c))
                    .map(c => c.match(/^"?(\w+)"?/)![1])));
            } else if (m[3]) {
                const columns = schema.get(m[3]);
                if (!columns) continue;
                for (const action of splitTop(m[4])) {
                    const added = action.match(/^add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?"?(\w+)"?/i);
                    if (added && !/^(?:constraint|primary|foreign|unique|check)$/i.test(added[1])) columns.add(added[1]);
                    const dropped = action.match(/^drop\s+column\s+(?:if\s+exists\s+)?"?(\w+)"?/i);
                    if (dropped) columns.delete(dropped[1]);
                    const renamed = action.match(/^rename\s+column\s+"?(\w+)"?\s+to\s+"?(\w+)"?/i);
                    if (renamed && columns.delete(renamed[1])) columns.add(renamed[2]);
                }
            } else if (m[5]) schema.delete(m[5]);
            else if (m[6] || m[8]) schema.get(m[6] || m[8])?.add(m[7] || m[9]);
        }
    }
    return schema;
}

/** The same, in the form `fakeSupabase` takes. */
export const columnsByTable = () =>
    Object.fromEntries([...readSchema()].map(([table, columns]) => [table, [...columns]]));
