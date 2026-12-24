// A failed full navigation to /search can still open the public offline reader.
// No authenticated HTML, API response, account or other route is cached.
const cacheName = "aura-offline-reader-v1";
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((c) => c.addAll(["/magic-offline.html", "/magic-index.js"])));
});
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.mode === "navigate" && url.pathname === "/search") {
    event.respondWith(fetch(event.request).catch(() => caches.match("/magic-offline.html")));
  } else if (url.pathname === "/magic-index.js") {
    event.respondWith(fetch(event.request).catch(() => caches.match("/magic-index.js")));
  }
});
