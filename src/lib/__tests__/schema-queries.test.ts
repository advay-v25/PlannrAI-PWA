/**
 * Every column a query names has to exist. One wrong name makes the whole query
 * fail, and most callers never look at the error.
 *
 * The migrations are the source. `src/types/database.ts` is out of date.
 * Names built at runtime cannot be read here and are skipped.
 */
import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { readSchema, splitTop, type Schema } from '@/test-utils/schema';

const ROOT = path.resolve(__dirname, '../../..');
const SRC = path.join(ROOT, 'src');

const FILTERS = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'contains', 'containedBy', 'overlaps', 'not', 'order', 'filter', 'match', 'or', 'textSearch']);
const WRITES = new Set(['insert', 'update', 'upsert']);

function sourceFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === 'scripts' || entry.name === '__tests__' ? [] : sourceFiles(full);
        return /\.tsx?$/.test(entry.name) && !/\.(?:test|d)\.tsx?$/.test(entry.name) ? [full] : [];
    });
}

/** Problems in one select string, following embedded tables: "id, goals(title)" */
function checkSelect(schema: Schema, table: string, select: string): string[] {
    const columns = schema.get(table);
    return splitTop(select).flatMap(item => {
        const embedded = item.match(/^(?:[\w]+\s*:\s*)?(\w+)(?:!\w+)*\s*\(([\s\S]*)\)$/);
        if (embedded) {
            if (embedded[1] === 'count' || !embedded[2].trim()) return [];
            if (schema.has(embedded[1])) return checkSelect(schema, embedded[1], embedded[2]);
            return columns?.has(embedded[1]) ? [] : [`${table} -> ${embedded[1]} (no such table)`];
        }
        const name = item.replace(/^\w+\s*:(?!:)\s*/, '').split(/->|::|\./)[0].trim();
        return !name || name === '*' || name === 'count' || columns?.has(name) ? [] : [`${table}.${name}`];
    });
}

