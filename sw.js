// 離線功能：把 App 本身與圖示、版面樣式存在手機裡，沒網路也能開啟。
// 傷患資料不經過這裡：一律由 App 存在手機、連線後上傳 Google 試算表。
const CACHE = 'ems-app-e60248dac6';
const SHELL = ['./', './index.html', './config.js', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];
const CDN_SCRIPTS = ['https://cdn.tailwindcss.com', 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css'];               // 以 <script>／<link> 載入
const CDN_FONTS = ['https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/webfonts/fa-solid-900.woff2',     // 圖示字型需以 CORS 取得
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/webfonts/fa-brands-400.woff2'];
const CDN_HOSTS = ['cdn.tailwindcss.com', 'cdnjs.cloudflare.com'];
const NETWORK_TIMEOUT_MS = 3500;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
    // 外部資源盡量先存；失敗不影響安裝（下次連線開啟時會再補）
    await Promise.allSettled([
      ...CDN_SCRIPTS.map(u => fetch(u, { mode: 'no-cors' }).then(r => cache.put(u, r))),
      ...CDN_FONTS.map(u => fetch(u, { mode: 'cors' }).then(r => { if (r.ok) return cache.put(u, r); }))
    ]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('ems-app-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;   // 呼叫後端（POST）一律直接連網，不快取
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(event, req, url));
  } else if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(req));
  }
});

/** App 本身：有網路就拿最新版（同時更新手機裡的備份），沒網路或太慢就用手機裡的版本。 */
async function networkFirst(event, req, url) {
  const isPage = req.mode === 'navigate';
  const key = isPage ? new URL('./index.html', self.registration.scope).href : url.origin + url.pathname;
  const cachePromise = caches.open(CACHE);
  const network = fetch(isPage ? key : req, { cache: 'no-cache' });
  // 背景更新手機裡的備份（在回應頁面前就登記，避免事件結束後無法再延長）
  event.waitUntil(network.then(async res => {
    if (res && res.ok && res.type === 'basic' && !res.redirected) {
      const copy = res.clone();
      const cache = await cachePromise;
      await cache.put(key, copy);
    }
  }).catch(() => {}));
  const timeout = new Promise(resolve => setTimeout(resolve, NETWORK_TIMEOUT_MS, null));
  try {
    const res = await Promise.race([network, timeout]);
    if (res && res.ok) return res;
  } catch (e) {
    // 沒網路：改用手機裡的版本
  }
  const cached = await (await cachePromise).match(key, { ignoreSearch: true });
  if (cached) return cached;
  return network;   // 手機裡也沒有：等網路的結果（可能失敗）
}

/** 版面樣式與圖示字型：手機裡有就直接用，沒有才上網抓並存起來。 */
async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(req, { ignoreVary: true });
  if (cached) return cached;
  const res = await fetch(req);
  if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
  return res;
}
