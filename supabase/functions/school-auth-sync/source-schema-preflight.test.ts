import { assertAuthRevisionProbe } from "./source-schema-preflight.ts";

Deno.test("accepts a successful auth_revision probe with no users", async () => {
  await assertAuthRevisionProbe(new Response("[]", { status: 200 }));
});

Deno.test("accepts a successful auth_revision probe with rows", async () => {
  await assertAuthRevisionProbe(new Response('[{"auth_revision":1}]', { status: 200 }));
});

Deno.test("rejects a missing auth_revision source column before sync starts", async () => {
  let thrown = false;
  try {
    await assertAuthRevisionProbe(new Response(
      '{"code":"42703","message":"column auth_revision does not exist"}',
      { status: 400 },
    ));
  } catch (error) {
    thrown = error instanceof Error && error.message === "source_auth_revision_not_ready";
  }
  if (!thrown) throw new Error("expected source schema readiness failure");
});

Deno.test("rejects malformed probe response", async () => {
  let thrown = false;
  try {
    await assertAuthRevisionProbe(new Response("{}", { status: 200 }));
  } catch (error) {
    thrown = error instanceof Error && error.message === "source_auth_revision_probe_invalid";
  }
  if (!thrown) throw new Error("expected malformed probe to fail closed");
});
