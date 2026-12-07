// Offline support: network-first for the app shell so updates show up right away,
// falling back to the cached copy when offline.
const CACHE = 'bonfire-v6';
const SHELL = ['./', 'index.html', 'css/styles.css', 'js/app.js', 'js/ui.js', 'js/status.js', 'js/render.js', 'js/alternates.js', 'js/alternates-ui.js', 'js/diff.js', 'js/versions.js', 'js/history-ui.js', 'js/theory.js', 'js/guitar.js', 'js/diagram-ui.js', 'js/export-ui.js', 'js/export-model.js', 'js/export-docx.js', 'js/export-pdf.js', 'js/setlist-model.js', 'js/setlists.js', 'js/stage.js', 'js/db.js', 'js/chords.js', 'js/recorder.js', 'assets/icon.svg', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return res;
      })
      .catch(() => caches.match(request).then((r) => r || caches.match('index.html'))),
  );
});
