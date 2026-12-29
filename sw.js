// App shell: network first so updates show at once, cache as offline fallback.
// Vendor files and fonts never change under the same URL, so cache first.
const CACHE = 'margin-1';
const SHELL = ['./', 'css/app.css', 'js/theme.js', 'js/app.js', 'js/db.js', 'js/github.js', 'js/library.js', 'js/notesdoc.js',
  'js/textlayout.js', 'js/pdfdoc.js', 'js/viewer.js', 'js/marks.js', 'js/reader.js', 'js/entries.js', 'js/booksheet.js',
  'js/exporter.js', 'js/notesview.js', 'js/shelf.js', 'js/spine.js', 'js/spinephoto.js', 'js/settings.js', 'js/readers.js', 'js/ui.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon.svg', 'icons/logo.svg',
  'vendor/fonts/belleza.woff2', 'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs', 'vendor/pdfjs/wasm/openjpeg.wasm',
  'vendor/pdfjs/wasm/jbig2.wasm', 'vendor/pdfjs/wasm/qcms_bg.wasm'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('margin-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function keep(req, res) {
  if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
  return res;
}

async function cacheFirst(req) {
  return (await caches.match(req)) ?? keep(req, await fetch(req));
}

async function networkFirst(req) {
  const cached = await caches.match(req, { ignoreSearch: true });
  const fresh = fetch(req, { cache: 'no-cache' }).then((res) => keep(req, res));
  if (!cached) return fresh;
  fresh.catch(() => {});
  const slow = new Promise((resolve) => setTimeout(resolve, 2500, cached));
  return Promise.race([fresh, slow]).catch(() => cached);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) e.respondWith(cacheFirst(e.request));
  else if (url.origin === location.origin && url.href.startsWith(self.registration.scope)) {
    e.respondWith(url.pathname.includes('/vendor/') ? cacheFirst(e.request) : networkFirst(e.request));
  }
});
