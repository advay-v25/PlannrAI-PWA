/**
 * The way into the app: the front page or the sign-in goes into the logo, the logo stays while the next page loads, and
 * Home or the sign-in comes out of it. It is one logo, in a layer that outlives the pages (`LogoLayer`, in the root
 * layout). From the press on the button until Home has landed it is on the screen in every picture.
 *
 * The layer is moved by hand and not by React, so that nothing waits for a page to render.
 */
import { create } from 'zustand';
import { forgetStartOver, hasMissed, keepLogo, setLogoWay, startOver } from './broken-load';
import { fly, isCalm, onScreen, type Flight } from './logo-motion';

/** Opened by itself, the logo is there at least this long. */
export const LEAST_MS = 600;
/** The next page takes longer than this: say so. */
export const LATE_MS = 8000;
/** Asked for inside the app and not there after this long: perhaps it never comes. */
export const STUCK_MS = 4000;

/** `isOver`: nothing is on its way any more. */
export interface Problem { text: string; onRetry?: () => void; isOver?: boolean }

/**
 * idle: no logo over the page. leaving: a page goes into it. waiting: it is alone on the screen. landing: a page comes out.
 */
export type JourneyPhase = 'idle' | 'leaving' | 'waiting' | 'landing';

/**
 * How this page was opened. If it was the app itself, the logo is on the screen from the first HTML on. The server does
 * not know, and only ever makes Home when it is opened. Other pages have it if the one before left with it (`keepLogo`).
 */
const isOpening = typeof location === 'undefined' || location.pathname === '/app' || document.documentElement.classList.contains('from-logo');
if (isOpening && typeof location !== 'undefined') setLogoWay(location.pathname);

export const useJourney = create<{ phase: JourneyPhase; problem: Problem | null }>(() => ({ phase: isOpening ? 'waiting' : 'idle', problem: null }));
const set = useJourney.setState;
export const journeyPhase = () => useJourney.getState().phase;
export const isUnderWay = () => journeyPhase() !== 'idle';
export const showProblem = (problem: Problem | null) => set({ problem });

/** The parts of the layer: the plain ground behind the logo, the light around it, and the logo, once to travel, once to breathe and once to pulse. */
interface Layer { root: HTMLElement; ground: HTMLElement; track: HTMLElement; body: HTMLElement; breath: HTMLElement; ring: HTMLElement }
let layer: Layer | null = null;
let flight: Flight | null = null;
let fading: Animation[] = [];
/** The colours of the logo, on their way from the ball to those of the mode. */
let turning: Animation[] = [];
let late: ReturnType<typeof setTimeout> | undefined;
/** The page this journey goes to. */
let bound: string | null = null;
/** Counts the journeys, so that one that was broken off does not go on. */
let journey = 0;
/** When the logo was alone on the screen. 0: since the page began. */
let began = 0;
/** The logo of the page, invisible while the one of the layer is in its place. */
let covered: HTMLElement | null = null;

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const nextPicture = () => new Promise<void>(resolve => {
    requestAnimationFrame(() => resolve());
    // A tab in the background draws nothing
    setTimeout(resolve, 100);
});
const middle = () => ({ x: innerWidth / 2, y: innerHeight / 2 });

/**
 * Something of an account may be in memory: its data, or where the server sent it. Who signs in after that needs a full
 * page load, so that nothing of one account is left for another.
 */
let hasMemory = false;
export const rememberAccount = () => { hasMemory = true; };
export const mayStay = () => !hasMemory;

/** The app itself was open since the last full page load. Its pages can still hold what they showed. */
let wasInside = false;
export const enterApp = () => { wasInside = true; hasMemory = true; };
export const isFirstTime = () => !wasInside;

/** The layer is in the page. */
export function setLayer(root: HTMLElement | null) {
    if (!root) { layer = null; return; }
    const part = (name: string) => root.querySelector<HTMLElement>(`.logo-${name}`)!;
    layer = { root, ground: part('ground'), track: part('track'), body: part('body'), breath: part('breath'), ring: part('ring') };
    if (document.documentElement.classList.contains('from-logo')) {
        if (journeyPhase() === 'waiting') {
            root.dataset.state = 'waiting';
            root.classList.add('is-breathing');
        }
        document.documentElement.classList.remove('from-logo');
    }
}

const stopLayer = () => layer?.root.getAnimations({ subtree: true }).filter(a => !(a instanceof CSSAnimation)).forEach(a => a.cancel());

