import { parseAssignedClassIds } from "./class-assignment-audit.ts";

const KDF = "PBKDF2-SHA256";
const ITERATIONS = 310000;

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
}

/**
 * Convert one legacy school account into a credential-safe standby record.
 * The legacy password is consumed only in this trusted server-side function;
 * it is never copied into the returned object or replication payload.
 */
export async function transformAuthSourceUser(source: Record<string, unknown>) {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    throw new Error("invalid_source_user");
  }
  if ((typeof source.id !== "string" && typeof source.id !== "number") ||
      !String(source.id).trim() || String(source.id).length > 256) {
    throw new Error("invalid_user_id");
  }
  if (typeof source.username !== "string" || !source.username.trim() ||
      source.username.trim().length > 128 ||
      typeof source.password !== "string" || source.password.length < 1 ||
      source.password.length > 256) {
    throw new Error("invalid_source_credential_record");
  }
  if (source.full_name !== undefined && source.full_name !== null &&
      (typeof source.full_name !== "string" || source.full_name.length > 160)) {
    throw new Error("invalid_display_name");
  }
  const revision = Number(source.auth_revision);
  if (!Number.isSafeInteger(revision) || revision < 1) {
    throw new Error("auth_revision_missing");
  }
  const role = source.role === "admin" ? "manager" : source.role;
  if (role !== "manager" && role !== "teacher") {
    throw new Error("unsupported_school_role");
  }
  const classScope = parseAssignedClassIds(source.class_ids);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(source.password), "PBKDF2", false, ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
    key,
    256,
  );

  return {
    user_id: String(source.id),
    action: "upsert" as const,
    source_revision: revision,
    username: source.username.trim(),
    display_name: typeof source.full_name === "string" ? source.full_name.trim() : "",
    password_hash: base64url(new Uint8Array(bits)),
    password_salt: base64url(salt),
    password_kdf: KDF,
    password_iterations: ITERATIONS,
    role,
    class_scope: classScope,
    enabled: true as const,
  };
}
