import fs from 'fs';
import path from 'path';
import { renderToString } from 'react-dom/server';
import { ConfirmDialog, confirmFirst } from '../confirm-dialog';

describe('the app asks in its own dialog (Prompt 91 §8)', () => {
    it('shows what it asks and what the button does', () => {
        const html = renderToString(<ConfirmDialog title="Delete this goal?" text="This can't be undone." action="Delete" onConfirm={() => {}} onCancel={() => {}} />);
        expect(html).toMatch(/<dialog[^>]*aria-labelledby/);
        for (const text of ['Delete this goal?', 'Cancel', '>Delete<']) expect(html).toContain(text);
    });

    it('a second question answers the first with no', async () => {
        const first = confirmFirst({ text: 'One?' });
        void confirmFirst({ text: 'Two?' });
        await expect(first).resolves.toBe(false);
    });

    it('nothing uses the dialog of the browser', () => {
        const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
            e.isDirectory() ? (e.name === '__tests__' ? [] : files(path.join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);
        const asks = files(path.join(process.cwd(), 'src')).filter(f => /(?<![\w.])(window\.)?(confirm|alert|prompt)\(/.test(fs.readFileSync(f, 'utf8')));
        expect(asks).toEqual([]);
    });
});
