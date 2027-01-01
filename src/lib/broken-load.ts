/**
 * What the app does when one of its files, or a page's answer, did not arrive. One small failure is remembered by the
 * browser and by React, and comes out much later, although everything is fine again by then. Loading the page anew
 * forgets it. That happens by itself, once: if it breaks again soon after, the person is told.
 *
 * `global-error.tsx` uses this too, so nothing of the app may be imported here.
 */
const TRIED = 'plannrai-started-over';
const LAST = 'plannrai-last-error';
const FROM_LOGO = 'plannrai-from-logo';
/** Broken again within this time, it is not something that passes. */
const AGAIN_MS = 30_000;
/** A file can also hang for minutes before it fails. So a page that was just loaded anew is not loaded anew again this early. */
const HANGS_MS = 300_000;
/** `t` is when it was tried, `n` is now, `p` how long this page has been open. Also written into the first HTML. */
const TOO_SOON = (t: number, n: number, p: number, again: number, hangs: number) => n - t < again || (n - p - t < again && p < hangs);

declare global { interface Window { __missed?: number } }

/** The colours of what is drawn without `globals.css`, for each mode: the page, its text, its lines and the logo. */
export const PLAIN_LOOK = {
    dark: '--ground:#050508;--ink:#fff;--line:#ffffff33;--mark:#b7a1f4;--mark-block:#5b86ee;--glow:.34',
    light: '--ground:#faf8f6;--ink:#171717;--line:#00000026;--mark:#7559b8;--mark-block:#27489a;--glow:.16',
};
/** The logo as in `globals.css`, which may not be there. `size` is a length of CSS. It needs a `PLAIN_LOOK` around it. */
export const plainLogo = (size: string) => `<div aria-hidden="true" style="position:relative;width:${size};height:${size}"><div style="position:absolute;border-radius:50%;inset:-114%;opacity:var(--glow);background:radial-gradient(circle closest-side,rgb(139,92,246),rgba(139,92,246,.44) 45%,rgba(139,92,246,.14) 72%,transparent)"></div><svg viewBox="0 0 286 330" style="position:absolute;left:15.33%;top:10%;height:80%"><g style="fill:var(--mark)"><rect width="108" height="330" rx="36"/><rect x="122" width="112" height="80" rx="30"/><rect x="122" y="160" width="112" height="80" rx="30"/></g><rect x="186" y="48" width="100" height="144" rx="36" style="fill:var(--mark-block)"/></svg></div>`;

const ACTION = 'min-height:44px;padding:0 20px;box-sizing:border-box;border-radius:22px;border:1px solid var(--line);font:600 15px system-ui,sans-serif;color:var(--ink);display:inline-flex;align-items:center;text-decoration:none;cursor:pointer;';
/** The whole window. Nothing of the app is in it, not even its styles, so that it cannot break as well. */
export const PLAIN = 'position:fixed;inset:0;z-index:9999;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;padding:24px;box-sizing:border-box;background:var(--ground);color:var(--ink);font-family:system-ui,sans-serif;text-align:center';
export const PLAIN_MESSAGE = `${plainLogo('80px')}<h1 style="position:relative;margin:0;font-size:20px;font-weight:600">Something went wrong.</h1><div style="position:relative;display:flex;flex-wrap:wrap;justify-content:center;gap:12px"><button type="button" onclick="location.reload()" style="${ACTION}color:#fff;background:#7c3aed">Try again</button><a href="/app" style="${ACTION}">Go to Home</a></div>`;

/**
 * In the first HTML, before any file is asked for. It counts what of the app could not be loaded. A script of this HTML
 * itself is waited for without end if it failed, so then the page is loaded anew, once, and after that it says so. And it
 * shows the logo at once if the page before this one left with it on the screen (`keepLogo`). Home does that anyway.
 *
 * React puts the styles and most scripts above this one, and the browser runs it only when the styles are there or have
 * failed. So by then something may be missing that no event tells about any more: styles without a sheet are asked for
 * once more, and at the end every script has to have handed in its part (`webpackChunk_N_E`).
 */
