/**
 * How a page looked when it was left, for the previews in the menu of a computer. Only in memory: a full page load
 * empties it, and so does whoever leaves an account (`leaveFor`).
 */
export interface PageCopy {
    /** What is inside the page, without anything in it that could do something. */
    page: HTMLElement;
    /** Where the lists in it were scrolled to. That is not in a copied element. */
    scrolled: [element: Element, left: number, top: number][];
    width: number;
    height: number;
    /** The day and the look it was made in: it may say "Today", and a theme can be written into its elements. */
    day: string;
    look: string;
    /** When, in `performance.now()`: what a page shows can have changed since. */
    at: number;
}

const copies = new Map<string, PageCopy>();

/** The calendar opens at now, whatever it was left at. So its picture is always drawn, and never a copy of how it was. */
export const ALWAYS_DRAWN = '/app/calendar';

/** At most one of each page. */
export const keepCopy = (href: string, copy: PageCopy) => { copies.set(href, copy); };
export const clearPageCopies = () => copies.clear();

/** The last look of a page, if it still holds. One of yesterday or in other colours is thrown away, with all others like it. */
export function copyOf(href: string, day: string, look: string): PageCopy | undefined {
    for (const [key, copy] of copies) if (copy.day !== day || copy.look !== look) copies.delete(key);
    return copies.get(href);
}

/** Work at a page for this long at a time, and then let the browser do something else. */
const PIECE_MS = 8;
/** The page changed while it was being copied: this often it starts again. */
const TRIES = 4;
/** This much of the height of a screen above and below what is seen is copied too, so that a small difference shows no empty box. */
const MARGIN = 0.5;
/** Nothing to look at, or it would be a hole. Windows that lie over the page are not the page. */
const LEFT_OUT = 'script, noscript, style, canvas, video, audio, iframe, object, embed, [role="dialog"], [aria-modal="true"], .fixed.inset-0:not(.pointer-events-none)';
/** What names an element, makes it reachable, or lets something else find it. */
const TAKEN_OFF = ['name', 'for', 'href', 'role', 'tabindex', 'autofocus', 'contenteditable', 'aria-live', 'aria-describedby', 'aria-labelledby', 'aria-controls', 'title', 'data-block-id'];
/** What an SVG can point at with `url(#…)`. */
const POINTS = ['fill', 'stroke', 'filter', 'mask', 'clip-path'];

/** The page is still loading, so there is nothing to copy yet. Home is empty then, while the logo waits for it. */
export const isLoading = (root: Element) => root.childElementCount === 0 || !!root.querySelector('.handoff-skeleton');

type Clip = { top: number; bottom: number };
/** An element of which only the room it takes was kept, and the part of the screen that is seen where it is. */
type Room = [element: Element, seen: Clip];

/** Copies a page one element at a time. After each of them it can be left alone for a while. */
function* copying(root: HTMLElement): Generator<void, Pick<PageCopy, 'page' | 'scrolled'> & { rooms: Room[] }> {
    const frame = root.getBoundingClientRect();
    const scrolled: PageCopy['scrolled'] = [];
    const rooms: Room[] = [];
    const margin = root.clientHeight * MARGIN;

    function* copy(from: Element, seen: Clip, isSvg: boolean): Generator<void, Element | null> {
        if (!isSvg && from.matches(LEFT_OUT)) return null;
        yield;
        const to = from.cloneNode(false) as Element;
        for (const name of TAKEN_OFF) to.removeAttribute(name);
        // The page itself may be gone by then, and with it what a drawing points at
        if (isSvg) {
            if (to.id) to.id = `copy-${to.id}`;
            for (const name of POINTS) {
                const value = to.getAttribute(name);
                if (value?.startsWith('url(#')) to.setAttribute(name, value.replace('url(#', 'url(#copy-'));
            }
        } else {
            to.removeAttribute('id');
            copyField(from, to);
        }

        const isDrawing = isSvg || from.nodeName.toLowerCase() === 'svg';
        let inside = seen;
        if (!isDrawing && from.childElementCount > 0) {
            const box = from.getBoundingClientRect();
            const isNear = box.bottom > seen.top - margin && box.top < seen.bottom + margin;
            // Out of sight: only the room it takes. What has no height of its own can still hold something that is seen.
            if (!isNear && box.height > 0) {
                (to as HTMLElement).style.cssText += `;width:${box.width}px;height:${box.height}px;flex:none`;
                rooms.push([from, seen]);
                return to;
            }
            if (from.scrollTop || from.scrollLeft) {
                scrolled.push([to, from.scrollLeft, from.scrollTop]);
                inside = { top: Math.max(seen.top, box.top), bottom: Math.min(seen.bottom, box.bottom) };
            }
        }
        if (from instanceof HTMLTextAreaElement) {
            to.textContent = from.value;
            return to;
        }
        for (const child of from.childNodes) {
            if (child.nodeType === Node.TEXT_NODE) to.append(child.cloneNode());
            else if (child instanceof Element) {
                const copied: Element | null = yield* copy(child, inside, isDrawing);
                if (copied) to.append(copied);
            }
        }
        return to;
    }

    const page = document.createElement('div');
    const first = { top: frame.top - root.scrollTop, bottom: frame.top - root.scrollTop + root.clientHeight };
    for (const child of root.children) {
        const copied = yield* copy(child, first, false);
        if (copied) page.append(copied);
    }
    return { page, scrolled, rooms };
}

