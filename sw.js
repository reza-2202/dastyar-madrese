importScripts('./school-config.js', './master-package/runtime/school-config-runtime.js');
var DASTYAR_CONFIG = self.DASTYAR_SCHOOL_CONFIG_API.activate();
var SCHOOL_ID = DASTYAR_CONFIG.school.id;
var CACHE_PREFIX = 'dastyar-shell-' + SCHOOL_ID + '-';
var CACHE = CACHE_PREFIX + 'v1';
var BASE = DASTYAR_CONFIG.deployment.basePath;
const SHELL = [
  BASE + 'index.html',
  BASE + 'parents.html',
  BASE + 'manifest.webmanifest',
  BASE + 'icon-192.png',
  BASE + 'icon-512.png',
  BASE + 'apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // index.html is the canonical shell; avoid downloading BASE and index.html twice.
      return Promise.all(SHELL.map(function (url) {
        return cache.add(url).catch(function () {});
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      // Never delete caches owned by another app on the same origin.
      return Promise.all(
        keys.filter(function (key) {
          return key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE;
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

function cacheSuccessfulResponse(cache, request, response) {
  if (!response || !response.ok || response.type === 'opaque') return Promise.resolve();
  return cache.put(request, response.clone()).catch(function () {});
}

self.addEventListener('fetch', function (event) {
  var requestUrl = new URL(event.request.url);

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

      // Keep the canonical app shell and parent portal network-first while online,
      // so GitHub Pages deployments are not hidden by an older cache. If offline,
      // fall back to the last successfully cached page for uninterrupted local use.
      if (isAppShell || isParentPortal) {
        try {
          var freshPage = await fetch(event.request, { cache: 'no-store' });
          if (freshPage && freshPage.ok) {
            await cacheSuccessfulResponse(cache, pageKey, freshPage);
            return freshPage;
          }
          var fallbackPage = await cache.match(pageKey) || (isAppShell ? await cache.match(BASE) : undefined);
          return fallbackPage || freshPage;
        } catch (error) {
          var offlinePage = await cache.match(pageKey) || (isAppShell ? await cache.match(BASE) : undefined);
          if (offlinePage) return offlinePage;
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

    // Same-origin static assets are also cache-first; successful misses are cached.
    var cached = await cache.match(event.request);
    if (cached) return cached;

    var response = await fetch(event.request);
    await cacheSuccessfulResponse(cache, event.request, response);
    return response;
  })());
});
