// Shows a page of our own when there is no connection, and does nothing else: no page or answer is ever kept here,
// because those are somebody's own. Change the number when offline.html changes. "mine-1" is what that page offers to log;
// src/components/waiting.tsx fills it and empties it when somebody signs out.
const KEPT = "offline-2", MINE = "mine-1";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(KEPT).then((c) => c.add(new Request("/offline.html", { cache: "reload" }))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== KEPT && key !== MINE) await caches.delete(key);
    // The page is asked for while this script wakes up, so opening a page takes no longer than without it.
    await self.registration.navigationPreload?.enable();
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith((async () => {
    try {
      return (await e.preloadResponse) ?? (await fetch(e.request));
    } catch {
      return (await caches.match("/offline.html")) ?? Response.error();
    }
  })());
});