export const EARLY = `(function(){var w=window,d=document,s,logo=0,over=0;w.__missed=0;
try{s=sessionStorage;logo=Date.now()-(+s.getItem('${FROM_LOGO}')||0)<2e4;s.removeItem('${FROM_LOGO}');if(logo)d.documentElement.classList.add('from-logo')}catch(e){}
function stuck(){if(over)return;over=1;
try{var n=Date.now();if(navigator.onLine!==false&&!((${TOO_SOON})(+s.getItem('${TRIED}')||0,n,performance.now(),${AGAIN_MS},${HANGS_MS}))){s.setItem('${TRIED}',n);if(logo)s.setItem('${FROM_LOGO}',n);location.reload();return}}catch(e){}
var m=d.createElement('div');m.setAttribute('role','alert');m.style.cssText=${JSON.stringify(PLAIN)}+';'+(/(^| )dark( |$)/.test(d.documentElement.className)?${JSON.stringify(PLAIN_LOOK.dark)}:${JSON.stringify(PLAIN_LOOK.light)});m.innerHTML=${JSON.stringify(PLAIN_MESSAGE).replace(/<\//g, '<\\/')};d.documentElement.appendChild(m)}
var asked={};function dress(l){if(l.rel!=='stylesheet')return;if(asked[l.href])return stuck();asked[l.href]=1;l.after(l.cloneNode())}
function each(q,f){Array.prototype.forEach.call(d.querySelectorAll(q),f)}
each('link[rel=stylesheet][href*="/_next/static/"]',function(l){if(!l.sheet){w.__missed++;dress(l)}});
addEventListener('error',function(e){var t=e.target;if(t&&t!==w&&/\\/_next\\/static\\//.test(t.src||t.href||'')){w.__missed++;if(t.tagName==='SCRIPT'&&!t.hasAttribute('data-webpack'))stuck();if(t.tagName==='LINK')dress(t)}},true);
addEventListener('load',function(){var n={};each('script[src*="/_next/static/chunks/"]',function(t){if(!t.noModule&&!t.hasAttribute('data-webpack')&&/-[0-9a-f]{16}\\.js/.test(t.src)&&!/\\/webpack-/.test(t.src))n[t.src]=1});
if(Object.keys(n).length>(w.webpackChunk_N_E||[]).length){w.__missed++;stuck()}})})()`;

/** Something of the app did not load since this page was opened. What was fetched ahead cannot be trusted then. */
export const hasMissed = () => !!window.__missed;

/** A file or an answer that did not arrive whole, and not a mistake in a page. */
export const isLoadingError = (error: unknown) => {
    const { name = '', message = '' } = (error ?? {}) as Partial<Error>;
    return name === 'ChunkLoadError' || /Loading (CSS )?chunk .+ failed|^Connection closed|Failed to fetch|NetworkError|^Load failed|error loading dynamically imported module|Importing a module script failed/i.test(message);
};

/** For the next page: the logo is on the screen. */
export function keepLogo() {
    try { sessionStorage.setItem(FROM_LOGO, String(Date.now())); } catch { /* storage is blocked: the page just appears */ }
}

/** The page the logo on the screen stays for, or null without a logo. Told by `logo-journey.ts`. */
let logoWay: string | null = null;
export const setLogoWay = (to: string | null) => { logoWay = to; };

/** Whether a page that broke is loaded anew by itself: the logo still hides it, or it was only a file that did not come. */
export const isWorthAnother = (error: unknown) => (logoWay !== null || isLoadingError(error)) && mayStartOver();

/** The same page anew, or the one the logo stays for. */
export function startPageOver() {
    if (logoWay !== null) keepLogo();
    return startOver(logoWay ?? location.pathname);
}

let isLeaving = false;
/** "Back" brought this page out of the browser's memory, so it was not left after all. */
export const stayHere = () => { isLeaving = false; };

/** Whether loading anew may help: not tried just now, and there is a connection. */
export function mayStartOver(): boolean {
    if (isLeaving) return true;
    try {
        return navigator.onLine !== false && !TOO_SOON(Number(sessionStorage.getItem(TRIED) ?? 0), Date.now(), performance.now(), AGAIN_MS, HANGS_MS);
    } catch { return false; }
}

/** Loads a page anew, once. False if that was tried a moment ago, or if it could not be remembered: it must never go round. */
export function startOver(to: string): boolean {
    if (isLeaving) return true;
    if (!mayStartOver()) return false;
    try { sessionStorage.setItem(TRIED, String(Date.now())); } catch { return false; }
    isLeaving = true;
    if (location.pathname === to) location.reload();
    else location.assign(to);
    return true;
}

/** Everything has arrived. */
export function forgetStartOver() {
    try { sessionStorage.removeItem(TRIED); } catch { /* storage is blocked */ }
}

/** So that next time it can be told what it was. Nothing about the person: no address with a question in it. */
export function noteError(error: unknown) {
    const { name = 'Error', message = String(error) } = (error ?? {}) as Partial<Error>;
    console.error(`[Page] It broke: ${name}: ${message}`, error);
    try {
        sessionStorage.setItem(LAST, JSON.stringify({ name, message: message.slice(0, 300), address: location.pathname, time: new Date().toISOString() }));
    } catch { /* storage is blocked */ }
}
