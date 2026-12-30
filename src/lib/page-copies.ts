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

/** At most one of each page. */
export const keepCopy = (href: string, copy: PageCopy) => { copies.set(href, copy); };
export const clearPageCopies = () => copies.clear();

/** The last look of a page, if it still holds. One of yesterday or in other colours is thrown away, with all others like it. */
export function copyOf(href: string, day: string, look: string): PageCopy | undefined {
    for (const [key, copy] of copies) if (copy.day !== day || copy.look !== look) copies.delete(key);
    return copies.get(href);
}

/** A copy of the open page may take this long. What has not been copied by then is left out, from the bottom. */
const MOST_MS = 8;
/** Nothing to look at, or it would be a hole. Windows that lie over the page are not the page. */
const LEFT_OUT = 'script, noscript, style, canvas, video, audio, iframe, object, embed, [role="dialog"], [aria-modal="true"], .fixed.inset-0:not(.pointer-events-none)';
/** What names an element, makes it reachable, or lets something else find it. */
const TAKEN_OFF = ['name', 'for', 'href', 'role', 'tabindex', 'autofocus', 'contenteditable', 'aria-live', 'aria-describedby', 'aria-labelledby', 'aria-controls', 'title', 'data-block-id'];
/** What an SVG can point at with `url(#…)`. */
const POINTS = ['fill', 'stroke', 'filter', 'mask', 'clip-path'];

/** The page is still loading, so there is nothing to copy yet. Home is empty then, while the logo waits for it. */
export const isLoading = (root: Element) => root.childElementCount === 0 || !!root.querySelector('.handoff-skeleton');

/**
 * A still copy of the first screen of a page. `root` is the element that scrolls it; however far down it is, the copy is
 * from the top. Everything is read and nothing on the page changes. Null while the page is loading.
 */
export function copyPage(root: HTMLElement, day: string, look: string, now = () => performance.now(), most = MOST_MS): PageCopy | null {
    if (isLoading(root)) return null;
    const at = now(), end = at + most;
    const frame = root.getBoundingClientRect();
    const scrolled: PageCopy['scrolled'] = [];

    const copy = (from: Element, clip: { top: number; bottom: number }, isSvg: boolean): Element | null => {
        if (!isSvg && from.matches(LEFT_OUT)) return null;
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
        let inside = clip;
        if (!isDrawing && from.childElementCount > 0) {
            const box = from.getBoundingClientRect();
            const isSeen = box.bottom > clip.top && box.top < clip.bottom;
            // Out of sight: only the room it takes. What has no height of its own can still hold something that is seen.
            if ((!isSeen && box.height > 0) || now() > end) {
                (to as HTMLElement).style.cssText += `;width:${box.width}px;height:${box.height}px;flex:none`;
                return to;
            }
            if (from.scrollTop || from.scrollLeft) {
                scrolled.push([to, from.scrollLeft, from.scrollTop]);
                inside = { top: Math.max(clip.top, box.top), bottom: Math.min(clip.bottom, box.bottom) };
            }
        }
        if (from instanceof HTMLTextAreaElement) {
            to.textContent = from.value;
            return to;
        }
        for (const child of from.childNodes) {
            if (child.nodeType === Node.TEXT_NODE) to.append(child.cloneNode());
            else if (child instanceof Element) {
                const copied = copy(child, inside, isDrawing);
                if (copied) to.append(copied);
            }
        }
        return to;
    };

    const page = document.createElement('div');
    const first = { top: frame.top - root.scrollTop, bottom: frame.top - root.scrollTop + root.clientHeight };
    for (const child of root.children) {
        const copied = copy(child, first, false);
        if (copied) page.append(copied);
    }
    return { page, scrolled, width: root.clientWidth, height: root.clientHeight, day, look, at };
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
