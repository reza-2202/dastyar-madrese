import test from "node:test";
import assert from "node:assert/strict";
import { createStandbyClient } from "../src/pwa-standby-client.js";

function fakeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    const key = new URL(String(url)).pathname;
    const handler = routes[key];
    if (!handler) return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    return handler({ url: String(url), options, calls });
  };
  return { fetchImpl, calls };
}

test("standby login issues only an in-memory bearer and CRUD carries it", async () => {
  const fake = fakeFetch({
    "/auth/login": () => new Response(JSON.stringify({
      ok: true, token: "A".repeat(48), expires_at: "2030-01-01T00:00:00.000Z",
      user: { id: "teacher-1", username: "teacher", role: "teacher", class_scope: ["c1"] }
    })),
    "/auth/me": ({ options }) => options.headers.Authorization === "Bearer " + "A".repeat(48)
      ? new Response(JSON.stringify({ ok: true, user: { id: "teacher-1", role: "teacher" } }))
      : new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }),
    "/rest/v1/sa_attendance": ({ options, url }) => {
      assert.equal(options.headers.Authorization, "Bearer " + "A".repeat(48));
      assert.equal(new URL(url).searchParams.get("class_id"), "eq.c1");
      return new Response(JSON.stringify([{ id: "a1", class_id: "c1" }]));
    },
    "/auth/logout": ({ options }) => {
      assert.equal(options.headers.Authorization, "Bearer " + "A".repeat(48));
      return new Response(JSON.stringify({ ok: true, revoked: true }));
    }
  });
  const client = createStandbyClient({ baseUrl: "https://standby.example.workers.dev", fetchImpl: fake.fetchImpl });
  const before = await client.from("sa_attendance").select("*");
  assert.equal(before.status, 401);
  const signedIn = await client.login("teacher", "secret");
  assert.equal(signedIn.data.role, "teacher");
  const rows = await client.from("sa_attendance").select("*").eq("class_id", "c1").limit(10);
  assert.deepEqual(rows.data, [{ id: "a1", class_id: "c1" }]);
  assert.equal((await client.restore()).data.id, "teacher-1");
  await client.logout();
  assert.equal(client.hasSession(), false);
  assert.equal(fake.calls[2].options.headers.Authorization, "Bearer " + "A".repeat(48));
});

test("adapter refuses non-HTTPS endpoints and never restores a token after reload", async () => {
  assert.throws(() => createStandbyClient({ baseUrl: "http://insecure.example" }), /must_be_https/);
  const fake = fakeFetch({});
  const client = createStandbyClient({ baseUrl: "https://standby.example.workers.dev", fetchImpl: fake.fetchImpl });
  assert.equal((await client.restore()).error.message, "standby_session_not_in_memory");
  assert.equal(client.hasSession(), false);
});

test("invalid table and column identifiers are rejected before network calls", async () => {
  const fake = fakeFetch({});
  const client = createStandbyClient({ baseUrl: "https://standby.example.workers.dev", fetchImpl: fake.fetchImpl });
  assert.throws(() => client.from("sa_attendance;drop table"), /invalid_table_name/);
  const query = client.from("sa_attendance");
  assert.throws(() => query.eq("class_id;drop", "c1"), /invalid_column_name/);
  assert.equal(fake.calls.length, 0);
});

test("manager role and class scope are translated to the existing PWA identity shape", async () => {
  const fake = fakeFetch({
    "/auth/login": () => new Response(JSON.stringify({
      ok: true, token: "B".repeat(48), expires_at: "2030-01-01T00:00:00.000Z",
      user: { id: "manager-1", username: "manager", role: "manager", class_scope: ["c1", "c2"], display_name: "School Manager" }
    }))
  });
  const client = createStandbyClient({ baseUrl: "https://standby.example.workers.dev", fetchImpl: fake.fetchImpl });
  const result = await client.login("manager", "secret");
  assert.equal(result.data.role, "admin");
  assert.deepEqual(result.data.class_ids, ["c1", "c2"]);
  assert.equal(result.data.full_name, "School Manager");
});


