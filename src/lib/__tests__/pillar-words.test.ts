/** Prompt 102, section 9: the colour of a pillar has to be readable as words, and under white words. */
import { readFileSync } from 'node:fs';
import { pillarWordsOf } from '@/components/goals/priority-blocks';
import { contrast } from '../chat-themes';

const css = readFileSync('src/app/globals.css', 'utf8');
const light = css.slice(0, css.indexOf('\n.dark {'));
const dark = css.slice(css.indexOf('\n.dark {'));

const hexOf = (name: string): string => {
    const value = light.match(new RegExp(`${name}: ([^;]+);`))![1];
    const other = value.match(/^var\((.+)\)$/);
    if (other) return hexOf(other[1]);
    const [h, s, l] = value.match(/[\d.]+/g)!.map(Number);
    const part = (n: number) => {
        const k = (n + h / 30) % 12;
        const v = l / 100 - (s / 100) * Math.min(l / 100, 1 - l / 100) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return Math.round(v * 255).toString(16).padStart(2, '0');
    };
    return `#${part(0)}${part(8)}${part(4)}`;
};

it.each(['mind', 'body', 'craft'])('%s is readable in light mode', pillar => {
    const words = hexOf(`--color-${pillar}-words`);
    // The darkest place on a card, where the band of the backdrop shines through
    expect(contrast(words, '#bac4c6')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(words, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(pillarWordsOf(pillar)).toBe(`var(--color-${pillar}-words)`);
});

it.each(['mind', 'body', 'craft'])('%s stays as it was in dark mode', pillar => {
    expect(dark).toContain(`--color-${pillar}-words: var(--color-${pillar});`);
});

it('has no colour for a pillar that is not there', () => {
    expect(pillarWordsOf(null)).toBe('var(--text-secondary)');
});