function findProblems(schema: Schema): { problems: string[]; checked: number } {
    const problems: string[] = [];
    let checked = 0;

    for (const file of sourceFiles(SRC)) {
        const code = fs.readFileSync(file, 'utf8');
        if (!code.includes('.from(')) continue;
        const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
        const where = () => path.relative(ROOT, file);

        /** The declaration a name refers to, looking outwards from where it is used. */
        const declared = (name: string, from: ts.Node): ts.VariableDeclaration | undefined => {
            for (let scope: ts.Node | undefined = from; scope; scope = scope.parent) {
                let found: ts.VariableDeclaration | undefined;
                if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
                scope.statements.forEach(s => {
                    if (ts.isVariableStatement(s)) s.declarationList.declarations.forEach(d => {
                        if (ts.isIdentifier(d.name) && d.name.text === name) found = d;
                    });
                });
                if (found) return found;
            }
        };
        const textOf = (node: ts.Node | undefined, seen = 0): string | null => {
            if (!node || seen > 5) return null;
            if (ts.isStringLiteralLike(node)) return node.text;
            if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) return textOf(node.expression, seen + 1);
            if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
                const [a, b] = [textOf(node.left, seen + 1), textOf(node.right, seen + 1)];
                return a === null || b === null ? null : a + b;
            }
            if (ts.isIdentifier(node)) return textOf(declared(node.text, node)?.initializer, seen + 1);
            return null;
        };
        /** The keys of what is written. Null for a part that cannot be followed. */
        const keysOf = (node: ts.Node | undefined, seen = 0): (string | null)[] => {
            if (!node || seen > 8) return [null];
            if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node)) return keysOf(node.expression, seen + 1);
            if (ts.isObjectLiteralExpression(node)) return node.properties.flatMap(p => {
                if (ts.isSpreadAssignment(p)) return keysOf(p.expression, seen + 1);
                if (ts.isPropertyAssignment(p) && p.initializer.getText() === 'undefined') return []; // not sent
                return p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? [p.name.text] : [null];
            });
            if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(e => keysOf(e, seen + 1));
            if (ts.isConditionalExpression(node)) return [...keysOf(node.whenTrue, seen + 1), ...keysOf(node.whenFalse, seen + 1)];
            if (ts.isBinaryExpression(node)) return keysOf(node.right, seen + 1);
            if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'map') {
                const fn = node.arguments[0];
                if (fn && ts.isArrowFunction(fn)) {
                    if (!ts.isBlock(fn.body)) return keysOf(fn.body, seen + 1);
                    return fn.body.statements.flatMap(s => ts.isReturnStatement(s) ? keysOf(s.expression, seen + 1) : []);
                }
            }
            if (ts.isIdentifier(node)) {
                if (node.text === 'undefined') return [];
                const name = node.text;
                const d = declared(name, node);
                if (!d) return [null];
                const keys = d.initializer ? keysOf(d.initializer, seen + 1) : [];
                // name.x = …, name['x'] = …, name.push({…})
                const visit = (n: ts.Node) => {
                    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
                        if (ts.isPropertyAccessExpression(n.left) && n.left.expression.getText() === name) keys.push(n.left.name.text);
                        if (ts.isElementAccessExpression(n.left) && n.left.expression.getText() === name) keys.push(textOf(n.left.argumentExpression));
                    }
                    if (ts.isCallExpression(n) && n.expression.getText() === `${name}.push`) n.arguments.forEach(a => keys.push(...keysOf(a, seen + 1)));
                    ts.forEachChild(n, visit);
                };
                visit(d.parent.parent.parent);
                return keys;
            }
            return [null];
        };

        const checkCall = (table: string, method: string, args: readonly ts.Expression[]) => {
            const columns = schema.get(table)!;
            const bad = (list: string[]) => list.forEach(p => problems.push(`${where()} ${method}: ${p}`));
            const column = (name: string) => {
                const first = name.split(/->|::/)[0].trim();
                if (first.includes('.')) { // a filter on an embedded table
                    const [other, own] = first.split('.');
                    return schema.get(other)?.has(own) === false ? [`${other}.${own}`] : [];
                }
                return columns.has(first) ? [] : [`${table}.${first}`];
            };
            if (method === 'select') {
                if (args.length === 0) return;
                const text = textOf(args[0]);
                if (text !== null) bad(checkSelect(schema, table, text));
            } else if (WRITES.has(method)) {
                const keys = keysOf(args[0]);
                bad([...new Set(keys)].flatMap(k => k === null || columns.has(k) ? [] : [`${table}.${k}`]));
                const conflict = args[1] && ts.isObjectLiteralExpression(args[1])
                    && args[1].properties.find(p => p.name?.getText() === 'onConflict');
                if (conflict && ts.isPropertyAssignment(conflict)) bad((textOf(conflict.initializer) || '').split(',').filter(Boolean).flatMap(column));
            } else if (method === 'match') {
                bad(keysOf(args[0]).flatMap(k => k === null ? [] : column(k)));
            } else if (method === 'or') {
                const text = ts.isTemplateExpression(args[0])
                    ? args[0].head.text + args[0].templateSpans.map(s => 'x' + s.literal.text).join('') : textOf(args[0]);
                if (text === null) return;
                bad(splitTop(text.replace(/\b(?:and|or)\(/g, '').replace(/\)+(?=,|$)/g, '')).flatMap(p =>
                    /^\w+(?:->>?\w+)*\.(?:not\.)?(?:eq|neq|gt|gte|lt|lte|is|in|like|ilike|cs|cd|ov)\b/.test(p) ? column(p.split('.')[0]) : []));
            } else if (FILTERS.has(method)) {
                const name = textOf(args[0]);
                if (name !== null) bad(column(name));
            }
        };

        const visit = (node: ts.Node) => {
            if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'from'
                && node.arguments.length === 1 && !/\b(?:Array|Buffer|storage)\b/.test(node.expression.expression.getText())) {
                const table = textOf(node.arguments[0]);
                if (table !== null && !schema.has(table)) problems.push(`${where()} from: no table ${table}`);
                else if (table !== null) {
                    checked++;
                    // .from('x').select(…).eq(…) …
                    let call: ts.Node = node;
                    while (ts.isPropertyAccessExpression(call.parent) && ts.isCallExpression(call.parent.parent)) {
                        const next = call.parent.parent;
                        checkCall(table, call.parent.name.text, next.arguments);
                        call = next;
                    }
                    // let query = supabase.from('x')…; query = query.eq(…)
                    const kept = call.parent;
                    if (ts.isVariableDeclaration(kept) && ts.isIdentifier(kept.name)) {
                        const name = kept.name.text;
                        const later = (n: ts.Node) => {
                            if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
                                let root: ts.Node = n.expression.expression;
                                while (ts.isCallExpression(root) && ts.isPropertyAccessExpression(root.expression)) root = root.expression.expression;
                                if (ts.isIdentifier(root) && root.text === name && declared(name, root) === kept) checkCall(table, n.expression.name.text, n.arguments);
                            }
                            ts.forEachChild(n, later);
                        };
                        later(kept.parent.parent.parent);
                    }
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
    }
    return { problems, checked };
}