/** No logo over the page, and nothing on the page that remembers one. */
export function resetJourney() {
    journey++;
    clearTimeout(late);
    bound = null;
    setLogoWay(null);
    flight?.clear();
    flight = null;
    for (const a of fading) a.cancel();
    fading = [];
    turning = [];
    if (layer) {
        layer.root.dataset.state = 'idle';
        layer.root.classList.remove('is-breathing');
        stopLayer();
        layer.body.style.transform = '';
    }
    if (covered) covered.style.visibility = '';
    covered = null;
    set({ phase: 'idle', problem: null });
}

/** The `transform` that puts the logo of the layer exactly over another one. */
export function placeOver(box: { left: number; top: number; width: number }, own: number, screen: { width: number; height: number }) {
    const x = box.left + box.width / 2 - screen.width / 2, y = box.top + box.width / 2 - screen.height / 2;
    return `translate(${x}px, ${y}px) scale(${box.width / own})`;
}
const AT_REST = 'translate(0px, 0px) scale(1)';

/** On the front page the logo is on a ball. */
const isOnBall = (logo: HTMLElement) => logo.classList.contains('is-ball');
const inLayer = (selector: string) => layer!.body.querySelector<HTMLElement>(selector)!;

/**
 * It looks as on the front page, and while it travels the ball goes and the mark gets its own size. Its colours turn to
 * those of the mode together with the ground, because on the dark front page those of a light app are hard to see.
 */
function leaveBall(duration: number) {
    if (!layer) return;
    // With less motion it is in the middle at once, and there without the ball
    if (!isCalm()) {
        const timing: KeyframeAnimationOptions = { duration, fill: 'both', easing: 'ease-in-out' };
        inLayer('.logo-ball').animate([{ opacity: 1 }, { opacity: 0 }], timing);
        inLayer('.logo-halo').animate([{ opacity: 0 }, { opacity: 1 }], timing);
        const small = getComputedStyle(document.documentElement).getPropertyValue('--on-ball');
        inLayer('.logo-mark').animate([{ transform: small }, { transform: 'none' }], timing);
    }
    for (const [part, onBall] of [['main', '#b7a1f4'], ['block', '#5b86ee']]) {
        const el = inLayer(`.logo-mark-${part}`);
        turning.push(el.animate([{ fill: onBall }, { fill: getComputedStyle(el).fill }], { duration: 240, fill: 'both', easing: 'ease-out' }));
    }
    for (const a of turning) a.pause();
}

/** The logo of the layer takes the place of the one on the page. Nobody can see that. */
function takeOver(logo: HTMLElement) {
    if (!layer) return;
    // Without this it has no size to go by
    layer.root.dataset.state = 'waiting';
    const { left, top, width, height } = logo.getBoundingClientRect();
    // From far above it starts at the edge, or it would not be seen for the first half of its way
    const at = placeOver({ left, width, top: Math.max(top, -1.2 * height) }, layer.body.offsetWidth, { width: innerWidth, height: innerHeight });
    layer.body.style.transform = at;
    logo.style.visibility = 'hidden';
    covered = logo;
}

function glide(to: string, duration: number, easing = 'cubic-bezier(0.2, 0.8, 0.3, 1)') {
    if (!layer) return Promise.resolve();
    const from = getComputedStyle(layer.body).transform;
    layer.body.style.transform = to;
    return layer.body.animate([{ transform: from === 'none' ? AT_REST : from }, { transform: to }], { duration: isCalm() ? 1 : duration, easing }).finished.then(() => {}, () => {});
}

const haloIn = (logo: HTMLElement) => logo.querySelector<HTMLElement>('.logo-halo')!;
/** How large the glow of a logo is, next to that of the layer. On the sign-in card it is smaller. */
function haloScale(logo: HTMLElement) {
    if (!layer) return 1;
    return (haloIn(logo).offsetWidth / logo.offsetWidth) / (haloIn(layer.body).offsetWidth / layer.body.offsetWidth);
}

function pulse(isLast = false, from = 1, to = 1) {
    if (!layer) return;
    if (!isCalm() || from !== to) {
        haloIn(layer.body).animate([{ transform: `scale(${from})` }, ...(isCalm() ? [] : [{ transform: 'scale(1.35)', offset: 0.35 }]), { transform: `scale(${to})` }], { duration: isCalm() ? 1 : 620, easing: 'ease-out', fill: 'forwards' });
    }
    if (isCalm()) return;
    if (isLast) layer.ring.animate([{ transform: 'scale(0.14)', opacity: 0.9 }, { transform: 'scale(1)', opacity: 0 }], { duration: 800, easing: 'cubic-bezier(0.1, 0.7, 0.3, 1)' });
}

