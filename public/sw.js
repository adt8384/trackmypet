/* Offline shell for the installed app (server deployments). API calls always go to the network. */
const CACHE = "tmp-shell-v10";
const SHELL = ["./", "index.html", "styles.css", "js/app.js", "js/platform.js", "js/print.js", "js/resources.js", "vendor/qrcode.js", "vendor/jspdf.umd.min.js", "icon.svg", "manifest.webmanifest"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.pathname.startsWith("/api/") || u.pathname.startsWith("/t/") || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then((r) => r || caches.match("index.html"))));
});

/* Push alerts: lost pets nearby, sightings, photo matches, messages. */
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: "TrackMyPet", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "TrackMyPet", {
    body: d.body || "", icon: "icon-192.png", badge: "icon-192.png", tag: d.hash || "alerts", renotify: true, data: { hash: d.hash || "alerts" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = self.registration.scope + "#" + ((e.notification.data && e.notification.data.hash) || "alerts");
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
    for (const w of wins) if ("focus" in w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
