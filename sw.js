const CACHE = 'dastyar-shell-v173-20270101-remove-global-word-panel';
const STUDENT_PHOTO_CACHE = 'dastyar-student-photos-v1';
const SUPABASE_ORIGIN = 'https://ulaxykeiusmihfvuxnxy.supabase.co';
const BASE = '/dastyar-madrese/';
const SHELL = [
  BASE + 'index.html',
  BASE + 'manager-first-device-hydration.js',
  BASE + 'student-details-excel-export.js',
  BASE + 'parents.html',
  BASE + 'manifest.webmanifest',
  BASE + 'icon-192.png',
  BASE + 'icon-512.png',
  BASE + 'apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // Download the new shell directly from the network, bypassing the browser HTTP cache.
      // A new worker must not activate unless the canonical app shell is safely cached.
      return Promise.all(SHELL.map(function (url) {
        return fetch(url, { cache: 'reload' }).then(function (response) {
          if (!response || !response.ok) throw new Error('Shell resource fetch failed: ' + url);
          return cache.put(url, response);
        }).catch(function (error) {
          if (url === BASE + 'index.html') throw error;
          console.warn('[PWA] optional shell resource was not precached', url, error);
        });
      })).then(function () {
        return cache.match(BASE + 'index.html');
      }).then(function (appShell) {
        if (!appShell) throw new Error('Canonical app shell was not cached; keeping the previous worker active.');
        return self.skipWaiting();
      });
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      // Never delete caches owned by another app on the same origin.
      return Promise.all(
        keys.filter(function (key) {
          return key.indexOf('dastyar-shell-') === 0 && key !== CACHE;
        }).map(function (key) {
          return caches.delete(key);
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

function studentPhotoCacheKeyFromPath(photoPath) {
  var path = String(photoPath || '');
  if (path.indexOf('students/') !== 0 || path.indexOf('..') >= 0 || path.indexOf(String.fromCharCode(92)) >= 0) return null;
  var keyUrl = new URL(BASE + '__student_photo_cache__/', self.location.origin);
  keyUrl.searchParams.set('path', path);
  return new Request(keyUrl.href, { method: 'GET' });
}
function studentPhotoCacheKeyFromRequest(url) {
  if (!url || url.origin !== SUPABASE_ORIGIN) return null;
  var prefix = '/storage/v1/object/sign/student-photos/';
  var at = url.pathname.indexOf(prefix);
  if (at < 0) return null;
  var path;
  try { path = decodeURIComponent(url.pathname.slice(at + prefix.length)); } catch (e) { return null; }
  return studentPhotoCacheKeyFromPath(path);
}
self.addEventListener('message', function(event) {
  var data = event.data || {};
  if (data.type !== 'DASTYAR_PURGE_STUDENT_PHOTO') return;
  var key = studentPhotoCacheKeyFromPath(data.photoPath);
  if (!key) return;
  event.waitUntil(caches.open(STUDENT_PHOTO_CACHE).then(function(cache) { return cache.delete(key); }));
});

function cacheSuccessfulResponse(cache, request, response) {
  if (!response || !response.ok || response.type === 'opaque') return Promise.resolve();
  return cache.put(request, response.clone()).catch(function () {});
}

self.addEventListener('fetch', function (event) {
  var requestUrl = new URL(event.request.url);

  // Cache student photo binaries by their immutable Storage object path, not by
  // the 24-hour signed URL. A renewed token for the same photo therefore reuses
  // the local binary on every screen and remains available offline.
  if (event.request.method === 'GET') {
    var studentPhotoKey = studentPhotoCacheKeyFromRequest(requestUrl);
    if (studentPhotoKey) {
      event.respondWith((async function() {
        var photoCache = await caches.open(STUDENT_PHOTO_CACHE);
        var cachedPhoto = await photoCache.match(studentPhotoKey);
        if (cachedPhoto) return cachedPhoto;
        var networkPhoto = await fetch(event.request);
        if (networkPhoto && (networkPhoto.ok || networkPhoto.type === 'opaque')) {
          await photoCache.put(studentPhotoKey, networkPhoto.clone()).catch(function(error) {
            console.warn('[PWA] student photo local cache write deferred', error);
          });
        }
        return networkPhoto;
      })());
      return;
    }
  }

  // Preserve the Android/Web Share Target path exactly as a local IndexedDB handoff.
  if (event.request.method === 'POST' &&
      requestUrl.origin === self.location.origin &&
      requestUrl.pathname === BASE &&
      requestUrl.searchParams.has('share-target')) {
    event.respondWith(handleSharedInboxPost(event.request).catch(function(err) {
      console.error('Share target receive failed', err);
      return Response.redirect(new URL(BASE + '?shared=error', self.location.origin).href, 303);
    }));
    return;
  }

  if (event.request.method !== 'GET' ||
      requestUrl.origin !== self.location.origin ||
      requestUrl.pathname.indexOf(BASE) !== 0) return;

  event.respondWith((async function () {
    var cache = await caches.open(CACHE);

    // The main app shell remains cache-first for instant/offline startup.
    // The parent portal is network-first so a recently deployed login/import fix
    // cannot be hidden behind an older cached parents.html. Offline use still
    // falls back to the last successfully cached copy.
    if (event.request.mode === 'navigate') {
      var isAppShell = requestUrl.pathname === BASE || requestUrl.pathname === BASE + 'index.html';
      var isParentPortal = requestUrl.pathname === BASE + 'parents.html';
      var pageKey = isAppShell ? BASE + 'index.html' : event.request;

      // The app shell is cache-first: a warm device can show the login page
      // without waiting for GitHub Pages or any other network response.
      // Refresh the cached shell in the background for the next launch.
      if (isAppShell) {
        var cachedAppShell = await cache.match(pageKey) || await cache.match(BASE);
        if (cachedAppShell) {
          event.waitUntil(
            fetch(event.request, { cache: 'no-store' })
              .then(function (freshPage) {
                if (freshPage && freshPage.ok) return cacheSuccessfulResponse(cache, pageKey, freshPage);
              })
              .catch(function (error) {
                console.warn('[PWA] app shell background refresh deferred; cached startup remains available', error);
              })
          );
          return cachedAppShell;
        }
        // First launch on a device with no cached shell still needs one successful fetch.
        var firstAppShell = await fetch(event.request, { cache: 'no-store' });
        if (firstAppShell && firstAppShell.ok) {
          await cacheSuccessfulResponse(cache, pageKey, firstAppShell);
        }
        return firstAppShell;
      }

      // Keep the parent portal network-first; its import and login workflow is independent.
      if (isParentPortal) {
        try {
          var freshParentPage = await fetch(event.request, { cache: 'no-store' });
          if (freshParentPage && freshParentPage.ok) {
            await cacheSuccessfulResponse(cache, pageKey, freshParentPage);
            return freshParentPage;
          }
          var fallbackParentPage = await cache.match(pageKey);
          return fallbackParentPage || freshParentPage;
        } catch (error) {
          var offlineParentPage = await cache.match(pageKey);
          if (offlineParentPage) return offlineParentPage;
          throw error;
        }
      }

      var cachedPage = await cache.match(pageKey);
      if (cachedPage) return cachedPage;

      try {
        var freshPage = await fetch(event.request);
        await cacheSuccessfulResponse(cache, pageKey, freshPage);
        return freshPage;
      } catch (error) {
        return new Response(
          '<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>دستیار مدرسه</title><body style="font-family:tahoma;text-align:center;padding:24px">اتصال صفحه برقرار نشد. لطفاً اتصال اینترنت را بررسی و دوباره تلاش کنید.</body></html>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      }
    }

    // The manager's first-device hydration helper must be checked against the network
    // while online. A stale unversioned cache entry must never shadow the versioned
    // loader in index.html. Keep the last good copy as an offline fallback.
    if (requestUrl.pathname === BASE + 'manager-first-device-hydration.js') {
      try {
        var freshHydrationHelper = await fetch(event.request, { cache: 'no-store' });
        if (freshHydrationHelper && freshHydrationHelper.ok) {
          await cacheSuccessfulResponse(cache, event.request, freshHydrationHelper);
          return freshHydrationHelper;
        }
        var cachedHydrationHelper = await cache.match(event.request) || await cache.match(BASE + 'manager-first-device-hydration.js');
        return cachedHydrationHelper || freshHydrationHelper;
      } catch (error) {
        var offlineHydrationHelper = await cache.match(event.request) || await cache.match(BASE + 'manager-first-device-hydration.js');
        if (offlineHydrationHelper) return offlineHydrationHelper;
        throw error;
      }
    }

    // Same-origin static assets are also cache-first; successful misses are cached.
    var cached = await cache.match(event.request);
    if (cached) return cached;

    var response = await fetch(event.request);
    await cacheSuccessfulResponse(cache, event.request, response);
    return response;
  })());
});

// v156 report-card typography, signature-line layout, and corrected stylesheet placement.