/** Is it a picture of the page? Not when it is empty, when it has lost the words, or when a box in sight has nothing in it. */
function isWhole(root: HTMLElement, { page, rooms }: { page: HTMLElement; rooms: Room[] }): boolean {
    if (page.childElementCount === 0) return false;
    if (root.textContent?.trim() && !page.textContent?.trim()) return false;
    return !rooms.some(([element, seen]) => {
        const box = element.getBoundingClientRect();
        return box.height > 0 && box.bottom > seen.top + 1 && box.top < seen.bottom - 1;
    });
}

/**
 * Does all of the work, a piece at a time, and waits in between. Null when it was changed or given up in the meantime.
 * `rest` waits until there is time for the next piece.
 */
export async function inPieces<T>(work: Generator<void, T>, rest: () => Promise<void>, isGood: () => boolean, now = () => performance.now(), most = PIECE_MS): Promise<T | null> {
    let end = now() + most;
    for (;;) {
        const step = work.next();
        if (step.done) return step.value;
        if (now() < end) continue;
        await rest();
        if (!isGood()) return null;
        end = now() + most;
    }
}

/**
 * A still copy of the first screen of a page. `root` is the element that scrolls it; however far down it is, the copy is
 * from the top. Everything is read and nothing on the page changes. It is all of that screen or null: while the page is
 * loading, when it goes on changing, and when nobody wants it any more.
 */
export async function copyPage(root: HTMLElement, day: string, look: string, rest: () => Promise<void>, isWanted: () => boolean): Promise<PageCopy | null> {
    const changes = new MutationObserver(() => {});
    try {
        for (let i = 0; i < TRIES && isWanted() && root.isConnected && !isLoading(root); i++) {
            changes.observe(root, { childList: true, characterData: true, subtree: true });
            const [at, width, height] = [performance.now(), root.clientWidth, root.clientHeight];
            let hasChanged = false;
            const isSame = () => {
                hasChanged ||= changes.takeRecords().length > 0 || root.clientWidth !== width || root.clientHeight !== height;
                return !hasChanged && root.isConnected && isWanted();
            };
            const copy = await inPieces(copying(root), rest, isSame);
            if (copy && isSame() && isWhole(root, copy)) return { page: copy.page, scrolled: copy.scrolled, width, height, day, look, at };
            changes.disconnect();
            await rest();
        }
        return null;
    } finally {
        changes.disconnect();
    }
}

/** What someone typed is not in the element either. A password is never copied. */
function copyField(from: Element, to: Element) {
    if (from instanceof HTMLInputElement) {
        to.removeAttribute('value');
        if (from.type === 'checkbox' || from.type === 'radio') to.toggleAttribute('checked', from.checked);
        else if (from.type !== 'password' && from.type !== 'file') to.setAttribute('value', from.value);
    } else if (from instanceof HTMLOptionElement) {
        to.toggleAttribute('selected', from.selected);
    }
}
