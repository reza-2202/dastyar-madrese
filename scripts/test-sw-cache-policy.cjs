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
vm.runInNewContext(fs.readFileSync("sw.js", "utf8"), context, { filename: "sw.js" });

async function dispatch(request) {
  let responsePromise;
  listeners.fetch({
    request,
    respondWith(promise) { responsePromise = Promise.resolve(promise); },
    waitUntil() {}
  });
  assert.ok(responsePromise, "request should be handled by the service worker");
  return responsePromise;
}

(async () => {
  const shellUrl = origin + "/dastyar-madrese/index.html";
  entries.set(shellUrl, new Response("cached-shell"));

  const beforeNavigation = fetchCalls;
  const navigation = await dispatch({
    url: origin + "/dastyar-madrese/",
    method: "GET",
    mode: "navigate"
  });
  assert.equal(await navigation.text(), "cached-shell");
  assert.equal(fetchCalls, beforeNavigation, "cached app launch must not download HTML again");

  const assetUrl = origin + "/dastyar-madrese/icon-192.png";
  entries.set(assetUrl, new Response("cached-icon"));
  const beforeAsset = fetchCalls;
  const asset = await dispatch({ url: assetUrl, method: "GET", mode: "no-cors" });
  assert.equal(await asset.text(), "cached-icon");
  assert.equal(fetchCalls, beforeAsset, "cached same-origin assets must be served locally");

  const missingUrl = origin + "/dastyar-madrese/new-asset.js";
  const missing = await dispatch({ url: missingUrl, method: "GET", mode: "cors" });
  assert.equal(await missing.text(), "network:" + missingUrl);
  assert.equal(fetchCalls, beforeAsset + 1, "cache miss should fetch exactly once");
  assert.ok(entries.has(missingUrl), "successful network response should be cached");

  const failedContext = Object.assign({}, context, {
    fetch: async () => { throw new Error("offline"); }
  });
  const failedListeners = {};
  failedContext.self = Object.assign({}, context.self, {
    addEventListener(name, fn) { failedListeners[name] = fn; }
  });
  vm.runInNewContext(fs.readFileSync("sw.js", "utf8"), failedContext, { filename: "sw-offline-test.js" });
  let offlineResponse;
  failedListeners.fetch({
    request: { url: origin + "/dastyar-madrese/", method: "GET", mode: "navigate" },
    respondWith(promise) { offlineResponse = Promise.resolve(promise); },
    waitUntil() {}
  });
  assert.equal((await offlineResponse).status, 503, "uncached offline navigation should return a controlled fallback");

  let activationPromise;
  listeners.activate({
    waitUntil(promise) { activationPromise = Promise.resolve(promise); }
  });
  await activationPromise;
  assert.deepEqual(deletedCaches, ["dastyar-shell-old"], "activation must preserve caches owned by other apps");

  const source = fs.readFileSync("sw.js", "utf8");
  assert.ok(source.includes("handleSharedInboxPost"), "Share Target handler must remain present");
  assert.ok(source.includes("dastyar_shared_inbox_pending"), "Share Target IndexedDB store must remain present");
  assert.ok(source.includes("searchParams.has('share-target')"), "Share Target route must remain present");
  assert.ok(source.includes("key.indexOf('dastyar-shell-') === 0"), "activation cleanup must be limited to Dastyar cache names");

  console.log("PWA cache-first egress tests passed (cache hit, cache miss, offline fallback, safe cache cleanup, Share Target preservation).");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