test("adapter sends bounded read, insert, update, and delete requests with the opaque session", async () => {
  const calls = [];
  const fake = fakeFetch({
    "/auth/login": () => new Response(JSON.stringify({
      ok: true, token: "C".repeat(48), expires_at: "2030-01-01T00:00:00.000Z",
      user: { id: "teacher-1", username: "teacher", role: "teacher", class_scope: ["c1"] }
    })),
    "/rest/v1/sa_attendance": ({ options, url }) => {
      calls.push({ method: options.method || "GET", url, body: options.body, headers: options.headers });
      if (options.method === "POST") return new Response(JSON.stringify([{ id: "a2", class_id: "c1", status: "present" }]));
      if (options.method === "PATCH") return new Response(JSON.stringify([{ id: "a2", status: "absent" }]));
      if (options.method === "DELETE") return new Response("[]");
      return new Response(JSON.stringify([{ id: "a2", class_id: "c1" }]));
    }
  });
  const client = createStandbyClient({ baseUrl: "https://standby.example.workers.dev", fetchImpl: fake.fetchImpl });
  await client.login("teacher", "secret");

  const inserted = await client.from("sa_attendance").insert({
    id: "a2", class_id: "c1", status: "present"
  }).select("*").single();
  assert.equal(inserted.data.id, "a2");

  const updated = await client.from("sa_attendance").update({ status: "absent" }).eq("id", "a2").select("*");
  assert.equal(updated.data[0].status, "absent");

  const deleted = await client.from("sa_attendance").delete().eq("id", "a2");
  assert.deepEqual(deleted.data, []);

  assert.deepEqual(calls.map(call => call.method), ["POST", "PATCH", "DELETE"]);
  assert.ok(calls.every(call => call.headers.Authorization === "Bearer " + "C".repeat(48)));
  assert.equal(new URL(calls[1].url).searchParams.get("id"), "eq.a2");
  assert.equal(JSON.parse(calls[0].body).class_id, "c1");
});

test("range queries preserve offset and page size", async () => {
  const fake = fakeFetch({
    "/auth/login": () => new Response(JSON.stringify({
      ok: true, token: "D".repeat(48), user: { id: "teacher-1", role: "teacher", class_scope: ["c1"] }
    })),
    "/rest/v1/sa_attendance": ({ url }) => {
      const query = new URL(url).searchParams;
      assert.equal(query.get("offset"), "20");
      assert.equal(query.get("limit"), "10");
      return new Response(JSON.stringify([]));
    }
  });
  const client = createStandbyClient({ baseUrl: "https://standby.example.workers.dev", fetchImpl: fake.fetchImpl });
  await client.login("teacher", "secret");
  const result = await client.from("sa_attendance").select("*").range(20, 29);
  assert.deepEqual(result.data, []);
});


test("single and maybeSingle match Supabase object response semantics", async () => {
  const fake = fakeFetch({
    "/auth/login": () => new Response(JSON.stringify({
      ok: true, token: "E".repeat(48), user: { id: "teacher-1", role: "teacher", class_scope: ["c1"] }
    })),
    "/rest/v1/sa_attendance": () => new Response(JSON.stringify([
      { id: "a1", class_id: "c1" }
    ]))
  });
  const client = createStandbyClient({ baseUrl: "https://standby.example.workers.dev", fetchImpl: fake.fetchImpl });
  await client.login("teacher", "secret");
  const one = await client.from("sa_attendance").select("*").single();
  assert.equal(one.data.id, "a1");
  const maybe = await client.from("sa_attendance").select("*").maybeSingle();
  assert.equal(maybe.data.id, "a1");
});

