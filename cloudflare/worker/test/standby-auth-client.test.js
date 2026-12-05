import test from "node:test";
import assert from "node:assert/strict";
import { createStandbyAuthClient } from "../src/standby-auth-client.js";

const USER = { id: "teacher-1", username: "teacher.one", full_name: "معلم نمونه", role: "teacher", class_scope: ["1-A"], must_reset_password: false };
const TOKEN = "A".repeat(43);
const FUTURE = new Date(Date.now() + 60 * 60 * 1000).toISOString();

function response(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

test("login keeps bearer token private in memory and sends credentials only to login endpoint", async () => {
  const calls = [];
  const client = createStandbyAuthClient({
    baseUrl: "https://standby.example",
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return response({ ok: true, token: TOKEN, expires_at: FUTURE, user: USER });
    },
  });
  const session = await client.login("teacher.one", "never-store-this-password");
  assert.equal(session.user.role, "teacher");
  assert.equal(session.user.full_name, "معلم نمونه");
  assert.equal(calls[0].url, "https://standby.example/auth/login");
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.headers.Authorization, undefined);
  assert.equal(JSON.stringify(client.getSession()).includes(TOKEN), false);
  assert.equal(JSON.stringify(client.getSession()).includes("never-store-this-password"), false);
});

test("restore uses bearer token and logout revokes then clears local memory", async () => {
  const calls = [];
  const client = createStandbyAuthClient({
    baseUrl: "https://standby.example",
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith("/auth/login")) return response({ ok: true, token: TOKEN, expires_at: FUTURE, user: USER });
      if (url.endsWith("/auth/me")) return response({ ok: true, user: USER });
      return response({ ok: true, revoked: true });
    },
  });
  await client.login("teacher.one", "password");
  const restored = await client.restore();
  assert.equal(restored.user.id, "teacher-1");
  assert.equal(restored.user.full_name, "معلم نمونه");
  assert.equal(calls[1].init.headers.Authorization, "Bearer " + TOKEN);
  await client.logout();
  assert.equal(calls[2].url, "https://standby.example/auth/logout");
  assert.equal(client.getSession(), null);
});

test("401 during session restore clears the in-memory token", async () => {
  let login = true;
  const client = createStandbyAuthClient({
    baseUrl: "https://standby.example",
    fetchImpl: async url => {
      if (url.endsWith("/auth/login") && login) return response({ ok: true, token: TOKEN, expires_at: FUTURE, user: USER });
      return response({ ok: false, error: "unauthorized" }, 401);
    },
  });
  await client.login("teacher.one", "password");
  assert.equal(await client.restore(), null);
  assert.equal(client.getSession(), null);
});

test("rejects non-HTTPS worker origins and unsafe auth response roles", async () => {
  assert.throws(() => createStandbyAuthClient({ baseUrl: "http://standby.example", fetchImpl: async () => response({}) }));
  const client = createStandbyAuthClient({
    baseUrl: "https://standby.example",
    fetchImpl: async () => response({ ok: true, token: TOKEN, expires_at: FUTURE, user: { ...USER, role: "student" } }),
  });
  await assert.rejects(client.login("student", "password"), /invalid_standby_session_response/);
  assert.equal(client.getSession(), null);
});
