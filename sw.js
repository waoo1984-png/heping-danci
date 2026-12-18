/* 和平单词 · 离线缓存 */
var CACHE = 'peaceword-v6';
var FILES = ['./', './index.html', './style.css', './app.js', './data.js', './manifest.webmanifest',
  './icons/icon-180.png', './icons/icon-192.png',
  './img/dad.jpg', './img/mama.jpg', './img/yeye.jpg', './img/nainai.jpg', './img/laolao.jpg', './img/laoye.jpg', './img/jiani.jpg', './img/gege.jpg'];

// 安装：逐个文件用 cache:'reload' 取（绕过 GitHub Pages 10 分钟的 HTTP 缓存，避免新版本缓存里塞进旧文件）
self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(FILES.map(function (u) {
        return fetch(new Request(u, { cache: 'reload' })).then(function (res) {
          if (res && res.ok) return c.put(u, res);
        }).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) { if (k !== CACHE) return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  // 打开页面：联网优先（拿最新 index.html），断网回退缓存
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () { return caches.match('./index.html'); })
    );
    return;
  }
  // 其他静态资源：缓存优先（带 ?cb= 的请求直接走网络，方便刷新/调试）
  if (req.url.indexOf('cb=') >= 0) return;
  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () { return caches.match('./index.html'); });
    })
  );
});
