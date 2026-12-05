import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

function fakeDb() {
  const statements = [];
  return {
    statements,
    prepare(sql) {
      return {
        bind(...args) { return { sql, args, first: async () => ({ value: 1 }), run: async () => ({ meta: { changes: 0 } }) }; },
        first: async () => ({ value: 1 }),
        run: async () => ({ meta: { changes: 0 } })
      };
    }
  };
}

test("health is read-only and reports the school Worker only", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/health"), { DB });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.server, "dastyar-school-sync-server");
  assert.equal(body.supabase_preserved, true);
  assert.equal(body.api_ready, false);
  assert.equal(body.baseline_complete, false);
  assert.equal(body.teacher_traffic_enabled, false);
  assert.equal(body.readiness_reason, "school_api_contract_schema_authorization_baseline_and_reverse_sync_not_ready_binary_storage_deferred");
});

test("unauthenticated REST calls require a Worker session while RPC, Storage and Functions stay closed", async () => {
  const DB = fakeDb();
  for (const path of ["/rest/v1/sa_students", "/storage/v1/object/teacher-documents/a", "/rpc/sa_achievements_save", "/functions/v1/student-photos"]) {
    const res = await worker.fetch(new Request("https://worker.test" + path, { method: "POST", body: "{}" }), { DB });
    assert.equal(res.status, path.startsWith("/rest/v1/") ? 401 : 501, path);
    assert.equal((await res.json()).error, path.startsWith("/rest/v1/") ? "unauthorized" : "service_not_implemented");
  }
});

test("all PWA REST verbs reject requests without an authenticated Worker session", async () => {
  const DB = fakeDb();
  for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
    const res = await worker.fetch(new Request("https://worker.test/rest/v1/sa_users", {
      method,
      headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
      body: method === "GET" ? undefined : JSON.stringify({ username: "teacher" })
    }), { DB });
    assert.equal(res.status, 401, method);
    assert.deepEqual(await res.json(), { ok: false, error: "unauthorized" });
  }
});

test("all live PWA RPC, Storage bucket, and Edge Function routes remain fail-closed", async () => {
  const DB = fakeDb();
  const methods = ["GET", "POST", "PUT", "PATCH", "DELETE"];
  const paths = [
    "/rpc/issue_sa_student_photo_token",
    "/rest/v1/rpc/issue_sa_student_photo_token",
    "/rpc/sa_birthday_reminders_dismiss",
    "/rest/v1/rpc/sa_birthday_reminders_dismiss",
    "/rpc/sa_birthday_reminders_list",
    "/rest/v1/rpc/sa_birthday_reminders_list",
    "/rpc/set_teacher_parent_link_permission",
    "/rest/v1/rpc/set_teacher_parent_link_permission",
    "/rpc/get_teacher_parent_link_permission",
    "/rest/v1/rpc/get_teacher_parent_link_permission",
    "/rpc/set_parent_portal_access",
    "/rest/v1/rpc/set_parent_portal_access",
    "/rpc/publish_parent_portal_package",
    "/rest/v1/rpc/publish_parent_portal_package",
    "/rpc/get_parent_portal_package_mode",
    "/rest/v1/rpc/get_parent_portal_package_mode",
    "/rpc/refresh_parent_portal_package",
    "/rest/v1/rpc/refresh_parent_portal_package",
    "/rpc/sa_achievements_save",
    "/rest/v1/rpc/sa_achievements_save",
    "/rpc/sa_birthday_reminders_list",
    "/storage/v1/object/teacher-documents/report.pdf",
    "/storage/v1/object/student-photos/students/1/photo.jpg",
    "/storage/v1/object/teacher-shared-inbox/1/file.pdf",
    "/functions/v1/student-photos",
    "/functions/v1/teacher-shared-inbox",
    "/functions/v1/award-certificate"
  ];
  for (const path of paths) {
    for (const method of methods) {
      const res = await worker.fetch(new Request("https://worker.test" + path, {
        method, headers: { "Content-Type": "application/json" },
        body: ["GET", "HEAD", "OPTIONS"].includes(method) ? undefined : "{}"
      }), { DB });
      assert.equal(res.status, 501, method + " " + path);
      assert.deepEqual(await res.json(), {
        ok: false, error: "service_not_implemented", retryable: false
      });
    }
  }
});
test("Supabase-standard /rest/v1/rpc routes remain explicitly fail-closed", async () => {
  const DB = fakeDb();
  for (const path of ["/rest/v1/rpc", "/rest/v1/rpc/sa_birthday_reminders_list"]) {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      const res = await worker.fetch(new Request("https://worker.test" + path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "GET" ? undefined : "{}"
      }), { DB });
      assert.equal(res.status, 501, method + " " + path);
      assert.deepEqual(await res.json(), {
        ok: false, error: "service_not_implemented", retryable: false
      });
    }
  }
});

