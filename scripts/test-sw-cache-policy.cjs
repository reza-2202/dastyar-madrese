"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const listeners = {};
const entries = new Map();
const deletedCaches = [];
const cacheNames = ["dastyar-shell-old", "other-app-cache", "dastyar-student-photos-v1"];
const openedCaches = [];
const origin = "https://reza-2202.github.io";
const normalize = key => new URL(typeof key === "string" ? key : key.url, origin).href;
let fetchCalls = 0;
let skipWaitingCalls = 0;
const cache = {
  async match(key) {
    const response = entries.get(normalize(key));
    return response ? response.clone() : undefined;
  },
  async put(key, response) {
    entries.set(normalize(key), response.clone());
  },

};
const context = {
  URL, Response, Request, Promise, Date, Math, console,
  fetch: async request => {
    fetchCalls++;
    const url = String(request.url || request);
    if (url.includes('/storage/v1/object/sign/student-photos/')) {
      return new Response('student-photo-binary', { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
    }
    return new Response("network:" + url, { status: 200 });
  },
  caches: {
    async open(name) { openedCaches.push(name); return cache; },
    async keys() { return cacheNames.slice(); },
    async delete(name) { deletedCaches.push(name); return true; }
  },
  self: {
    location: { origin },
    addEventListener(name, fn) { listeners[name] = fn; },
    async skipWaiting() { skipWaitingCalls++; },
    clients: { async claim() {} }
  },
  indexedDB: {}
};
const source = fs.readFileSync("sw.js", "utf8");
vm.runInNewContext(source, context, { filename: "sw.js" });

async function dispatch(request, targetListeners = listeners) {
  let responsePromise;
  targetListeners.fetch({
    request,
    respondWith(promise) { responsePromise = Promise.resolve(promise); },
    waitUntil() {}
  });
  assert.ok(responsePromise, "request should be handled by the service worker");
  return responsePromise;
}

(async () => {
  let installPromise;
  listeners.install({ waitUntil(promise) { installPromise = Promise.resolve(promise); } });
  await installPromise;
  const shellUrl = origin + "/dastyar-madrese/index.html";
  const rootUrl = origin + "/dastyar-madrese/";
  assert.ok(entries.has(shellUrl), "install should precache the canonical HTML shell");
  const parentUrl = origin + "/dastyar-madrese/parents.html";
  assert.ok(entries.has(parentUrl), "install should precache the distinct parent portal page");
  assert.ok(!entries.has(rootUrl), "install should not download the same HTML shell twice");
  assert.equal(fetchCalls, 8, "install should fetch the eight distinct shell resources directly from the network");\n  assert.ok(entries.has(origin + "/dastyar-madrese/student-details-excel-export.js"), "student Excel export module should be precached with the shell");
  assert.equal(skipWaitingCalls, 1, "new worker may activate only after the canonical shell is cached");

  const beforeNavigation = fetchCalls;
  const navigation = await dispatch({
    url: rootUrl,
    method: "GET",
    mode: "navigate"
  });
  assert.equal(await navigation.text(), "network:/dastyar-madrese/index.html", "app shell navigation must return the already cached canonical HTML immediately");
  assert.equal(fetchCalls, beforeNavigation + 1, "app shell navigation must start a background refresh without waiting for it");
  assert.ok(entries.has(shellUrl), "background refresh must continue to update the canonical cached shell");

  const beforeParent = fetchCalls;
  const parentPage = await dispatch({
    url: parentUrl,
    method: "GET",
    mode: "navigate"
  });
  assert.equal(await parentPage.text(), "network:" + parentUrl);
  assert.equal(fetchCalls, beforeParent + 1, "parent portal navigation must check the latest deployed HTML before using its offline cache");
  assert.ok(entries.has(parentUrl), "fresh parent portal HTML must replace the cached copy");

  const helperUrl = origin + "/dastyar-madrese/manager-first-device-hydration.js?bootstrap=test-version";
  const beforeHelper = fetchCalls;
  const helper = await dispatch({ url: helperUrl, method: "GET", mode: "cors" });
  assert.equal(await helper.text(), "network:" + helperUrl);
  assert.equal(fetchCalls, beforeHelper + 1, "manager hydration helper must check the network even when an older unversioned helper is cached");
  assert.ok(entries.has(helperUrl), "fresh versioned manager hydration helper should be cached for offline use");

  const assetUrl = origin + "/dastyar-madrese/icon-192.png";
  const beforeAsset = fetchCalls;
  const asset = await dispatch({ url: assetUrl, method: "GET", mode: "no-cors" });
  assert.equal(await asset.text(), "network:/dastyar-madrese/icon-192.png");
  assert.equal(fetchCalls, beforeAsset, "cached same-origin assets must be served locally");

  const photoUrl1 = "https://ulaxykeiusmihfvuxnxy.supabase.co/storage/v1/object/sign/student-photos/students/s1/photo.jpg?token=first";
  const beforeFirstPhoto = fetchCalls;
  const firstPhoto = await dispatch({ url: photoUrl1, method: "GET", mode: "no-cors" });
  assert.equal(await firstPhoto.text(), "student-photo-binary", "first student photo request should be downloaded from Storage");
  assert.equal(fetchCalls, beforeFirstPhoto + 1, "first photo path should cause exactly one binary network read");
  const photoUrlRenewed = "https://ulaxykeiusmihfvuxnxy.supabase.co/storage/v1/object/sign/student-photos/students/s1/photo.jpg?token=renewed";
  const renewedPhoto = await dispatch({ url: photoUrlRenewed, method: "GET", mode: "no-cors" });
  assert.equal(await renewedPhoto.text(), "student-photo-binary", "a renewed signed URL for the same photo path should reuse the local binary");
  assert.equal(fetchCalls, beforeFirstPhoto + 1, "renewing a 24-hour signed URL must not download the same photo binary again");
  assert.ok(openedCaches.includes("dastyar-student-photos-v1"), "student photo binaries must use their own persistent cache");
  const differentPhotoUrl = "https://ulaxykeiusmihfvuxnxy.supabase.co/storage/v1/object/sign/student-photos/students/s1/photo-v2.jpg?token=first";
  const differentPhoto = await dispatch({ url: differentPhotoUrl, method: "GET", mode: "no-cors" });
  assert.equal(await differentPhoto.text(), "student-photo-binary", "a changed photo path should be downloaded once");
  assert.equal(fetchCalls, beforeFirstPhoto + 2, "a genuinely new photo path must trigger one new binary read");

  const beforeMissing = fetchCalls;
  const missingUrl = origin + "/dastyar-madrese/new-asset.js";
  const missing = await dispatch({ url: missingUrl, method: "GET", mode: "cors" });
  assert.equal(await missing.text(), "network:" + missingUrl);
  assert.equal(fetchCalls, beforeMissing + 1, "cache miss should fetch exactly once");
  assert.ok(entries.has(missingUrl), "successful network response should be cached");

  const offlineEntries = new Map();
  offlineEntries.set(parentUrl, new Response("cached-parent-portal", { status: 200 }));
  offlineEntries.set(shellUrl, new Response("cached-app-shell", { status: 200 }));
  offlineEntries.set(origin + "/dastyar-madrese/manager-first-device-hydration.js", new Response("cached-hydration-helper", { status: 200 }));
  const offlineCache = {
    async match(key) {
      const response = offlineEntries.get(normalize(key));
      return response ? response.clone() : undefined;
    },
    async put(key, response) { offlineEntries.set(normalize(key), response.clone()); }
  };
  const failedOfflineListeners = {};
  const failedContext = {
    URL, Response, Request, Promise, Date, Math, console,
    fetch: async () => { throw new Error("offline"); },
    caches: { async open() { return offlineCache; } },
    self: {
      location: { origin },
      addEventListener(name, fn) { failedOfflineListeners[name] = fn; },
      async skipWaiting() {},
      clients: { async claim() {} }
    },
    indexedDB: {}
  };
  vm.runInNewContext(source, failedContext, { filename: "sw-offline-test.js" });
  const offlineParent = await dispatch({
    url: parentUrl,
    method: "GET",
    mode: "navigate"
  }, failedOfflineListeners);
  assert.equal(await offlineParent.text(), "cached-parent-portal", "cached parent portal must remain available offline");
  const offlineHelper = await dispatch({
    url: origin + "/dastyar-madrese/manager-first-device-hydration.js?bootstrap=offline-version",
    method: "GET",
    mode: "cors"
  }, failedOfflineListeners);
  assert.equal(await offlineHelper.text(), "cached-hydration-helper", "last cached manager hydration helper must remain available offline");
  const offlinePhotoKey = origin + "/dastyar-madrese/__student_photo_cache__/?path=" + encodeURIComponent("students/s1/photo.jpg");
  offlineEntries.set(offlinePhotoKey, new Response("cached-photo-binary", { status: 200, headers: { "Content-Type": "image/jpeg" } }));
  const offlinePhoto = await dispatch({
    url: "https://ulaxykeiusmihfvuxnxy.supabase.co/storage/v1/object/sign/student-photos/students/s1/photo.jpg?token=expired",
    method: "GET",
    mode: "no-cors"
  }, failedOfflineListeners);
  assert.equal(await offlinePhoto.text(), "cached-photo-binary", "student photo cache must serve the image offline even when its signed URL is expired");
  const offlineResponse = await dispatch({
    url: rootUrl,
    method: "GET",
    mode: "navigate"
  }, failedOfflineListeners);
  assert.equal(await offlineResponse.text(), "cached-app-shell", "cached app shell must remain available offline");

  let activationPromise;
  listeners.activate({ waitUntil(promise) { activationPromise = Promise.resolve(promise); } });
  await activationPromise;
  assert.deepEqual(deletedCaches, ["dastyar-shell-old"], "activation must remove only obsolete shell caches and preserve other apps and the persistent student photo cache");

  assert.ok(source.includes("fetch(url, { cache: 'reload' })"), "new worker must bypass the browser HTTP cache while precaching the shell");
  assert.ok(source.includes("if (!appShell) throw new Error"), "new worker must not activate without a cached canonical app shell");
  assert.ok(source.includes("key.indexOf('dastyar-shell-') === 0"), "activation cleanup must be limited to Dastyar cache names");
  const html = fs.readFileSync("index.html", "utf8");
  assert.ok(html.includes("var updateCheck = reg.update();"), "each app launch must explicitly revalidate the installed service worker script");
  assert.ok(html.includes("addEventListener('controllerchange', handleControllerChange)"), "a newly activated worker must trigger a guarded shell reload");
  assert.ok(html.includes("if (window.user) { window.__dastyarSwUpdatePending = true; return; }"), "worker activation must not interrupt an authenticated school session");
  const logoutStart = html.indexOf("function doLogout(){");
  const logoutEnd = html.indexOf("\n}\n\nfunction scheduleDastyarNavigationWork", logoutStart);
  assert.ok(logoutStart >= 0 && logoutEnd > logoutStart, "logout handler must remain discoverable for deferred worker update test");
  const logoutHandler = html.slice(logoutStart, logoutEnd);
  assert.ok(logoutHandler.includes("if(window.__dastyarSwUpdatePending && navigator.serviceWorker && navigator.serviceWorker.controller)"), "deferred worker update must be applied after logout");
  assert.ok(logoutHandler.includes("location.reload();"), "logout must reload the fresh app shell after a deferred worker update");
  assert.ok(logoutHandler.includes("dastyar_sw_controller_reload_at_v1"), "deferred update reload must use the loop guard");
  assert.ok(html.includes("updateViaCache: 'none'"), "service worker script checks must bypass HTTP cache");
  assert.ok(source.includes("handleSharedInboxPost"), "Share Target handler must remain present");
  assert.ok(source.includes("dastyar_shared_inbox_pending"), "Share Target IndexedDB store must remain present");
  assert.ok(source.includes("searchParams.has('share-target')"), "Share Target route must remain present");
  assert.ok(source.includes("key.indexOf('dastyar-shell-') === 0"), "activation cleanup must be limited to Dastyar cache names");

  assert.equal(skipWaitingCalls, 1, "normal install must activate exactly once after precache");

  // A failed canonical-shell download must reject installation and leave the old worker active.
  let failedSkipWaiting = 0;
  const failedInstallListeners = {};
  const failedInstallContext = {
    URL, Response, Request, Promise, Date, Math, console,
    fetch: async (request) => {
      const url = String(request.url || request);
      if (url.endsWith("/index.html")) return new Response("unavailable", { status: 503 });
      return new Response("optional:" + url, { status: 200 });
    },
    caches: { async open() { return { async put() {}, async match() { return undefined; } }; } },
    self: { location: { origin }, addEventListener(name, fn) { failedInstallListeners[name] = fn; }, async skipWaiting() { failedSkipWaiting++; }, clients: { async claim() {} } },
    indexedDB: {}
  };
  vm.runInNewContext(source, failedInstallContext, { filename: "sw-install-failure-test.js" });
  let failedInstallPromise;
  failedInstallListeners.install({ waitUntil(promise) { failedInstallPromise = Promise.resolve(promise); } });
  await assert.rejects(failedInstallPromise, /Shell resource fetch failed/);
  assert.equal(failedSkipWaiting, 0, "failed shell precache must not replace the previously working worker");

  console.log("PWA profile-recovery tests passed (fresh worker precache, explicit update check, guarded controller reload, offline fallback, safe cache cleanup, Share Target preservation).");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
