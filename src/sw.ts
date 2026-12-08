/// <reference lib="webworker" />
import { precacheAndRoute, cleanupOutdatedCaches, matchPrecache } from "workbox-precaching";
import { clientsClaim } from "workbox-core";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

// Chrome 143+ on Android can skip the fetch handler on cold start and show a
// blank page; routing every request through it opts out of that path.
self.addEventListener("install", (event: ExtendableEvent) => {
  const g = self as unknown as { URLPattern?: new (init: object) => unknown };
  const e = event as ExtendableEvent & { addRoutes?: (r: object) => Promise<void> };
  if (!e.addRoutes || !g.URLPattern) return;
  try {
    event.waitUntil(e.addRoutes({ condition: { urlPattern: new g.URLPattern({}) }, source: "fetch-event" }).catch(() => undefined));
  } catch { /* unsupported */ }
});

// App launches load the latest index.html from the network so a deploy shows
// on the next open (Android kept serving the precached shell for several
// launches). Offline or slow: fall back to the precached copy. Registered
// before precacheAndRoute so it answers navigations first.
self.addEventListener("fetch", (event: FetchEvent) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith((async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
      const res = await fetch(event.request.url, { signal: ctrl.signal, credentials: "same-origin" });
      if (res.ok) return res;
    } catch { /* offline or timed out */ } finally {
      clearTimeout(timer);
    }
    return (await matchPrecache("/index.html")) ?? Response.error();
  })());
});

// workbox precache (injected at build) + take control immediately
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST || []);
self.skipWaiting();
clientsClaim();

// Google Fonts: serve from cache (works offline), refresh in the background.
self.addEventListener("fetch", (event: FetchEvent) => {
  const host = new URL(event.request.url).hostname;
  if (event.request.method !== "GET" || (host !== "fonts.googleapis.com" && host !== "fonts.gstatic.com")) return;
  const update = caches.open("google-fonts").then(async (cache) => {
    const res = await fetch(event.request);
    if (res.ok || res.type === "opaque") await cache.put(event.request, res.clone());
    return res;
  });
  event.waitUntil(update.catch(() => undefined));
  event.respondWith(caches.match(event.request, { cacheName: "google-fonts" }).then((hit) => hit || update));
});

// ---- Web Push -------------------------------------------------------------
// A push message carries a JSON payload { title, body, url? }. Show it as a
// system notification even when the app is closed.
self.addEventListener("push", (event: PushEvent) => {
  let data: { title?: string; body?: string; url?: string; tag?: string } = {};
  try { data = event.data?.json() ?? {}; } catch { data = { body: event.data?.text() }; }
  const title = data.title || "Σιντερέλλα";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      tag: data.tag,
      icon: "/pwa-192.png",
      badge: "/pwa-192.png",
      data: { url: data.url || "/" },
    }),
  );
});

// Tapping a notification focuses an open window (or opens one) at the target URL.
self.addEventListener("notificationclick", (event: NotificationEvent) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const c of all) {
        if ("focus" in c) {
          const w = c as WindowClient;
          if (url !== "/") await w.navigate(url).catch(() => null);
          await w.focus();
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
