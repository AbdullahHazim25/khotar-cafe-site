/*
 * Keeps the scroll scenes' frame packs (assets/seq/), the photos, the
 * posters and the font on the device between visits (M51). The packs are
 * 1.3–3.5 MB each and most hosts let the browser forget them within
 * minutes, so a second look at the site — the owner showing it around —
 * downloaded and jumped through them again.
 *
 * Cache first: what is on the device is shown at once, and a copy is
 * fetched behind the scenes to refresh it for the next visit (the browser
 * asks the host whether the file changed; a cheap "not modified" when it
 * did not). Pages, scripts, styles and data/ are NOT kept here — they go to
 * the network as before, so prices and sold-out flags are never stale.
 *
 * Bump CACHE when the kept files change in a way the next visit must see
 * at once (a new scene pack with the same name); the old cache is dropped.
 */
var CACHE = 'khotar-assets-v1';
var KEPT = /\/assets\/(seq|img|fonts|video)\//;

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (key) {
      return key !== CACHE;
    }).map(function (key) {
      return caches.delete(key);
    }));
  }).then(function () {
    return self.clients.claim();
  }));
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET' || !KEPT.test(request.url)) return;
  event.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(request).then(function (cached) {
      var fresh = fetch(request).then(function (response) {
        if (response && response.ok) cache.put(request, response.clone());
        return response;
      });
      if (cached) {
        fresh.catch(function () { /* offline: the kept copy stands */ });
        return cached;
      }
      return fresh;
    });
  }));
});
