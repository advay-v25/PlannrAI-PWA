/**
 * Two changes to the same thing, one right after the other, can arrive the other way round: the screen then shows the
 * second and the server keeps the first. So what belongs together leaves one after the other.
 */
const LINES: [RegExp, string][] = [
    [/^\/api\/todos$/, 'notes'],
    [/^\/api\/goals$/, 'goals'],
    [/^\/api\/settings\/update$/, 'settings'],
    [/^\/api\/(patch\/apply|calendar\/(move-block|block-status|undo))$/, 'calendar'],
];
/** One that takes longer may never end. */
const WAIT_MS = 15_000;
const last = new Map<string, Promise<unknown>>();

/** Sends it when the one before it has its answer. In a `hurry`, as the page is closing, it does not wait. */
export function inTurn<T>(endpoint: string, send: () => Promise<T>, hurry = false): Promise<T> {
    const line = LINES.find(([is]) => is.test(endpoint))?.[1];
    if (!line) return send();
    const before = last.get(line);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const mine = before && !hurry
        ? Promise.race([before, new Promise(done => { timer = setTimeout(done, WAIT_MS); })]).then(() => { clearTimeout(timer); return send(); })
        : send();
    const over = mine.then(() => {}, () => {}).then(() => { if (last.get(line) === over) last.delete(line); });
    last.set(line, over);
    return mine;
}
