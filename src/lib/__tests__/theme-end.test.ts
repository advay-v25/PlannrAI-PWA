import { CHAT_THEMES } from '../chat-themes';
import { chatEnd, gradientAt, gradientEnd } from '../theme-end';

describe('the colour in which a background ends', () => {
    it('is the colour of a circle in its middle, and the one under all of them where none reaches', () => {
        const gradient = 'radial-gradient(circle at 0% 100%,#ff0000 0%,#ff000000 50%), #000040';
        expect(gradientAt(gradient, 0, 1)).toBe('#ff0000');
        expect(gradientAt(gradient, 1, 0)).toBe('#000040');
    });

    it('is a colour of its own for every theme, light and dark', () => {
        for (const mode of ['light', 'dark'] as const) for (const { id, [mode]: colours } of CHAT_THEMES) {
            expect(chatEnd({ color: id, background: 'gradient' }, mode)).toMatch(/^#[0-9a-f]{6}$/);
            expect(chatEnd({ color: id, background: 'solid' }, mode)).toBe(colours.solid);
            // Every circle was understood: nothing is left of the text but the colour under them
            expect(colours.gradient.replace(/radial-gradient\(circle at \d+% \d+%,#[0-9a-f]{6} 0%,#[0-9a-f]{8} \d+%\), /g, '')).toMatch(/^#[0-9a-f]{6}$/);
        }
    });

    it('goes along with what is seen at the bottom', () => {
        const { dark } = CHAT_THEMES.find(t => t.id === 'midnight')!;
        expect(gradientEnd(dark.gradient)).toBe('#2cabe2');
    });

    it('is the page without a background', () => {
        expect(chatEnd({ color: 'plum', background: 'none' }, 'dark')).toBe('var(--color-bg-primary)');
    });
});
