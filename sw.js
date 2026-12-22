// Opens the app instantly and offline. The saved page is swapped only after every file the new
// version needs has been stored, so a half-finished update can never break the app.
const CACHE = 'solstice-dew';
const PAGE = new URL('./', self.location).href;

const refs = (text, pattern, base) => [...text.matchAll(pattern)].map((m) => new URL(m[1], base).href);

async function update() {
  const cache = await caches.open(CACHE);
  const page = await fetch(PAGE, { cache: 'no-cache' });
  if (!page.ok) throw new Error(`Update failed: ${page.status}`);
  const html = await page.clone().text();
  const files = refs(html, /(?:src|href)="(\.\/[^"]+)"/g, PAGE);
  await store(cache, files);
  // Languages and the QR code load on demand; store them too, or they would be missing offline
  for (const js of files.filter((f) => f.endsWith('.js'))) {
    const text = await (await cache.match(js)).text();
    const chunks = [...new Set(refs(text, /import\(["'](\.\/[\w.-]+\.js)["']\)/g, js))].filter((f) => !files.includes(f));
    await store(cache, chunks);
    files.push(...chunks);
  }
  for (const css of files.filter((f) => f.endsWith('.css'))) {
    const text = await (await cache.match(css)).text();
    const fonts = refs(text, /url\(["']?([^"')]+\.woff2)["']?\)/g, css);
    await store(cache, fonts);
    files.push(...fonts);
  }
  await cache.put(PAGE, page);
  const keep = new Set([PAGE, ...files]);
  for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
}

// Built files carry a content hash in their name, so a stored one never goes stale
async function store(cache, urls) {
  const missing = [];
  for (const url of urls) if (!url.includes('/assets/') || !(await cache.match(url))) missing.push(url);
  await cache.addAll(missing);
}

self.addEventListener('install', (e) => e.waitUntil(update().then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const isPage = request.mode === 'navigate';
  e.respondWith(
    caches.open(CACHE).then((c) => c.match(isPage ? PAGE : request)).then((hit) => hit ?? fetch(request))
  );
  // A failed refresh only means "still offline": the stored version stays in use
  if (isPage) e.waitUntil(update().catch(() => {}));
});
