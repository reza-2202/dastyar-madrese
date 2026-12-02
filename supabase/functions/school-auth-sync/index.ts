import { parseAssignedClassIds, validateTeacherClassAssignments } from "./class-assignment-audit.ts";
import { assertAuthRevisionProbe } from "./source-schema-preflight.ts";

// Trusted server-side bridge for the legacy sa_users.password login model.
// This function must never be called from the browser and must never log credentials.
// Required secrets:
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SCHOOL_WORKER_URL,
// SCHOOL_REPLICATION_HMAC_SECRET (same value as Worker REPLICATION_HMAC_SECRET),
// SCHOOL_REPLICATION_SOURCE_ID, SCHOOL_AUTHORITY_EPOCH, SCHOOL_AUTH_SYNC_SECRET.

const KDF = "PBKDF2-SHA256";
const ITERATIONS = 310000;
const PAGE_SIZE = 50;
const MAX_USERS = 500;

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
}

function trimTrailingSlashes(value: string): string {
  while (value.endsWith("/")) value = value.slice(0, -1);
  return value;
}

function safeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let difference = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    difference |= (left[i] || 0) ^ (right[i] || 0);
  }
  return difference === 0;
}

async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
    key,
    256,
  );
  return {
    password_hash: base64url(new Uint8Array(bits)),
    password_salt: base64url(salt),
    password_kdf: KDF,
    password_iterations: ITERATIONS,
  };
}


