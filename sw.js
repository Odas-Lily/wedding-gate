/* Invite Gate service worker — offline app shell.
   Caches the page + libraries so the app opens on the wedding day even if
   venue internet is down. Firebase realtime traffic is never intercepted.
   Bump CACHE to force an update. */
const CACHE = "gate-v6";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js",
  "https://www.gstatic.com/firebasejs/10.12.5/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.12.5/firebase-database-compat.js"
];
// Venue wifi with no internet doesn't fail, it just hangs. Never wait longer than this.
const NAV_TIMEOUT_MS = 3000;

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u))))
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function cachedPage() {
  return caches.match("./index.html").then((r) => r || caches.match("./"));
}

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  // never intercept live database traffic
  if (u.hostname.includes("firebasedatabase.app") ||
      u.hostname.includes("firebaseio.com") ||
      u.hostname.includes("googleapis.com")) return;

  // Page loads: try the network for a fresh copy, but fall back to the saved
  // app after NAV_TIMEOUT_MS (or immediately on a hard failure). The fresh copy
  // still lands in the cache in the background for next time.
  if (e.request.mode === "navigate") {
    e.respondWith(new Promise((resolve) => {
      let settled = false;
      const useCache = () => {
        if (settled) return;
        cachedPage().then((r) => {
          if (r) { settled = true; resolve(r); }
        });
      };
      const timer = setTimeout(useCache, NAV_TIMEOUT_MS);
      fetch(e.request)
        .then((r) => {
          if (r && r.ok) {
            const cp = r.clone();
            caches.open(CACHE).then((c) => c.put("./index.html", cp));
          }
          if (!settled) { settled = true; clearTimeout(timer); resolve(r); }
        })
        .catch(() => {
          clearTimeout(timer);
          cachedPage().then((r) => {
            if (!settled) { settled = true; resolve(r || Response.error()); }
          });
        });
    }));
    return;
  }

  // everything else: cache first, then network (and cache it)
  e.respondWith(
    caches.match(e.request).then(
      (hit) =>
        hit ||
        fetch(e.request).then((r) => {
          const cp = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, cp));
          return r;
        })
    )
  );
});
