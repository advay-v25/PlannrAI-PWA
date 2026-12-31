/** Prompt 108: a light circles the logo while something loads. */
import { readFileSync } from 'fs';
import { renderToString } from 'react-dom/server';

jest.mock('next/navigation', () => ({ usePathname: () => '/app' }));
import { LogoLayer } from '@/components/brand/logo-layer';

const css = readFileSync('src/app/globals.css', 'utf8');
const rule = (selector: string) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));

it('is in the first HTML, beside the logo and not in it, and says nothing', () => {
    const html = renderToString(<LogoLayer />);
    expect(html).toMatch(/<div aria-hidden="true" class="logo-track">/);
    expect(html).toMatch(/logo-ring"><\/div><\/div><div aria-hidden="true" class="logo-track"/);
    expect(html.replace(/<[^>]+>/g, '')).toBe('Loading'); // only for screen readers
});
it('only turns and fades, and stands still with less motion', () => {
    expect(rule('@keyframes logo-turn')).toContain('transform: rotate(360deg)');
    expect(rule('@keyframes logo-track-in')).toMatch(/^[^:]*:?[^]*opacity: 0/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.logo-turn \{ display: none; \}/);
    expect(css.slice(css.indexOf('.logo-track {'), css.indexOf('.logo-note {'))).not.toMatch(/filter/);
});