const showGround = (from: number, to: number, duration: number) =>
    layer?.ground.animate([{ opacity: from }, { opacity: to }], { duration, fill: 'forwards', easing: 'ease-out' });

/** Goes on from wherever a breath was, back to its own size. */
function stopBreathing() {
    if (!layer) return;
    const at = getComputedStyle(layer.breath).transform;
    layer.root.classList.remove('is-breathing');
    if (at !== 'none') layer.breath.animate([{ transform: at }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
}

/** The light around the logo goes, before anything comes out of it. Not there yet, it does not come any more. */
async function stopCircling() {
    if (!layer) return;
    const at = getComputedStyle(layer.track).opacity;
    const gone = layer.track.animate([{ opacity: at }, { opacity: 0 }], { duration: Number(at) > 0 ? 150 : 1, fill: 'forwards', easing: 'ease-out' });
    await Promise.race([gone.finished.catch(() => {}), wait(200)]);
}

export interface Leaving {
    /** The logo on the page, which the one that travels takes over from. */
    logo: HTMLElement | null;
    parts: HTMLElement[];
    /** What turns around the logo already, and only has to get small. */
    orbits?: HTMLElement[];
    /** What lies behind the page and only fades. */
    sky?: HTMLElement[];
}

/**
 * The page goes into the logo, and the logo stays. Resolves when it is alone on the screen, or with false if there
 * already is a journey or this one was broken off. Without a logo there is nothing to see, and it goes on at once.
 */
export async function leaveInto({ logo, parts, orbits = [], sky = [] }: Leaving): Promise<boolean> {
    if (isUnderWay()) return false;
    if (!layer || !logo) return true;
    const mine = ++journey;
    const isBelow = logo.getBoundingClientRect().bottom < 0;
    set({ phase: 'leaving', problem: null });
    showGround(0, 0, 1);
    takeOver(logo);
    const point = middle();
    const isDown = isBelow && !isCalm();
    const travel = isDown ? 520 : 480;
    if (isOnBall(logo)) leaveBall(travel);
    pulse(false, isOnBall(logo) ? 1 : haloScale(logo));
    const glided = glide(AT_REST, travel);
    // From further down the page the logo first has to come
    if (isDown) await wait(260);
    if (mine !== journey) return false;
    flight = fly(parts, point, 'in');
    fading = [
        ...sky.map(el => el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: 620, fill: 'forwards', easing: 'cubic-bezier(0.7, 0, 0.9, 0.5)' })),
        // Without `opacity`, which would make the drawing flat
        ...(isCalm() ? [] : orbits.map((el, i) => el.animate([{ scale: '1', rotate: '0deg' }, { scale: '0.02', rotate: '50deg' }], { duration: 520, delay: i * 14, fill: 'forwards', easing: 'cubic-bezier(0.62, 0.02, 0.86, 0.4)' }))),
    ];
    await Promise.race([Promise.all([flight.done, glided]), wait(1600)]);
    if (mine !== journey) return false;
    // From the colour of that page to the app's own
    showGround(0, 1, 240);
    for (const a of turning) a.play();
    pulse(true);
    await wait(260);
    if (mine !== journey) return false;
    layer.root.classList.add('is-breathing');
    began = performance.now();
    set({ phase: 'waiting' });
    return true;
}

/** After `leaveInto`: the next page is asked for. If it does not come, there is a message under the logo. */
export function expect(onRetry: () => void) {
    clearTimeout(late);
    late = setTimeout(() => { if (journeyPhase() === 'waiting') showProblem({ text: 'This takes longer than usual.', onRetry }); }, LATE_MS);
}

/**
 * After `leaveInto`: on to the next page. `push` goes there inside the app. Without it, or when something of the way in
 * could not be loaded, the page is loaded anew: a failure while this page was open would only come out now.
 */
export async function goOn(to: string, push?: () => void) {
    bound = to;
    setLogoWay(to);
    expect(() => window.location.assign(to));
    if (push && !hasMissed()) {
        void loadIfStuck(to, journey);
        return push();
    }
    await holdStill();
    window.location.href = to;
}

/**
 * What was fetched ahead can be broken without anyone being told, and then the next page never comes. If the server
 * answers and it is still not there, the page is loaded anew. Without a connection that would only show an empty tab.
 */
async function loadIfStuck(to: string, mine: number) {
    const isStuck = () => mine === journey && journeyPhase() === 'waiting' && bound === to;
    await wait(STUCK_MS);
    if (!isStuck()) return;
    try { await fetch(to, { method: 'HEAD', cache: 'no-store', redirect: 'manual' }); } catch { return; }
    if (!isStuck()) return;
    await holdStill();
    window.location.href = to;
}

