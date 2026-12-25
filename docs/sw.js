const scope = new URL('./', self.location.href);
const PREFIX = 'yhg-iphone-' + scope.pathname + '-';
const CACHE = PREFIX + '92c57222a36aa5df';
const HOME = new URL('index.html', scope).href;
const files = ['index.html', 'manifest.webmanifest', 'install.js', 'iphone.css',
    'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const assets = new Set(files.map(file => new URL(file, scope).href));

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(files.map(file => new Request(
        new URL(file, scope), {cache:'reload'}
    )))));
});
self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        for (const name of await caches.keys()) {
            if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
        }
        await self.clients.claim();
    })());
});
self.addEventListener('fetch', event => {
    const request = event.request, url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== scope.origin) return;
    const homeNavigation = request.mode === 'navigate' &&
        (url.pathname === scope.pathname || url.pathname === new URL(HOME).pathname);
    if (homeNavigation) {
        event.respondWith((async () => {
            const cache = await caches.open(CACHE);
            // The installed page, CSS and JS must come from the same release.
            // A new worker preloads the next version while this one stays playable.
            const installed = await cache.match(HOME);
            if (installed) return installed;
            try {
                return await fetch(request);
            } catch {
                return new Response(
                    '首次进入元海高需要联网，请恢复网络后重新打开。',
                    {status:503, headers:{'Content-Type':'text/plain; charset=utf-8'}}
                );
            }
        })());
        return;
    }
    // Chat, commands, LAN requests and external feedback always go to the network.
    if (!assets.has(url.href)) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE);
        return await cache.match(request) || fetch(request);
    })());
});