test("login rejects malformed credentials without database auth writes", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "", password: "" })
  }), { DB });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, "invalid_credentials");
});

test("unknown usernames receive the same generic login failure", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "missing-user", password: "not-the-password" })
  }), { DB });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { ok: false, error: "invalid_credentials" });
});

test("migration status refuses requests without a server-side token", async () => {
  const DB = fakeDb();
  const missing = await worker.fetch(new Request("https://worker.test/migration/status"), { DB });
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).error, "migration_auth_not_configured");

  const denied = await worker.fetch(new Request("https://worker.test/migration/status", {
    headers: { Authorization: "Bearer wrong-token" }
  }), { DB, MIGRATION_TOKEN: "server-side-secret" });
  assert.equal(denied.status, 401);
  assert.equal((await denied.json()).error, "unauthorized");
});

test("migration journal refuses requests without a server-side token", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/migration/changes", { method: "GET" }), { DB });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "migration_auth_not_configured");
});

test("migration journal rejects an incorrect bearer token", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/migration/changes", {
    method: "GET", headers: { Authorization: "Bearer definitely-wrong" }
  }), { DB, MIGRATION_TOKEN: "server-secret-that-is-not-in-the-browser" });
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, "unauthorized");
});

test("unknown routes do not expose internal exception details", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/unknown"), { DB });
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, "not_found");
});


test("protected auth endpoints reject requests without a bearer session", async () => {
  const DB = fakeDb();
  for (const [path, method] of [["/auth/me", "GET"], ["/auth/password", "POST"]]) {
    const res = await worker.fetch(new Request("https://worker.test" + path, { method, body: method === "POST" ? "{}" : undefined }), { DB });
    assert.equal(res.status, 401, path);
    assert.equal((await res.json()).error, "unauthorized");
  }
});

test("logout without a session is idempotent and does not claim revocation", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/auth/logout", { method: "POST" }), { DB });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, revoked: false });
});

test("CORS preflight allows only the personal school Pages origin", async () => {
  const DB = fakeDb();
  const allowed = await worker.fetch(new Request("https://worker.test/health", {
    method: "OPTIONS", headers: { Origin: "https://reza-2202.github.io", "Access-Control-Request-Method": "GET" }
  }), { DB });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), "https://reza-2202.github.io");

  const denied = await worker.fetch(new Request("https://worker.test/health", {
    method: "OPTIONS", headers: { Origin: "https://attacker.example" }
  }), { DB });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("Access-Control-Allow-Origin"), null);
});

test("health does not grant CORS access to an untrusted origin", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/health", {
    headers: { Origin: "https://attacker.example" }
  }), { DB });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
});

test("CORS preflight covers the PWA REST verbs and headers without enabling data routes", async () => {
  const DB = fakeDb();
  for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
    const preflight = await worker.fetch(new Request("https://worker.test/rest/v1/sa_students", {
      method: "OPTIONS",
      headers: {
        Origin: "https://reza-2202.github.io",
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": "apikey,authorization,content-type,prefer"
      }
    }), { DB });
    assert.equal(preflight.status, 204, method);
    assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), "https://reza-2202.github.io");
    assert.match(preflight.headers.get("Access-Control-Allow-Methods") || "", /PATCH/);
    assert.match(preflight.headers.get("Access-Control-Allow-Methods") || "", /DELETE/);
    const allowedHeaders = (preflight.headers.get("Access-Control-Allow-Headers") || "").toLowerCase();
    for (const header of ["accept-profile", "apikey", "authorization", "cache-control", "content-profile", "content-type", "prefer", "range", "x-client-info", "x-upsert"]) {
      assert.ok(allowedHeaders.includes(header), header);
    }
  }
});

