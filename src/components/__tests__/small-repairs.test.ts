/** Prompt 113: the tick of a success was green on green. */
import { readFileSync } from 'fs';

it('the tick of a success has the colour of its words', () => {
    const source = readFileSync('src/components/ui/toast.tsx', 'utf8');
    expect(source).toMatch(/<Icon [^\n]*toast\.type === 'success' \? 'var\(--text-primary\)' : color/);
});

it('the first steps cannot be pushed sideways on a phone', () => {
    expect(readFileSync('src/app/onboarding/page.tsx', 'utf8')).toMatch(/className="setup [^"]*overflow:clip/);
});

it('a block without a pillar has a pale line under its name, not a black one', () => {
    expect(readFileSync('src/components/calendar/block-inspector.tsx', 'utf8')).toContain("pillarStyle?.border ?? 'border-[var(--glass-border)]'");
});

it('the handle of a note says what it is for', () => {
    expect(readFileSync('src/components/todos/MindspaceBoard.tsx', 'utf8')).toMatch(/\{\.\.\.listeners\}\s+aria-label="Drag to reorder"/);
});
