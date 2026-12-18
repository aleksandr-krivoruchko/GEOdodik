// Офлайн-режим: спершу мережа (щоб оновлення підтягувались), а без інтернету — збережена копія.
// Якщо мережа не відповідає довше за NETWORK_TIMEOUT, показуємо збережену копію одразу,
// а свіжа відповідь, коли надійде, оновить кеш для наступного разу.
const CACHE = 'geododik-v2';
const NETWORK_TIMEOUT = 3500; // мс
const FILES = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'questions.json',
  'manifest.webmanifest',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function fromCache(req) {
  return caches.match(req, { ignoreSearch: true }).then((hit) =>
    hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined),
  );
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;

  const network = fetch(req).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  });
  e.waitUntil(network.catch(() => {})); // дати кешу оновитися, навіть якщо відповіли з кешу

  e.respondWith(new Promise((resolve) => {
    let done = false;
    const answer = (res) => { if (!done) { done = true; resolve(res); } };

    const timer = setTimeout(() => {
      fromCache(req).then((hit) => { if (hit) answer(hit); });
    }, NETWORK_TIMEOUT);

    network
      .then((res) => { clearTimeout(timer); answer(res); })
      .catch(() => {
        clearTimeout(timer);
        fromCache(req).then((hit) => answer(hit || Response.error()));
      });
  }));
});
