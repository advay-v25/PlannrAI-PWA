// PlannrAI Consolidated Service Worker
// Handles caching for offline PWA support AND Web Push notifications

// A new name throws the old store away on every phone
const CACHE_NAME = 'plannrai-offline-cache-v7';

const OFFLINE_PAGE = '/offline.html';

// Always there, also after signing out: nothing of anyone is in them
const PRECACHE_ASSETS = [
    OFFLINE_PAGE,
    '/manifest.json',
    '/icons/app-light-192.png',
    '/icons/app-light-512.png',
    '/icons/badge-96.png',
];

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll(PRECACHE_ASSETS);
        })
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    if (cacheName !== CACHE_NAME) {
                        return caches.delete(cacheName);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});

// ── What may be stored ────────────────────────────────────────────────────────

/** Pages of one person, and the ones on the way to them. */
const PRIVATE = /^\/(app|auth|onboarding|login|reset-password|set-password|api)(\/|$)/;
/** An address that lets someone in. */
const SECRETS = ['code', 'token', 'token_hash', 'access_token', 'refresh_token'];

function isPrivate(url) {
    return PRIVATE.test(url.pathname) || SECRETS.some((name) => url.searchParams.has(name));
}

/** What Next.js fetches to go to another page. From the store, that would be the page of an old version. */
function isPagePart(request, url) {
    return url.searchParams.has('_rsc') || request.headers.has('RSC') || request.headers.has('Next-Router-Prefetch');
}

/** Only a complete answer, from our own site, and not one that was sent on to another page. */
function isGood(response) {
    return response.status === 200 && response.type === 'basic' && !response.redirected;
}

/** From the network, and into the store if it may. */
async function fetchAndStore(event) {
    const response = await fetch(event.request);
    if (isGood(response)) {
        const copy = response.clone();
        event.waitUntil(
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {
                // No room: it works without
            })
        );
    }
    return response;
}

async function page(event, mayStore) {
    try {
        return await (mayStore ? fetchAndStore(event) : fetch(event.request));
    } catch {
        const stored = mayStore && (await caches.match(event.request));
        return stored || (await caches.match(OFFLINE_PAGE)) || Response.error();
    }
}

async function file(event, mayChange) {
    const stored = await caches.match(event.request);
    if (!stored) return fetchAndStore(event).catch(() => Response.error());
    // Shown at once, and the next time it is the newest
    if (mayChange) event.waitUntil(fetchAndStore(event).catch(() => undefined));
    return stored;
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);

    // Everything that is not answered here goes to the network as if there were no service worker
    if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
    if (isPagePart(request, url)) return;

    if (request.mode === 'navigate') {
        event.respondWith(page(event, !isPrivate(url)));
        return;
    }

    if (isPrivate(url) || request.headers.has('range')) return;

    // A new version gives these files new names, so what is stored is always right
    if (url.pathname.startsWith('/_next/static/')) {
        event.respondWith(file(event, false));
    } else if (!url.pathname.startsWith('/_next/') && /\.\w+$/.test(url.pathname)) {
        event.respondWith(file(event, true));
    }
});

// Someone signs out: only what is always there stays (src/lib/stored-pages.ts)
self.addEventListener('message', (event) => {
    if (event.data?.type !== 'signed-out') return;
    event.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            const stored = await cache.keys();
            await Promise.all(
                stored
                    .filter((request) => !PRECACHE_ASSETS.includes(new URL(request.url).pathname))
                    .map((request) => cache.delete(request))
            );
        })
    );
});

// ── Web Push Event Listeners ──────────────────────────────────────────────────

self.addEventListener('push', (event) => {
    let data = { title: 'PlannrAI', body: 'Time for your next block.' };

    if (event.data) {
        try {
            data = event.data.json();
        } catch {
            data.body = event.data.text();
        }
    }

    const options = {
        body: data.body,
        icon: '/icons/app-light-192.png',
        badge: '/icons/badge-96.png',
        vibrate: [100, 50, 100],
        data: {
            url: data.url || '/app',
        },
        actions: [
            { action: 'open', title: 'Open' },
            { action: 'dismiss', title: 'Dismiss' },
        ],
    };

    event.waitUntil(
        self.registration.showNotification(data.title, options)
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();

    if (event.action === 'dismiss') return;

    event.waitUntil(openPage(event.notification.data?.url));
});

/** To the page the notification is about, in the app if it is open. Never to another site. */
async function openPage(url) {
    const home = new URL('/app', self.location.origin);
    let target = home;
    try {
        target = new URL(url || '/app', self.location.origin);
    } catch {
        // Not an address
    }
    if (target.origin !== self.location.origin) target = home;

    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = clients.find((c) => /^\/app(\/|$)/.test(new URL(c.url).pathname));
    if (!existing) return self.clients.openWindow(target.href);

    await existing.focus();
    // Already there: opening it again would only lose what someone is doing
    if (new URL(existing.url).pathname === target.pathname && !target.search) return existing;
    try {
        return await existing.navigate(target.href);
    } catch {
        // A window that this service worker does not control yet stays where it is
        return existing;
    }
}
