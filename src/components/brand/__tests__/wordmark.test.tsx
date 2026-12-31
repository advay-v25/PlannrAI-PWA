/** Prompt 112: the title is drawn from Aarav's kit, and is still a word. */
import { renderToString } from 'react-dom/server';
import { Wordmark } from '@/components/brand/wordmark';
import LandingPage from '@/app/page';

jest.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push() {}, prefetch() {}, refresh() {} }) }));

it('has eight letters in two colours, and its name once for who cannot see it', () => {
    const html = renderToString(<Wordmark />);
    expect(html.match(/<path /g)).toHaveLength(8);
    expect(html).toMatch(/#f1eeff.*#c3adff/);
    expect(html.replace(/<[^>]+>/g, '')).toBe('PlannrAI');
});

it('is the heading of the first HTML, with the ball under it, and the page does not listen to the mode', () => {
    const html = renderToString(<LandingPage />);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toMatch(/<h1 data-part[^>]*><span class="sr-only">PlannrAI<\/span><svg/);
    expect(html).toContain('logo-core w-full h-full is-ball star-core');
    expect(html).toMatch(/^<div class="front-page dark /);
});
