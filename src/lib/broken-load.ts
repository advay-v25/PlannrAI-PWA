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

const CORE = 'position:absolute;border-radius:50%;';
/** The logo as in `globals.css`, which may not be there. `size` is a length of CSS. */
export const plainLogo = (size: string) => `<div aria-hidden="true" style="position:relative;width:${size};height:${size}"><div style="${CORE}inset:-114%;background:radial-gradient(circle closest-side,rgba(139,92,246,.6) 28%,rgba(88,28,135,.28) 48%,rgba(88,28,135,.1) 68%,transparent)"></div><div style="${CORE}inset:0;background:radial-gradient(circle at 40% 38%,#7c3aed,#4c1d95 52%,#2e1065);box-shadow:inset 0 0 14px rgba(255,255,255,.28)"></div><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:28%;top:28%;width:44%;height:44%"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4M22 5h-4"/><circle cx="4" cy="20" r="1.7"/></svg></div>`;

const ACTION = 'min-height:44px;padding:0 20px;box-sizing:border-box;border-radius:22px;border:1px solid #ffffff33;font:600 15px system-ui,sans-serif;color:#fff;display:inline-flex;align-items:center;text-decoration:none;cursor:pointer;';
/** The whole window. Nothing of the app is in it, not even its styles, so that it cannot break as well. */
export const PLAIN = 'position:fixed;inset:0;z-index:9999;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;padding:24px;box-sizing:border-box;background:#050508;color:#fff;font-family:system-ui,sans-serif;text-align:center';
export const PLAIN_MESSAGE = `${plainLogo('80px')}<h1 style="position:relative;margin:0;font-size:20px;font-weight:600">Something went wrong.</h1><div style="position:relative;display:flex;flex-wrap:wrap;justify-content:center;gap:12px"><button type="button" onclick="location.reload()" style="${ACTION}background:#7c3aed">Try again</button><a href="/app" style="${ACTION}">Go to Home</a></div>`;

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
var m=d.createElement('div');m.setAttribute('role','alert');m.style.cssText=${JSON.stringify(PLAIN)};m.innerHTML=${JSON.stringify(PLAIN_MESSAGE).replace(/<\//g, '<\\/')};d.documentElement.appendChild(m)}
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
