// 離線可用。VERSION 由 `node test/stamp.mjs --write` 依檔案內容產生；沒更新的話，用過的手機會一直看到舊版。
const VERSION = '024b03410c79';
const SHELL = ['./', 'app.js', 'core.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
const PREFIX = 'photo-board-'; // 同網域還有別的專案頁，只清自己的快取

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(PREFIX + VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== PREFIX + VERSION).map((k) => caches.delete(k)))));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(PREFIX + VERSION)
    .then((c) => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }))
    .then((hit) => hit || fetch(e.request)));
});