test("CORS method expansion does not bypass authentication for PWA REST routes", async () => {
  const DB = fakeDb();
  for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
    const res = await worker.fetch(new Request("https://worker.test/rest/v1/sa_students", {
      method,
      headers: { Origin: "https://reza-2202.github.io", "Content-Type": "application/json" },
      body: method === "GET" ? undefined : "{}"
    }), { DB });
    assert.equal(res.status, 401, method);
    assert.equal((await res.json()).error, "unauthorized");
  }
});

test("CORS preflight rejects unapproved methods and request headers", async () => {
  const DB = fakeDb();
  const base = {
    Origin: "https://reza-2202.github.io",
    "Access-Control-Request-Method": "GET"
  };
  const badMethod = await worker.fetch(new Request("https://worker.test/rest/v1/sa_students", {
    method: "OPTIONS",
    headers: { ...base, "Access-Control-Request-Method": "TRACE" }
  }), { DB });
  assert.equal(badMethod.status, 403);

  const badHeader = await worker.fetch(new Request("https://worker.test/rest/v1/sa_students", {
    method: "OPTIONS",
    headers: { ...base, "Access-Control-Request-Headers": "authorization,x-evil-header" }
  }), { DB });
  assert.equal(badHeader.status, 403);

  const valid = await worker.fetch(new Request("https://worker.test/rest/v1/sa_students", {
    method: "OPTIONS",
    headers: { ...base, "Access-Control-Request-Headers": "authorization,content-type,x-client-info" }
  }), { DB });
  assert.equal(valid.status, 204);
});

test("password change fails closed for malformed stored KDF parameters", async () => {
  const DB = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => {
              if (sql.includes("FROM school_auth_sessions")) {
                return {
                  session_id: "session-1", user_id: "user-1",
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                  username_norm: "teacher", role: "teacher",
                  class_scope_json: "[]", enabled: 1, must_reset_password: 0,
                  source_revision: 3, session_source_revision: 3
                };
              }
              if (sql.includes("SELECT attempts,window_started_at")) {
                return { attempts: 1, window_started_at: Math.floor(Date.now() / 1000) };
              }
              if (sql.includes("SELECT password_hash,password_salt")) {
                return {
                  password_hash: "not-a-valid-hash",
                  password_salt: "AAAAAAAAAAAAAAAAAAAAAA",
                  password_iterations: 999999999,
                  password_kdf: "PBKDF2-SHA256"
                };
              }
              return null;
            },
            run: async () => ({ meta: { changes: 1 } })
          };
        },
        first: async () => null,
        run: async () => ({ meta: { changes: 1 } })
      };
    }
  };
  const res = await worker.fetch(new Request("https://worker.test/auth/password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + "a".repeat(43)
    },
    body: JSON.stringify({
      current_password: "current-password",
      new_password: "a-strong-new-password"
    })
  }), { DB });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "password_change_unavailable");
});


test("scheduled auth mirror stays disabled until both server secrets are configured", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  let sentSecret = "";
  globalThis.fetch = async (_url, options) => {
    calls += 1;
    sentSecret = options.headers["X-School-Auth-Sync-Secret"];
    return new Response("ok", { status: 200 });
  };
  try {
    await worker.scheduled({}, {});
    await worker.scheduled({}, { AUTH_SYNC_FUNCTION_URL: "https://supabase.example/functions/v1/school-auth-sync" });
    assert.equal(calls, 0);
    await worker.scheduled({}, {
      AUTH_SYNC_FUNCTION_URL: "https://supabase.example/functions/v1/school-auth-sync",
      AUTH_SYNC_TRIGGER_SECRET: "server-only-trigger-secret"
    });
    assert.equal(calls, 1);
    assert.equal(sentSecret, "server-only-trigger-secret");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

import { PWA_RPC_CAPABILITIES } from "../src/pwa-rpc-capabilities.js";

test("every inventoried live PWA RPC endpoint rejects legacy username/password payloads", async () => {
  const DB = fakeDb();
  for (const name of Object.keys(PWA_RPC_CAPABILITIES)) {
    const res = await worker.fetch(new Request("https://worker.test/rest/v1/rpc/" + name, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_username: "teacher", p_password: "legacy-password" })
    }), { DB });
    assert.equal(res.status, 501, name);
    assert.deepEqual(await res.json(), {
      ok: false, error: "service_not_implemented", retryable: false
    }, name);
  }
});
