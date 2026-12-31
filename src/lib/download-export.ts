const FAILED = 'Your data could not be downloaded. Try again.';

/** Fetches the export and saves it as a file. Throws the reason, in a sentence, when there is none to save. */
export async function downloadExport(): Promise<void> {
    const response = await fetch('/api/settings/export-data').catch(() => null);
    if (!response) throw new Error('You seem to be offline. Try again when you have a connection.');
    if (!response.ok) {
        const answer = await response.json().catch(() => null);
        throw new Error(answer?.error?.message || FAILED);
    }
    const name = response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'plannrai-export.json';
    const address = URL.createObjectURL(await response.blob());
    const link = Object.assign(document.createElement('a'), { href: address, download: name });
    // Safari only follows a link that is in the page, and reads the file a little after the click
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
