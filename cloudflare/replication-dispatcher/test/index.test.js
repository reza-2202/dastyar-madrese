import test from "node:test";
import assert from "node:assert/strict";
import worker, { dispatch } from "../src/index.js";

const env = {
  SUPABASE_DISPATCH_URL: "https://example.supabase.co/functions/v1/replication-dispatch",
  REPLICATION_DISPATCH_SECRET: "a-secure-test-secret-that-is-long-enough-123",
};

test("health endpoint reports dispatcher without exposing secrets", async () => {
  const response = await worker.fetch(new Request("https://worker.test/health"), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true, service: "dastyar-replication-dispatcher", scheduler: "cron",
  });
});

test("cron dispatch sends only the server-side shared secret", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url, init };
    return new Response(JSON.stringify({ ok: true, claimed: 4, delivered: 4, deferred: 0 }), { status: 200 });
  };
  try {
    const result = await dispatch(env);
    assert.deepEqual(result, { ok: true, claimed: 4, delivered: 4, deferred: 0 });
    assert.equal(captured.url, env.SUPABASE_DISPATCH_URL);
    assert.equal(captured.init.method, "POST");
    assert.equal(captured.init.headers["X-Replication-Dispatch-Secret"], env.REPLICATION_DISPATCH_SECRET);
    assert.equal(captured.init.body, "{}");
    assert.equal(captured.init.headers.Authorization, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("cron dispatch rejects missing server-side secrets before network access", async () => {
  await assert.rejects(() => dispatch({ SUPABASE_DISPATCH_URL: env.SUPABASE_DISPATCH_URL }), /not configured/);
});

test("cron dispatch rejects unsuccessful or malformed receiver responses", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: false }), { status: 502 });
  try {
    await assert.rejects(() => dispatch(env), /failed with HTTP 502/);
    globalThis.fetch = async () => new Response("not-json", { status: 200 });
    await assert.rejects(() => dispatch(env), /invalid JSON/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
