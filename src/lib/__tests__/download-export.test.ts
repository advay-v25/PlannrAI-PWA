/** Prompt 100 section 7: "download started" was also said when the server refused. */
import { downloadExport } from '../download-export';

const clicked: any[] = [];
beforeEach(() => {
    clicked.length = 0;
    jest.useFakeTimers();
    Object.assign(globalThis, { document: {
        createElement: () => ({ click(this: any) { clicked.push({ name: this.download, at: this.href }); }, remove() {} }), body: { append() {} },
    } });
    URL.createObjectURL = () => 'blob:1';
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); delete (globalThis as any).document; });
const answers = (response: Response | Error) => jest.spyOn(globalThis, 'fetch').mockImplementation(async () => { if (response instanceof Error) throw response; return response; });

it('saves the file under the name the server gave', async () => {
    answers(new Response('{}', { headers: { 'content-disposition': 'attachment; filename="plannrai-export-2026-12-30.json"' } }));
    await downloadExport();
    expect(clicked).toEqual([{ name: 'plannrai-export-2026-12-30.json', at: 'blob:1' }]);
});

it.each<[string, Response | Error, string]>([
    ['refused', Response.json({ error: { message: 'Your data could not be read completely. Please try again.' } }, { status: 500 }), 'Your data could not be read completely. Please try again.'],
    ['a page instead of an answer', new Response('<html>', { status: 502 }), 'Your data could not be downloaded. Try again.'],
    ['offline', new Error('Load failed'), 'You seem to be offline. Try again when you have a connection.'],
])('%s: says why, and saves nothing', async (_, response, why) => {
    answers(response);
    await expect(downloadExport()).rejects.toThrow(why);
    expect(clicked).toEqual([]);
});
