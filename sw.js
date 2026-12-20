// Service Worker：前台 stale-while-revalidate（秒開＋離線），後台網路優先（一定拿到最新版）。
// 只處理同網域 GET，Firebase / Anthropic / Google 等外部連線不碰。
const CACHE = 'novel-reader-shell-v5';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', e => e.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));

const isAdmin = path => {
  try {
    return /^admin(?![a-z0-9])/i.test(decodeURIComponent(path.replace(/\/+$/, '').split('/').pop()));
  } catch { return false; }
};

const notifyUpdated = async () =>
  (await self.clients.matchAll({ type: 'window' }))
    .forEach(c => c.postMessage({ type: 'nr-updated' }));

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req)) || Response.error();
  }
}

async function staleWhileRevalidate(e) {
  const req = e.request;
  const cache = await caches.open(CACHE);
  const cached = await cache.match(req, { ignoreSearch: true });
  const isPage = req.mode === 'navigate' || /(\.html|\/)$/.test(new URL(req.url).pathname);

  const refresh = fetch(req, { cache: 'no-cache' })
    .then(async res => {
      if (!res.ok) return res;
      // 只有頁面才需要比對內容，圖片等檔案不必讀成文字
      const changed = cached && isPage &&
        (await cached.clone().text()) !== (await res.clone().text());
      await cache.put(req, res.clone());
      if (changed) notifyUpdated();
      return res;
    })
    .catch(() => null);

  if (cached) { e.waitUntil(refresh); return cached; }
  return (await refresh) || (await cache.match('./')) || Response.error();
}

self.addEventListener('fetch', e => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(isAdmin(url.pathname) ? networkFirst(request) : staleWhileRevalidate(e));
});
