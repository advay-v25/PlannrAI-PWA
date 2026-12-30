import { renderToStaticMarkup } from 'react-dom/server';
import { choiceAfter, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select';

describe('a drop-down with the keyboard', () => {
    it('goes up and down and stops at the ends', () => {
        expect(choiceAfter('ArrowDown', 0, 3)).toBe(1);
        expect(choiceAfter('ArrowDown', 2, 3)).toBe(2);
        expect(choiceAfter('ArrowUp', 1, 3)).toBe(0);
        expect(choiceAfter('ArrowUp', 0, 3)).toBe(0);
    });

    it('goes to the first when nothing is chosen, and to both ends', () => {
        expect(choiceAfter('ArrowDown', -1, 3)).toBe(0);
        expect(choiceAfter('Home', 2, 3)).toBe(0);
        expect(choiceAfter('End', 0, 3)).toBe(2);
    });

    it('leaves other keys and an empty list alone', () => {
        expect(choiceAfter('a', 0, 3)).toBeNull();
        expect(choiceAfter('ArrowDown', -1, 0)).toBeNull();
    });

    it('says that it opens a list', () => {
        const html = renderToStaticMarkup(
            <Select value="b">
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="a">One</SelectItem><SelectItem value="b">Two</SelectItem></SelectContent>
            </Select>
        );
        expect(html).toContain('aria-haspopup="listbox"');
        expect(html).toContain('aria-expanded="false"');
        expect(html).toMatch(/role="option" aria-selected="true"[^>]*>.*Two/);
    });
});