/**
 * Known and left alone. "migration": needs a column or table that does not exist
 * yet. "unused": nothing in the app calls it. Take a line out when you fix it.
 */
const KNOWN: Record<string, string[]> = {
    migration: [
        'src/app/api/goals/generate-strategy/route.ts update: profiles.expert_strategy',
        'src/app/api/goals/generate-strategy/route.ts update: profiles.strategy_updated_at',
        'src/app/api/habit-stacks/save/route.ts insert: habit_stacks.name',
        'src/app/api/habit-stacks/save/route.ts insert: habit_stacks.steps',
        'src/app/api/habit-stacks/save/route.ts update: habit_stacks.name',
        'src/app/api/habit-stacks/save/route.ts update: habit_stacks.steps',
        'src/lib/ai/context-service.ts from: no table context_snapshots',
        'src/lib/services/patch-service.ts insert: habit_stacks.name',
        'src/lib/services/patch-service.ts insert: habit_stacks.steps',
    ],
    unused: [
        'src/app/api/ai/daily-insight/route.ts select: profiles.display_name',
        'src/app/api/ai/daily-insight/route.ts select: profiles.work_hours_end',
        'src/app/api/ai/daily-insight/route.ts select: profiles.work_hours_start',
        'src/app/api/ai/morning-briefing/route.ts select: daily_logs.notes',
        'src/app/api/ai/optimize-habits/route.ts from: no table energy_logs',
        'src/app/api/ai/optimize-habits/route.ts from: no table habit_logs',
        'src/app/api/ai/optimize-habits/route.ts select: habit_stacks.habits',
        'src/app/api/ai/optimize-habits/route.ts select: habit_stacks.name',
        'src/app/api/ai/optimize-habits/route.ts select: habit_stacks.time_of_day',
        'src/app/api/ai/suggest-goals/route.ts select: habit_stacks.habits',
        'src/app/api/ai/suggest-goals/route.ts select: habit_stacks.name',
        'src/app/api/ai/suggest-goals/route.ts select: profiles.display_name',
        'src/app/api/ai/suggest-goals/route.ts select: profiles.sleep_time',
        'src/app/api/ai/suggest-goals/route.ts select: profiles.wake_time',
        'src/app/api/intent/route.ts from: no table agent_options',
        'src/lib/agents/context-builder.ts in: todos.status',
        'src/lib/calendar/week-orchestrator.ts select: profiles.winddown_mins',
        'src/lib/coach/proactive-checker.ts eq: goals.is_active',
        'src/lib/coach/proactive-checker.ts order: energy_checkins.checked_at',
        'src/lib/coach/proactive-checker.ts select: energy_checkins.checked_at',
        'src/lib/coach/proactive-checker.ts select: energy_checkins.level',
        'src/lib/context-service.ts from: no table anchors',
    ],
};

describe('queries against the migrations', () => {
    const schema = readSchema();
    const { problems, checked } = findProblems(schema);

    it('reads the schema and the queries', () => {
        expect(schema.get('daily_logs')).toContain('log_date');
        expect(schema.get('commitments')).toContain('days_of_week'); // renamed
        expect(schema.get('goals')).toContain('ai_strategy');        // added through a helper
        expect(schema.get('todos')).toContain('due_date');           // added later
        expect(checked).toBeGreaterThan(400);
    });

    it('only names columns and tables that exist', () => {
        const known = Object.values(KNOWN).flat();
        expect(problems.filter(p => !known.includes(p))).toEqual([]);
    });

    it('has no exceptions that are no longer needed', () => {
        expect(Object.values(KNOWN).flat().filter(k => !problems.includes(k))).toEqual([]);
    });
});
