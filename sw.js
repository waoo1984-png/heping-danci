/* 和平单词 · 离线缓存 */
var CACHE = 'peaceword-v3';
var FILES = ['./', './index.html', './style.css', './app.js', './data.js', './manifest.webmanifest',
  './icons/icon-180.png', './icons/icon-192.png',
  './img/dad.jpg', './img/mama.jpg', './img/yeye.jpg', './img/nainai.jpg', './img/laolao.jpg', './img/laoye.jpg', './img/jiani.jpg', './img/gege.jpg'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) { if (k !== CACHE) return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then(function (hit) {
      if (hit) return hit;
      return fetch(e.request).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
        return res;
      }).catch(function () { return caches.match('./index.html'); });
    })
  );
});
