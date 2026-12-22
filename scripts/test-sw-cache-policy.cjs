"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const listeners = {};
const entries = new Map();
const deletedCaches = [];
const cacheNames = ["dastyar-shell-old", "other-app-cache"];
const origin = "https://reza-2202.github.io";
const normalize = key => new URL(typeof key === "string" ? key : key.url, origin).href;
let fetchCalls = 0;
const cache = {
  async match(key) {
    const response = entries.get(normalize(key));
    return response ? response.clone() : undefined;
  },
  async put(key, response) {
    entries.set(normalize(key), response.clone());
  },
  async add(key) {
    const response = await context.fetch(key);
    if (!response.ok) throw new Error("precache failed");
    await this.put(key, response);
  }
};
const context = {
  URL, Response, Request, Promise, Date, Math, console,
  fetch: async request => {
    fetchCalls++;
    return new Response("network:" + String(request.url || request), { status: 200 });
  },
  caches: {
    async open() { return cache; },
    async keys() { return cacheNames.slice(); },
    async delete(name) { deletedCaches.push(name); return true; }
  },
  self: {
    location: { origin },
    addEventListener(name, fn) { listeners[name] = fn; },
    async skipWaiting() {},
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
  assert.equal(fetchCalls, 7, "install should fetch the seven distinct shell resources");

  const beforeNavigation = fetchCalls;
  const navigation = await dispatch({
    url: rootUrl,
    method: "GET",
    mode: "navigate"
  });
  assert.equal(await navigation.text(), "network:" + rootUrl);
  assert.equal(fetchCalls, beforeNavigation + 1, "app shell navigation must check the latest deployed HTML before using its offline cache");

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

  const missingUrl = origin + "/dastyar-madrese/new-asset.js";
  const missing = await dispatch({ url: missingUrl, method: "GET", mode: "cors" });
  assert.equal(await missing.text(), "network:" + missingUrl);
  assert.equal(fetchCalls, beforeAsset + 1, "cache miss should fetch exactly once");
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
  const failedListeners = {};
  const failedContext = {
    URL, Response, Request, Promise, Date, Math, console,
    fetch: async () => { throw new Error("offline"); },
    caches: { async open() { return offlineCache; } },
    self: {
      location: { origin },
      addEventListener(name, fn) { failedListeners[name] = fn; },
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
  }, failedListeners);
  assert.equal(await offlineParent.text(), "cached-parent-portal", "cached parent portal must remain available offline");
  const offlineHelper = await dispatch({
    url: origin + "/dastyar-madrese/manager-first-device-hydration.js?bootstrap=offline-version",
    method: "GET",
    mode: "cors"
  }, failedListeners);
  assert.equal(await offlineHelper.text(), "cached-hydration-helper", "last cached manager hydration helper must remain available offline");
  const offlineResponse = await dispatch({
    url: rootUrl,
    method: "GET",
    mode: "navigate"
  }, failedListeners);
  assert.equal(await offlineResponse.text(), "cached-app-shell", "cached app shell must remain available offline after network-first navigation");

  let activationPromise;
  listeners.activate({ waitUntil(promise) { activationPromise = Promise.resolve(promise); } });
  await activationPromise;
  assert.deepEqual(deletedCaches, ["dastyar-shell-old"], "activation must preserve caches owned by other apps");

  assert.ok(source.includes("handleSharedInboxPost"), "Share Target handler must remain present");
  assert.ok(source.includes("dastyar_shared_inbox_pending"), "Share Target IndexedDB store must remain present");
  assert.ok(source.includes("searchParams.has('share-target')"), "Share Target route must remain present");
  assert.ok(source.includes("key.indexOf('dastyar-shell-') === 0"), "activation cleanup must be limited to Dastyar cache names");

  console.log("PWA network-first shell tests passed (precache, fresh app navigation, asset cache, offline fallback, safe cache cleanup, Share Target preservation).");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
