import { json } from "./replication-ingest.js";

const MAX_OBJECT_BYTES = 15 * 1024 * 1024;
const ALLOWED_BUCKETS = new Set(["student-photos", "teacher-documents", "teacher-shared-inbox"]);
const MIME_BY_BUCKET = {
  "student-photos": new Set(["image/jpeg"]),
  "teacher-documents": new Set([
    "application/pdf", "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "image/jpeg", "image/png"
  ]),
  "teacher-shared-inbox": new Set([
    "application/pdf", "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "image/jpeg", "image/png", "text/plain"
  ])
};

function hex(bytes) {
  return [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join("");
}
async function digest(bytes) {
  return hex(await crypto.subtle.digest("SHA-256", bytes));
}
function safeEqual(a, b) {
  const left = new TextEncoder().encode(String(a));
  const right = new TextEncoder().encode(String(b));
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}
async function signedRequestValid(request, env, fields) {
  if (typeof env.REPLICATION_HMAC_SECRET !== "string" || env.REPLICATION_HMAC_SECRET.length < 32 ||
      typeof env.REPLICATION_SOURCE_ID !== "string" || !env.REPLICATION_SOURCE_ID.trim()) return false;
  const timestamp = request.headers.get("X-Replication-Timestamp") || "";
  const supplied = request.headers.get("X-Replication-Signature") || "";
  if (!/^\d{10}$/.test(timestamp) ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) return false;
  const canonical = [timestamp, env.REPLICATION_SOURCE_ID, ...fields].join("\n");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.REPLICATION_HMAC_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(canonical)));
  return safeEqual(signature, supplied);
}
function validObjectKey(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 1024 &&
    !value.startsWith("/") && !value.includes("\\") &&
    value.split("/").every(part => part && part !== "." && part !== ".." && !/[\u0000-\u001f]/.test(part));
}
async function currentAuthority(DB, epoch, source) {
  const state = await DB.prepare(
    "SELECT authority_epoch,authority_mode,replication_source_id FROM school_migration_state WHERE id=1"
  ).first();
  return !!state && state.authority_mode === "standby" &&
    Number(state.authority_epoch) === epoch && state.replication_source_id === source;
}
async function readBounded(request) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (!Number.isSafeInteger(length) || length < 0 || length > MAX_OBJECT_BYTES) return null;
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_OBJECT_BYTES || (length && bytes.byteLength !== length)) return null;
  return new Uint8Array(bytes);
}

export async function handleStorageReplication(request, env, origin = "", action = "") {
  if (!env.DB || !env.BACKUP_BUCKET) return json({ ok: false, error: "storage_replication_not_configured" }, 503, origin);
  let bodyBytes = null;
  if (action === "put") {
    bodyBytes = await readBounded(request);
    if (!bodyBytes) return json({ ok: false, error: "invalid_or_oversized_object" }, 413, origin);
  }
  const bucket = request.headers.get("X-Storage-Bucket") || "";
  const objectKey = request.headers.get("X-Storage-Key") || "";
  const eventId = request.headers.get("X-Storage-Event-Id") || "";
  const revision = Number(request.headers.get("X-Storage-Revision"));
  const epoch = Number(request.headers.get("X-Authority-Epoch"));
  const contentType = (request.headers.get("Content-Type") || "application/octet-stream").split(";")[0].trim().toLowerCase();
  const expectedHash = (request.headers.get("X-Storage-SHA256") || "").toLowerCase();
  if (!ALLOWED_BUCKETS.has(bucket) || !validObjectKey(objectKey) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId) ||
      !Number.isSafeInteger(revision) || revision < 1 ||
      !Number.isSafeInteger(epoch) || epoch < 1 ||
      (action === "put" && (!MIME_BY_BUCKET[bucket].has(contentType) || !/^[a-f0-9]{64}$/.test(expectedHash)))) {
    return json({ ok: false, error: "invalid_storage_replication_metadata" }, 400, origin);
  }
  const fields = [String(epoch), action, bucket, objectKey, eventId, String(revision),
    action === "put" ? expectedHash : "-", action === "put" ? contentType : "-"];
  if (!await signedRequestValid(request, env, fields)) {
    return json({ ok: false, error: "invalid_storage_signature" }, 401, origin);
  }
  if (!await currentAuthority(env.DB, epoch, env.REPLICATION_SOURCE_ID)) {
    return json({ ok: false, error: "storage_replication_fenced" }, 409, origin);
  }
  if (action === "put" && await digest(bodyBytes) !== expectedHash) {
    return json({ ok: false, error: "storage_hash_mismatch" }, 422, origin);
  }

  const prior = await env.DB.prepare(
    "SELECT event_id,source_revision,content_sha256,is_deleted FROM school_storage_mirror WHERE bucket_name=? AND object_key=?"
  ).bind(bucket, objectKey).first();
  if (prior && Number(prior.source_revision) > revision) {
    return json({ ok: false, error: "stale_storage_revision" }, 409, origin);
  }
  if (prior && Number(prior.source_revision) === revision) {
    if (prior.event_id !== eventId || prior.content_sha256 !== (action === "put" ? expectedHash : null) ||
        Number(prior.is_deleted) !== (action === "delete" ? 1 : 0)) {
      return json({ ok: false, error: "storage_revision_conflict" }, 409, origin);
    }
    return json({ ok: true, idempotent: true, revision }, 200, origin);
  }

  const storageKey = bucket + "/" + objectKey;
  if (action === "put") {
    await env.BACKUP_BUCKET.put(storageKey, bodyBytes, {
      httpMetadata: { contentType },
      customMetadata: { source: env.REPLICATION_SOURCE_ID, sha256: expectedHash, eventId, revision: String(revision) }
    });
  } else if (action === "delete") {
    await env.BACKUP_BUCKET.delete(storageKey);
  } else {
    return json({ ok: false, error: "unknown_storage_action" }, 404, origin);
  }

  await env.DB.prepare(`
    INSERT INTO school_storage_mirror
      (bucket_name,object_key,event_id,source_revision,content_sha256,content_type,byte_size,is_deleted,updated_at)
    VALUES (?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(bucket_name,object_key) DO UPDATE SET
      event_id=excluded.event_id,source_revision=excluded.source_revision,
      content_sha256=excluded.content_sha256,content_type=excluded.content_type,
      byte_size=excluded.byte_size,is_deleted=excluded.is_deleted,updated_at=CURRENT_TIMESTAMP
    WHERE excluded.source_revision > school_storage_mirror.source_revision
  `).bind(bucket, objectKey, eventId, revision,
    action === "put" ? expectedHash : null, action === "put" ? contentType : null,
    action === "put" ? bodyBytes.byteLength : 0, action === "delete" ? 1 : 0).run();

  const saved = await env.DB.prepare(
    "SELECT event_id,source_revision,is_deleted FROM school_storage_mirror WHERE bucket_name=? AND object_key=?"
  ).bind(bucket, objectKey).first();
  if (!saved || saved.event_id !== eventId || Number(saved.source_revision) !== revision ||
      Number(saved.is_deleted) !== (action === "delete" ? 1 : 0)) {
    return json({ ok: false, error: "storage_manifest_commit_failed" }, 503, origin);
  }
  return json({ ok: true, event_id: eventId, revision, deleted: action === "delete" }, 200, origin);
}

export default { fetch: handleStorageReplication };