/**
 * Someone with a session is sent elsewhere than to Home. That answer can have been fetched ahead, in a moment when the
 * check of the session failed, and is kept. So it is asked for again, once. True if it is.
 */
export function askAgain(pathname: string) {
    if (bound !== '/app' || pathname === bound || journeyPhase() !== 'waiting') return false;
    keepLogo();
    return startOver(bound);
}

/** What the logo stays for has been opened. Going elsewhere from there is what someone wants. */
export function reached(pathname: string) {
    if (pathname === bound) bound = null;
}

/** The page is there. From here on it says itself what is wrong. */
export function arrived() {
    clearTimeout(late);
    showProblem(null);
}

const PRESSED = 'a, button, input, [role="button"], [role="switch"]';

/** A press ends the movement. It counts for what was under the finger then, or else for what has landed there. */
function finishOnPress(end: () => void) {
    let pressed: HTMLElement | null = null;
    const onDown = (e: Event) => {
        if (e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || e.altKey)) return;
        if (e instanceof PointerEvent) pressed = (e.target as Element).closest?.<HTMLElement>(PRESSED) ?? null;
        end();
    };
    const onClick = (e: MouseEvent) => {
        window.removeEventListener('click', onClick, true);
        const wanted = pressed ?? document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(PRESSED);
        if (!e.isTrusted || !wanted || wanted === (e.target as Element).closest?.(PRESSED)) return;
        e.preventDefault();
        e.stopPropagation();
        wanted.click();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('click', onClick, true);
    return () => {
        window.removeEventListener('pointerdown', onDown, true);
        window.removeEventListener('keydown', onDown, true);
        // The click comes after the press that ended it
        setTimeout(() => window.removeEventListener('click', onClick, true), 400);
    };
}

/** A page comes out of the logo. `to` is a smaller logo on that page, in whose place it goes; without it, it grows and is gone. */
export async function landFrom(getParts: () => HTMLElement[], to?: () => HTMLElement | null): Promise<void> {
    if (journeyPhase() !== 'waiting' || !layer) return;
    const mine = journey;
    arrived();
    // Only an app that was opened by itself: from a page the logo has been there long enough
    await Promise.all([stopCircling(), began === 0 && wait(Math.max(0, LEAST_MS - performance.now()))]);
    await nextPicture();
    if (mine !== journey || journeyPhase() !== 'waiting' || !layer) return;
    if (document.hidden) return resetJourney();

    set({ phase: 'landing' });
    layer.root.dataset.state = 'landing';
    stopBreathing();
    const target = to?.() ?? null;
    pulse(true, 1, target ? haloScale(target) : 1);
    const spot = target && placeOver(target.getBoundingClientRect(), layer.body.offsetWidth, { width: innerWidth, height: innerHeight });
    // What went in before belongs to a page that is gone, or is what comes out again
    flight?.clear();
    for (const a of fading) a.cancel();
    fading = [];
    flight = fly(onScreen(getParts()), middle(), 'out');
    if (target) { target.style.visibility = 'hidden'; covered = target; }
    showGround(1, 0, 260);

    let gone: Promise<unknown>;
    if (spot) gone = glide(spot, 640, 'cubic-bezier(0.3, 1.2, 0.4, 1)');
    else gone = layer.body.animate([{ transform: AT_REST, opacity: 1 }, { opacity: 1, offset: 0.3 }, { transform: isCalm() ? AT_REST : 'translate(0px, 0px) scale(2.6)', opacity: 0 }], { duration: isCalm() ? 180 : 820, easing: 'cubic-bezier(0.3, 0.5, 0.4, 1)', fill: 'forwards' }).finished.catch(() => {});

    let end = () => {};
    const pressed = new Promise<void>(resolve => { end = () => { flight?.finish(); if (mine === journey) resetJourney(); resolve(); }; });
    const stop = finishOnPress(end);
    await Promise.race([Promise.all([flight.done, gone]), pressed, wait(2000)]);
    stop();
    forgetStartOver();
    if (mine === journey) resetJourney();
}

/** Before the page is loaded anew. Its first HTML has the logo in the same place, at the start of a breath. */
export async function holdStill() {
    keepLogo();
    void stopCircling();
    stopBreathing();
    await wait(170);
}

/** Some other page has opened: it fades in where the logo was. */
export async function fadeAway() {
    if (!isUnderWay() || journeyPhase() === 'landing' || !layer) return;
    const mine = ++journey;
    arrived();
    set({ phase: 'landing' });
    layer.root.dataset.state = 'landing';
    await layer.root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }).finished.catch(() => {});
    if (mine === journey) resetJourney();
}
