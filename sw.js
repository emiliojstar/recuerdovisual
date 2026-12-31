const VERSION = "rv-v20";
const SHELL = ["./", "index.html", "css/app.css", "css/desktop.css", "js/app.js", "js/google.js", "js/pull.js", "js/bodas.js", "js/fichas.js", "js/mapa.js", "js/geo.js", "js/config.js", "js/desktop.js", "manifest.webmanifest"];
self.addEventListener("install", e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== "GET") return; // las llamadas a Google nunca se cachean
  e.respondWith(fetch(e.request, { cache: "no-store" }).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
