import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const listeners = {};
const cacheEntries = new Map();
const origin = "https://reza-2202.github.io";
const normalizeKey = (key) => new URL(typeof key === "string" ? key : key.url, origin).href;
let fetchCalls = 0;
const cache = {
  async match(key) {
    const k = normalizeKey(key);
    const value = cacheEntries.get(k);
    return value ? value.clone() : undefined;
  },
  async put(key, value) {
    const k = normalizeKey(key);
    cacheEntries.set(k, value.clone());
  },
  async add(key) {
    const response = await fetch(key);
    if (!response.ok) throw new Error("precache failed");
    await this.put(key, response);
  }
};
const context = {
  URL,
  Response,
  Request,
  Promise,
  Date,
  Math,
  console,
  fetch: async (request) => {
    fetchCalls++;
    return new Response("network:" + String(request.url || request), { status: 200 });
  },
  caches: {
    async open() { return cache; },
    async keys() { return ["dastyar-shell-old"]; },
    async delete() { return true; }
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

const shellUrl = "https://reza-2202.github.io/dastyar-madrese/index.html";
cacheEntries.set(shellUrl, new Response("cached-shell"));

const beforeNavigation = fetchCalls;
const navigation = await dispatch({
  url: "https://reza-2202.github.io/dastyar-madrese/",
  method: "GET",
  mode: "navigate"
});
assert.equal(await navigation.text(), "cached-shell");
assert.equal(fetchCalls, beforeNavigation, "cached app launch must not download HTML again");

const assetUrl = "https://reza-2202.github.io/dastyar-madrese/icon-192.png";
cacheEntries.set(assetUrl, new Response("cached-icon"));
const beforeAsset = fetchCalls;
const asset = await dispatch({ url: assetUrl, method: "GET", mode: "no-cors" });
assert.equal(await asset.text(), "cached-icon");
assert.equal(fetchCalls, beforeAsset, "cached same-origin assets must be served locally");

const missingUrl = "https://reza-2202.github.io/dastyar-madrese/new-asset.js";
const missing = await dispatch({ url: missingUrl, method: "GET", mode: "cors" });
assert.equal(await missing.text(), "network:" + missingUrl);
assert.equal(fetchCalls, beforeAsset + 1, "cache miss should fetch exactly once");
assert.ok(cacheEntries.has(missingUrl), "successful network response should be cached");

console.log("PWA cache policy tests passed");
