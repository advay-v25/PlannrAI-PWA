/** What scrolls the page: on a phone the document, otherwise the part beside the menu. */
export function scrollerOf(el: Element | null | undefined): Element | null {
    const page = el?.closest('.page-scroll');
    if (!page) return null;
    return /auto|scroll/.test(getComputedStyle(page).overflowY) ? page : document.scrollingElement;
}
