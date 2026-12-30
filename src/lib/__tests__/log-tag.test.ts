import { execSync } from 'child_process';
import { logText, tagOf } from '../log-tag';

test('a name of the user is not in it', () => {
    expect(tagOf({ id: '1a2b3c4d-0000-4000-8000-000000000000', block_type: 'goal', title: 'Therapy' })).toBe('block 1a2b3c4d');
    expect(tagOf({ goal_id: '9f2b3c4d-0000-4000-8000-000000000000', title: 'Therapy' })).toBe('goal 9f2b3c4d');
    expect(tagOf(undefined)).toBe('a block');
    expect(logText([{ title: 'Therapy', date: '2026-12-30', reason: 'overlaps "Therapy" (10:00–11:00)' }])).toBe('[{"date":"2026-12-30","reason":"overlaps \\"…\\" (10:00–11:00)"}]');
});

/** Every `console` call of the app, whole. */
function calls() {
    const files = execSync("grep -rl 'console\\.' src --include='*.ts' --include='*.tsx'", { encoding: 'utf8' }).split('\n')
        .filter(f => f && !/__tests__|\/scripts\/|test-utils/.test(f));
    return files.flatMap(file => {
        const text = jest.requireActual<typeof import('fs')>('fs').readFileSync(file, 'utf8')
            // Colours, which have a bracket that is never closed
            .replace(/\\x1b\[/g, '');
        return [...text.matchAll(/console\.(?:log|info|warn|error|debug)\(/g)].map(m => {
            let end = m.index + m[0].length;
            for (let depth = 1; depth > 0 && end < text.length; end++) depth += '([{'.includes(text[end]) ? 1 : ')]}'.includes(text[end]) ? -1 : 0;
            return `${file}: ${text.slice(m.index, end)}`;
        });
    });
}

test('no line of the log names a block, a goal or a note', () => {
    const all = calls();
    expect(all.length).toBeGreaterThan(200);
    expect(all.filter(call => /\.(title|context|full_name|content|description)\b/.test(call))).toEqual([]);
});
