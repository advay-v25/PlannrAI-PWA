/** Prompt 113: words in a pale colour get a darker shade in light mode, by the rules in globals.css. */
import { execSync } from 'child_process';
import { readFileSync } from 'fs';

const css = readFileSync('src/app/globals.css', 'utf8');
const files = execSync("find src/components src/app -name '*.tsx'").toString().trim().split('\n');
/** Always on a dark ground, or the colour of a drawing and not of words. */
const FINE = new Set(['src/app/legal/terms/page.tsx', 'src/components/weekly-review/productivity-profile.tsx', 'src/components/calendar/premium-calendar-styles.tsx']);

it('every pale colour for words has its darker shade', () => {
    const pale = /(?<![\w:-])text-(?:amber|blue|cyan|emerald|fuchsia|green|indigo|lime|orange|pink|purple|red|rose|sky|teal|violet|yellow)-(?:50|[1-4]00)(?:\/\d+)?(?![\w-])/g;
    const missing = files.filter(f => !FINE.has(f)).flatMap(f => (readFileSync(f, 'utf8').match(pale) ?? [])
        .filter(c => !new RegExp(`html:not\\(\\.dark\\).*\\.${c.replace('/', '\\\\/')}[,)]`).test(css)).map(c => `${f}: ${c}`));
    expect(missing).toEqual([]);
});

it('the policy and the terms are on a dark card in both modes, so their words are too', () => {
    expect(readFileSync('src/app/legal/layout.tsx', 'utf8')).toMatch(/className="dark [^"]*bg-\[#111111\]/);
});

it('the window with the plan for a goal is not see-through in light mode', () => {
    expect(readFileSync('src/components/goals/goal-strategy-wizard.tsx', 'utf8')).toContain('<GlassCard className="bg-[var(--color-bg-primary)] dark:bg-[var(--glass-bg)]');
});

/** Prompt 114 */
it.each(['calendar/plan-week-modal', 'calendar/day-optimizer-modal', 'calendar/patch-preview-modal', 'goals/add-goal-modal', 'goals/commitment-modal', 'goals/clear-goals-dialog'])('the window %s is solid in light mode', file => {
    expect(readFileSync(`src/components/${file}.tsx`, 'utf8')).toMatch(/['" ]is-window /);
    expect(css).toMatch(/html:not\(\.dark\) \.is-window \{ background: var\(--color-bg-primary\); \}/);
});

it.each(['login', 'forgot-password', 'reset-password', 'set-password'])('the error on the page %s has a darker red in light mode', page => {
    expect(readFileSync(`src/app/${page}/page.tsx`, 'utf8')).toMatch(/text-red-700 dark:text-(?:red-400|\[var\(--color-error\)\]) bg-/);
});
