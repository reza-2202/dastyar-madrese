import { transformAuthSourceUser } from "./auth-user-transform.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error("assertEquals failed: " + JSON.stringify(actual) + " !== " + JSON.stringify(expected));
  }
}
function assertNotEquals(actual: unknown, expected: unknown) {
  if (actual === expected) throw new Error("assertNotEquals failed");
}
async function assertRejects(action: () => Promise<unknown>, message: string) {
  try { await action(); } catch (error) {
    if (error instanceof Error && error.message === message) return;
    throw new Error("unexpected rejection: " + String(error));
  }
  throw new Error("expected rejection: " + message);
}

const fixture = (overrides: Record<string, unknown> = {}) => ({
  id: "teacher-1",
  username: "teacher.one",
  full_name: "معلم نمونه",
  password: "Synthetic-Only-Password-2026",
  role: "teacher",
  class_ids: ["class-1"],
  auth_revision: 7,
  ...overrides,
});

function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

Deno.test("transforms a synthetic legacy account into a PBKDF2-only standby record", async () => {
  const source = fixture();
  const result = await transformAuthSourceUser(source);
  const salt = decodeBase64Url(result.password_salt);
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(String(source.password)), "PBKDF2", false, ["deriveBits"],
  );
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBuffer, iterations: 310000 }, key, 256,
  );
  const binary = String.fromCharCode(...new Uint8Array(bits));
  const expected = btoa(binary).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");

  assertEquals(result.user_id, "teacher-1");
  assertEquals(result.username, "teacher.one");
  assertEquals(result.display_name, "معلم نمونه");
  assertEquals(result.role, "teacher");
  assertEquals(result.class_scope, ["class-1"]);
  assertEquals(result.source_revision, 7);
  assertEquals(result.password_kdf, "PBKDF2-SHA256");
  assertEquals(result.password_iterations, 310000);
  assertEquals(result.password_hash, expected);
  assertEquals(salt.length, 16);
  assertEquals(Object.hasOwn(result, "password"), false);
  assertEquals(JSON.stringify(result).includes(String(source.password)), false);
});

Deno.test("uses a fresh salt for each account snapshot transform", async () => {
  const first = await transformAuthSourceUser(fixture());
  const second = await transformAuthSourceUser(fixture());
  assertNotEquals(first.password_salt, second.password_salt);
  assertNotEquals(first.password_hash, second.password_hash);
});

Deno.test("maps the legacy admin role to manager without copying source secrets", async () => {
  const result = await transformAuthSourceUser(fixture({ role: "admin", class_ids: [] }));
  assertEquals(result.role, "manager");
  assertEquals(result.class_scope, []);
  assertEquals(Object.hasOwn(result, "password"), false);
});

Deno.test("rejects malformed or incomplete source account records", async () => {
  await assertRejects(() => transformAuthSourceUser(fixture({ id: "" })), "invalid_user_id");
  await assertRejects(() => transformAuthSourceUser(fixture({ username: "" })), "invalid_source_credential_record");
  await assertRejects(() => transformAuthSourceUser(fixture({ password: "" })), "invalid_source_credential_record");
  await assertRejects(() => transformAuthSourceUser(fixture({ password: "x".repeat(257) })), "invalid_source_credential_record");
  await assertRejects(() => transformAuthSourceUser(fixture({ full_name: "x".repeat(161) })), "invalid_display_name");
  await assertRejects(() => transformAuthSourceUser(fixture({ auth_revision: 0 })), "auth_revision_missing");
  await assertRejects(() => transformAuthSourceUser(fixture({ role: "student" })), "unsupported_school_role");
  await assertRejects(() => transformAuthSourceUser(fixture({ class_ids: "not-json" })), "invalid_class_scope");
});
