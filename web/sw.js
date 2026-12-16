// Offline support: app shell is cached; news data is network-first so the
// daily 03:00 GMT refresh shows up as soon as the user is online.
const CACHE = "gundem-v1";
const SHELL = [
  "./", "index.html", "css/styles.css", "js/compat.js", "js/config.js", "js/i18n.js",
  "js/comments.js", "js/gifs.js", "js/app.js", "manifest.webmanifest", "icons/icon.svg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // APIs go straight to network

  const networkFirst = url.pathname.includes("/data/") || e.request.mode === "navigate";
  if (networkFirst) {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
          return res;
        })
        .catch(() => caches.match(e.request))
    );
  } else {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
  }
});
