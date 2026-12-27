import { flushSync } from 'react-dom';

const DURATION = 600;
/** The browser first takes a picture of the old look. When that takes longer than this, the change is made without a wipe. */
const PATIENCE = 500;
const EASING = 'cubic-bezier(.4, 0, .2, 1)';
/** On <html> while the look changes. See globals.css. */
const NO_FADES = 'wiping';

interface Wipe {
    transition: ViewTransition;
    /** Makes the change, once. */
    apply: () => void;
}
/** The one that is running, or about to. */
let running: Wipe | null = null;

/** The middle of the button, and how far the corner is that is furthest from it. Null when it is not on the page. */
export function circleFrom(button: Element, width: number, height: number): { x: number; y: number; radius: number } | null {
    const box = button.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) return null;
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    return { x, y, radius: Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) };
}

/**
 * Makes `change`, which gives the page another look, and lets the new look spread over the old one
 * from the middle of `button`. Without a button, on an older browser and for someone who prefers
 * reduced motion it changes at once. `change` always runs exactly once.
 */
export function wipeFrom(button: Element | null | undefined, change: () => void): void {
    // One that has not been made yet comes first
    running?.apply();

    const isPlain = !button || !document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const circle = isPlain ? null : circleFrom(button, window.innerWidth, window.innerHeight);
    if (!circle) return change();

    const root = document.documentElement;
    let isMade = false;
    const apply = () => {
        if (isMade) return;
        isMade = true;
        window.removeEventListener('pagehide', apply);
        root.classList.add(NO_FADES);
        // The browser takes its picture of the new look right after this
        flushSync(change);
        // The new colours count from here on, so that taking the class away starts no fade
        void root.offsetHeight;
    };
    // The browser waits for the next frame first. The page may be closed before that.
    window.addEventListener('pagehide', apply);
    listenForTaps();

    let transition: ViewTransition;
    try {
        transition = document.startViewTransition(apply);
    } catch {
        apply();
        root.classList.remove(NO_FADES);
        return;
    }
    const mine: Wipe = { transition, apply };
    setTimeout(() => { if (!isMade) transition.skipTransition(); }, PATIENCE);
    running = mine;
    // A newer one has the class now
    const letFadesBe = () => { if (running === mine || running === null) root.classList.remove(NO_FADES); };

    transition.updateCallbackDone.catch(error => console.error('The look could not be changed', error));
    transition.ready.then(() => {
        const { x, y, radius } = circle;
        root.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
            { duration: DURATION, easing: EASING, pseudoElement: '::view-transition-new(root)' },
        );
        letFadesBe();
    }).catch(() => {
        // Refused or cut short, for instance in a tab in the background
    });
    const end = () => {
        apply();
        letFadesBe();
        if (running === mine) running = null;
    };
    transition.finished.then(end, end);
}

let isListening = false;
/** The finger or button went down during a wipe. It may be over by the time that is let go. */
let pressedDuring = false;
/** Taps that came during a wipe and wait for its end. */
let held: MouseEvent[] = [];

/** Gives a tap to what is at its place now. */
function passOn(tap: MouseEvent) {
    // The tap before this one may have started another by now
    running?.apply();
    const target = document.elementFromPoint(tap.clientX, tap.clientY);
    if (!target || target === document.documentElement) return;
    // Where a real click would have put it
    target.closest<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')?.focus({ preventScroll: true });
    const { clientX, clientY, ctrlKey, metaKey, shiftKey, altKey } = tap;
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, detail: 1, clientX, clientY, ctrlKey, metaKey, shiftKey, altKey }));
}
function passOnHeld() {
    const taps = held;
    held = [];
    taps.forEach(passOn);
}

/** During a wipe the page gets no clicks: they arrive at <html>. There they end the wipe and go on to what is under them. */
function listenForTaps() {
    if (isListening) return;
    isListening = true;
    const root = document.documentElement;
    // On <html> itself: an iPhone sends a tap only to what listens for it
    root.addEventListener('pointerdown', e => { pressedDuring = !!running && e.target === root; }, true);
    root.addEventListener('click', e => {
        if (!e.isTrusted) return;
        const wipe = running;
        if (e.target !== root || !(wipe || pressedDuring)) {
            // The page gets this one itself. What came before it goes first: what it does may depend on that.
            passOnHeld();
            running?.apply();
            return;
        }
        e.stopImmediatePropagation();
        pressedDuring = false;
        held.push(e);
        if (!wipe) return passOnHeld();
        wipe.transition.skipTransition();
        // A wipe that starts in the same moment as the last one ends can make Chrome wait seconds for it
        const inNextFrame = () => requestAnimationFrame(passOnHeld);
        wipe.transition.finished.then(inNextFrame, inNextFrame);
    }, true);
}