test("single rejects zero rows while maybeSingle returns null", async () => {
  const fake = fakeFetch({
    "/auth/login": () => new Response(JSON.stringify({
      ok: true, token: "F".repeat(48), user: { id: "teacher-1", role: "teacher", class_scope: ["c1"] }
    })),
    "/rest/v1/sa_attendance": () => new Response("[]")
  });
  const client = createStandbyClient({ baseUrl: "https://standby.example.workers.dev", fetchImpl: fake.fetchImpl });
  await client.login("teacher", "secret");
  const one = await client.from("sa_attendance").select("*").single();
  assert.equal(one.data, null);
  assert.equal(one.status, 406);
  assert.equal(one.error.code, "PGRST116");
  const maybe = await client.from("sa_attendance").select("*").maybeSingle();
  assert.equal(maybe.data, null);
  assert.equal(maybe.error, null);
});


test("in filters use the Worker's supported unquoted PostgREST grammar", async () => {
  const fake = fakeFetch({
    "/auth/login": () => new Response(JSON.stringify({
      ok: true, token: "G".repeat(48), user: { id: "teacher-1", role: "teacher", class_scope: ["c1"] }
    })),
    "/rest/v1/sa_attendance": ({ url }) => {
      assert.equal(new URL(url).searchParams.get("id"), "in.(a1,a2)");
      return new Response(JSON.stringify([{ id: "a1" }, { id: "a2" }]));
    }
  });
  const client = createStandbyClient({ baseUrl: "https://standby.example.workers.dev", fetchImpl: fake.fetchImpl });
  await client.login("teacher", "secret");
  const result = await client.from("sa_attendance").select("id").in("id", ["a1", "a2"]);
  assert.deepEqual(result.data.map(row => row.id), ["a1", "a2"]);
  assert.throws(() => client.from("sa_attendance").in("id", ["a1,a2"]), /invalid_in_filter/);
});


test("adapter supports the scalar PostgREST filters implemented by the Worker", async () => {
  const fake = fakeFetch({
    "/auth/login": () => new Response(JSON.stringify({
      ok: true, token: "H".repeat(48),
      user: { id: "manager-1", role: "manager", class_scope: [] }
    })),
    "/rest/v1/sa_activities": ({ url }) => {
      const query = new URL(url).searchParams;
      assert.equal(query.get("score"), "gte.10");
      assert.equal(query.get("date"), "lte.1405/09/13");
      assert.equal(query.get("subject"), "ilike.%رضا%");
      return new Response("[]");
    },
    "/rest/v1/sa_attendance": ({ url }) => {
      assert.equal(new URL(url).searchParams.get("notice_approved"), "is.true");
      return new Response("[]");
    },
    "/rest/v1/sa_discipline": ({ url }) => {
      assert.equal(new URL(url).searchParams.get("status"), "neq.absent");
      assert.equal(new URL(url).searchParams.get("approved_at"), "is.null");
      return new Response("[]");
    }
  });
  const client = createStandbyClient({ baseUrl: "https://standby.example.workers.dev", fetchImpl: fake.fetchImpl });
  await client.login("manager", "secret");
  const activities = await client.from("sa_activities").select("*")
    .gte("score", 10).lte("date", "1405/09/13").ilike("subject", "%رضا%");
  const attendance = await client.from("sa_attendance").select("*").is("notice_approved", true);
  const discipline = await client.from("sa_discipline").select("*").neq("status", "absent").is("approved_at", null);
  assert.deepEqual(activities.data, []);
  assert.deepEqual(attendance.data, []);
  assert.deepEqual(discipline.data, []);
});

test("adapter rejects unsafe scalar filter values before network calls", async () => {
  const fake = fakeFetch({});
  const client = createStandbyClient({ baseUrl: "https://standby.example.workers.dev", fetchImpl: fake.fetchImpl });
  const query = client.from("sa_attendance");
  assert.throws(() => query.gte("score", "10\\u0000"));
  assert.throws(() => query.is("status", "maybe"), /invalid_is_filter/);
  assert.equal(fake.calls.length, 0);
});