async function sign(secret: string, timestamp: string, raw: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(timestamp + "." + raw),
  );
  return "v1=" + base64url(new Uint8Array(signature));
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), {
      status: 405, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const syncSecret = Deno.env.get("SCHOOL_AUTH_SYNC_SECRET") || "";
  const supplied = request.headers.get("X-School-Auth-Sync-Secret") || "";
  if (syncSecret.length < 32 || !safeEqual(syncSecret, supplied)) {
    return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
      status: 401, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const supabaseUrl = trimTrailingSlashes(Deno.env.get("SUPABASE_URL") || "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const workerUrl = trimTrailingSlashes(Deno.env.get("SCHOOL_WORKER_URL") || "");
  const hmacSecret = Deno.env.get("SCHOOL_REPLICATION_HMAC_SECRET") || "";
  const sourceId = Deno.env.get("SCHOOL_REPLICATION_SOURCE_ID") || "";
  const authorityEpoch = Number(Deno.env.get("SCHOOL_AUTHORITY_EPOCH") || "1");
  if (!supabaseUrl || !serviceKey || !workerUrl || hmacSecret.length < 32 ||
      !sourceId || !Number.isSafeInteger(authorityEpoch) || authorityEpoch < 1) {
    return new Response(JSON.stringify({ ok: false, error: "auth_sync_not_configured" }), {
      status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  try {
    // Verify the live source has the revision column before allocating a sync
    // generation. A missing column must not create a partially-started lease.
    const authRevisionProbe = await fetch(
      supabaseUrl + "/rest/v1/sa_users?select=auth_revision&limit=1",
      { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
    );
    await assertAuthRevisionProbe(authRevisionProbe);

    let lastId: string | null = null;
    let sent = 0;
    const classesQuery = new URLSearchParams({
      select: "id,teacher_user,teacher_name",
      order: "id.asc",
      limit: "501",
    });
    const classesResponse = await fetch(
      supabaseUrl + "/rest/v1/sa_classes?" + classesQuery.toString(),
      { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
    );
    if (!classesResponse.ok) throw new Error("source_class_read_failed");
    const sourceClasses = await classesResponse.json();
    if (!Array.isArray(sourceClasses) || sourceClasses.length > 500) {
      throw new Error("source_class_catalog_invalid");
    }

    const syncId = crypto.randomUUID();

    async function sendSigned(path: string, envelope: Record<string, unknown>) {
      const raw = JSON.stringify(envelope);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = await sign(hmacSecret, timestamp, raw);
      const backupResponse = await fetch(workerUrl + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Replication-Timestamp": timestamp,
          "X-Replication-Signature": signature,
        },
        body: raw,
      });
      const result = await backupResponse.json().catch(() => null);
      if (!backupResponse.ok) throw new Error("backup_auth_sync_rejected");
      return result;
    }

    // Atomically allocate a monotonically increasing generation before reading
    // the source. Any older in-flight run is fenced from all later writes.
    const started = await sendSigned("/replication/auth-sync/start", {
      schema_version: 1,
      source_id: sourceId,
      authority_epoch: authorityEpoch,
      sync_id: syncId,
      start_only: true,
      final_batch: false,
      users: [],
    });
    const syncGeneration = Number(started?.sync_generation);
    if (!Number.isSafeInteger(syncGeneration) || syncGeneration < 1 || started?.sync_id !== syncId) {
      throw new Error("backup_auth_sync_generation_invalid");
    }

    async function sendBatch(users: unknown[], finalBatch: boolean) {
      await sendSigned("/replication/auth-users", {
        schema_version: 1,
        source_id: sourceId,
        authority_epoch: authorityEpoch,
        sync_id: syncId,
        sync_generation: syncGeneration,
        final_batch: finalBatch,
        users,
      });
    }

    while (true) {
      const query = new URLSearchParams({
        select: "id,username,full_name,password,role,class_ids,auth_revision",
        order: "id.asc",
        limit: String(PAGE_SIZE),
      });
      // Keyset pagination avoids skipping a live account if a prior row is
      // deleted while a multi-page auth snapshot is being mirrored.
      if (lastId !== null) query.set("id", "gt." + lastId);
      const sourceResponse = await fetch(
        supabaseUrl + "/rest/v1/sa_users?" + query.toString(),
        { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
      );
      if (!sourceResponse.ok) {
        return new Response(JSON.stringify({ ok: false, error: "source_read_failed" }), {
          status: 502, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }
      const sourceUsers = await sourceResponse.json();
      if (!Array.isArray(sourceUsers)) throw new Error("invalid_source_response");
      if (sent + sourceUsers.length > MAX_USERS) throw new Error("auth_user_safety_limit_exceeded");
      validateTeacherClassAssignments(sourceUsers, sourceClasses);

      // An empty final page is intentional when the source has exactly PAGE_SIZE
      // multiples. Only this marker permits the receiver to disable accounts
      // absent from the complete primary snapshot.
      if (sourceUsers.length === 0) {
        await sendBatch([], true);
        break;
      }

      const users = [];
      for (const source of sourceUsers) {
        if ((typeof source.id !== "string" && typeof source.id !== "number") ||
            !String(source.id).trim() || String(source.id).length > 256) throw new Error("invalid_user_id");
        if (typeof source.username !== "string" || typeof source.password !== "string" ||
            source.password.length < 1 || source.password.length > 256) {
          throw new Error("invalid_source_credential_record");
        }
        const revision = Number(source.auth_revision);
        if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("auth_revision_missing");
        const role = source.role === "admin" ? "manager" : source.role;
        if (role !== "manager" && role !== "teacher") throw new Error("unsupported_school_role");
        const credentials = await hashPassword(source.password);
        users.push({
          user_id: String(source.id),
          action: "upsert",
          source_revision: revision,
          username: source.username,
          ...credentials,
          role,
          class_scope: parseAssignedClassIds(source.class_ids),
          enabled: true,
        });
      }

      const finalBatch = sourceUsers.length < PAGE_SIZE;
      await sendBatch(users, finalBatch);
      sent += sourceUsers.length;
      lastId = String(sourceUsers[sourceUsers.length - 1].id);
      if (finalBatch) break;
    }

    return new Response(JSON.stringify({
      ok: true, users_synced: sent, destination: "standby",
      snapshot_complete: true,
    }), {
      status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    // Deliberately omit credentials, usernames, source rows and internal error details.
    return new Response(JSON.stringify({ ok: false, error: "auth_sync_failed" }), {
      status: 500, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
});
