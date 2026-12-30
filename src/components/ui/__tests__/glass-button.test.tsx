import { renderToString } from 'react-dom/server';
import { GlassButton } from '../glass-button';

const button = (props: object) => renderToString(<GlassButton {...props}>Send</GlassButton>).match(/<button[^>]*>/)![0];

// The page says when it may be pressed, such as `disabled={!password}`. That may not undo that it is at work.
test('at work it cannot be pressed again, whatever the page says', () => {
    expect(button({ loading: true, disabled: false })).toMatch(/ disabled=""/);
    expect(button({ loading: true, disabled: false })).toContain('aria-busy="true"');
    expect(button({ loading: false, disabled: true })).toMatch(/ disabled=""/);
    expect(button({ loading: false, disabled: false })).not.toMatch(/ disabled=""|aria-busy/);
});
