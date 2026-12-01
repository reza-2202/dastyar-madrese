const CACHE = 'dastyar-shell-v55-20261201-quota-speed';const BASE = '/dastyar-madrese/';
const SHELL = [
  BASE,
  BASE + 'index.html',
  BASE + 'manifest.webmanifest',
  BASE + 'icon-192.png',
  BASE + 'icon-512.png',
  BASE + 'apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (u) {
        return c.add(u).catch(function () {});
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k.indexOf('dastyar-shell-') === 0 && k !== CACHE; }).map(function (k) {
          return caches.delete(k);
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function openSharedInboxDB() {
  return new Promise(function(resolve, reject) {
    var req = indexedDB.open('dastyar_shared_inbox_pending', 1);
    req.onupgradeneeded = function() {
      var db = req.result;
      if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
    };
    req.onsuccess = function() { resolve(req.result); };
    req.onerror = function() { reject(req.error || new Error('IndexedDB unavailable')); };
  });
}
async function handleSharedInboxPost(request) {
  var form = await request.formData();
  var files = form.getAll('files').filter(function(x) { return x instanceof File && x.size > 0; });
  if (!files.length) files = form.getAll('file').filter(function(x) { return x instanceof File && x.size > 0; });
  var db = await openSharedInboxDB();
  try {
    if (files.length) {
      await new Promise(function(resolve, reject) {
        var tx = db.transaction('items', 'readwrite');
        var store = tx.objectStore('items');
        files.forEach(function(file) {
          store.put({
            id: 'share-' + Date.now() + '-' + Math.random().toString(36).slice(2),
            file: file,
            title: String(form.get('title') || '').slice(0, 240),
            text: String(form.get('text') || '').slice(0, 1000),
            url: String(form.get('url') || '').slice(0, 2000),
            receivedAt: new Date().toISOString()
          });
        });
        tx.oncomplete = resolve;
        tx.onerror = function() { reject(tx.error || new Error('Shared file storage failed')); };
        tx.onabort = function() { reject(tx.error || new Error('Shared file storage aborted')); };
      });
    }
  } finally {
    db.close();
  }
  return Response.redirect(new URL(BASE + '?shared=1', self.location.origin).href, 303);
}

self.addEventListener('fetch', function (e) {
  var shareUrl = new URL(e.request.url);
  if (e.request.method === 'POST' && shareUrl.origin === self.location.origin &&
      shareUrl.pathname === BASE && shareUrl.searchParams.has('share-target')) {
    e.respondWith(handleSharedInboxPost(e.request).catch(function(err) {
      console.error('Share target receive failed', err);
      return Response.redirect(new URL(BASE + '?shared=error', self.location.origin).href, 303);
    }));
    return;
  }
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf(BASE) !== 0) return;

  // Serve the cached app shell immediately; refresh it in the background.
  // This prevents every icon launch from waiting on a network round trip.
  if (e.request.mode === 'navigate') {
    var shellKey = BASE + 'index.html';
    var cachedShell = caches.match(shellKey).then(function (cached) {
      return cached || caches.match(BASE);
    });
    var refreshKey = new Request(new URL('__sw_refresh_timestamp__', self.location.origin + BASE).href);
    var networkUpdate = caches.open(CACHE).then(async function (cache) {
      var stamp = await cache.match(refreshKey);
      var lastRefresh = stamp ? Number(await stamp.text()) : 0;
      // Check for a new app shell at most once every five minutes.
      if (Date.now() - lastRefresh < 300000 && await cache.match(shellKey)) return null;
      var controller = new AbortController();
      var timeout = setTimeout(function () { controller.abort(); }, 7000);
      try {
        var response = await fetch(e.request, { signal: controller.signal, cache: 'default' });
        if (response && response.ok) {
          await cache.put(shellKey, response.clone());
          await cache.put(refreshKey, new Response(String(Date.now())));
        }
        return response;
      } finally {
        clearTimeout(timeout);
      }
    });

    // Keep the service worker alive for the background refresh, but never
    // make a cached launch wait for that refresh.
    e.waitUntil(cachedShell.then(function (cached) {
      if (!cached) return;
      return networkUpdate.then(function () {}).catch(function () {});
    }));

    e.respondWith(cachedShell.then(function (cached) {
      if (cached) return cached;
      return networkUpdate.catch(function () {
        return caches.match(shellKey).then(function (fallback) {
          if (fallback) return fallback;
          return new Response('<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>دستیار مدرسه</title><body style="font-family:tahoma;text-align:center;padding:24px">اتصال صفحه برقرار نشد. لطفاً اتصال اینترنت را بررسی و دوباره تلاش کنید.</body></html>', {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
          });
        });
      });
    }));
    return;
  }

  // Cache-first static assets: do not contact GitHub Pages again on each
  // icon/panel open. Bump CACHE on every release to refresh these assets.
  e.respondWith(caches.match(e.request).then(function (cached) {
    if (cached) return cached;
    return fetch(e.request).then(function (response) {
      if (response && response.ok) {
        var copy = response.clone();
        caches.open(CACHE).then(function (cache) {
          cache.put(e.request, copy);
        }).catch(function () {});
      }
      return response;
    }).catch(function () {
      return caches.match(BASE + 'index.html');
    });
  }));
});