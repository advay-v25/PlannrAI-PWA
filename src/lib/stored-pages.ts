import { forgetBriefing } from './kept-briefing';

/** Empties what the service worker keeps for offline (public/sw.js). For whoever signs out. */
export function clearStoredPages() {
    forgetBriefing();
    const worker = typeof navigator === 'undefined' ? null : navigator.serviceWorker?.controller;
    // The worker lives on while this page goes away
    if (worker) worker.postMessage({ type: 'signed-out' });
}
