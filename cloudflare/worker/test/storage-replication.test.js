import test from "node:test";
import assert from "node:assert/strict";
import { handleStorageReplication, handleStorageBaselineComplete } from "../src/storage-replication.js";

const SECRET = "storage-replication-unit-test-secret-at-least-32";
const SOURCE = "supabase-school-primary";
const OBJECT = new TextEncoder().encode("small test document");
const EVENT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BASELINE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function fakeEnvironment() {
  const rows = new Map();
  const objects = new Map();
  const DB = {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() {
          if (sql.includes("FROM school_migration_state")) {
            return { authority_epoch: 7, authority_mode: "standby", replication_source_id: SOURCE };
          }
          const key = args[0] + "/" + args[1];
          return rows.get(key) || null;
        },
        async run() {
          const [bucket, key, eventId, revision, hash, type, size, deleted, baselineId] = args;
          rows.set(bucket + "/" + key, {
            bucket_name: bucket, object_key: key, event_id: eventId,
            source_revision: revision, content_sha256: hash, baseline_id: baselineId,
            content_type: type, byte_size: size, is_deleted: deleted
          });
          return { meta: { changes: 1 } };
        }
      };
    }
  };
  const BACKUP_BUCKET = {
    async put(key, value, options) {
      objects.set(key, { value: new Uint8Array(value), options });
    },
    async delete(key) { objects.delete(key); }
  };
  return { env: { DB, BACKUP_BUCKET, REPLICATION_HMAC_SECRET: SECRET,
    REPLICATION_SOURCE_ID: SOURCE }, rows, objects };
}

async function makeRequest(action, options = {}) {
  const bytes = options.bytes || new Uint8Array();
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
  const hash = [...new Uint8Array(hashBuffer)].map(x => x.toString(16).padStart(2, "0")).join("");
  const timestamp = String(Math.floor(Date.now() / 1000));
  const fields = ["7", action, BASELINE, options.bucket || "teacher-documents",
    options.key || "folder/report.pdf", options.eventId || EVENT,
    String(options.revision ?? 1), action === "put" ? (options.hash || hash) : "-",
    action === "put" ? (options.type || "application/pdf") : "-"];
  const canonical = [timestamp, SOURCE, ...fields].join("\n");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signatureBytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(canonical));
  const signature = [...new Uint8Array(signatureBytes)].map(x => x.toString(16).padStart(2, "0")).join("");
  const headers = {
    "X-Replication-Timestamp": timestamp,
    "X-Replication-Signature": signature,
    "X-Storage-Bucket": fields[3],
    "X-Storage-Key": fields[4],
    "X-Storage-Event-Id": fields[5],
    "X-Storage-Revision": fields[6],
    "X-Storage-Baseline-Id": fields[2],
    "X-Authority-Epoch": "7"
  };
  if (action === "put") {
    headers["Content-Type"] = fields[8];
    headers["X-Storage-SHA256"] = fields[7];
  }
  return new Request("https://backup.test/replication/storage/" + action, {
    method: action === "put" ? "PUT" : "POST", headers,
    ...(action === "put" ? { body: bytes } : {})
  });
}

test("signed put verifies content hash and writes R2 plus D1 manifest", async () => {
  const state = fakeEnvironment();
  const response = await handleStorageReplication(await makeRequest("put", { bytes: OBJECT }), state.env, "", "put");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
  assert.equal(state.objects.has("teacher-documents/folder/report.pdf"), true);
  assert.equal(state.rows.get("teacher-documents/folder/report.pdf").byte_size, OBJECT.byteLength);
});


test("accepts live bucket MIME types for WEBP and teacher-document MP4 with signed payloads", async () => {
  const cases = [
    { bucket: "teacher-documents", type: "image/webp", key: "folder/image.webp" },
    { bucket: "teacher-documents", type: "video/mp4", key: "folder/video.mp4" },
    { bucket: "teacher-shared-inbox", type: "image/webp", key: "folder/image.webp" }
  ];
  for (const item of cases) {
    const state = fakeEnvironment();
    const response = await handleStorageReplication(await makeRequest("put", {
      bytes: OBJECT, bucket: item.bucket, type: item.type, key: item.key
    }), state.env, "", "put");
    assert.equal(response.status, 200, item.bucket + " " + item.type);
  }
});

test("does not allow MP4 in buckets whose live policy excludes video", async () => {
  const state = fakeEnvironment();
  const response = await handleStorageReplication(await makeRequest("put", {
    bytes: OBJECT, bucket: "teacher-shared-inbox", type: "video/mp4", key: "folder/video.mp4"
  }), state.env, "", "put");
  assert.equal(response.status, 400);
  assert.equal(state.objects.size, 0);
});


test("enforces the live per-bucket size limits, including 256 KiB student photos", async () => {
  const tooLargePhoto = new Uint8Array(256 * 1024 + 1);
  const state = fakeEnvironment();
  const response = await handleStorageReplication(await makeRequest("put", {
    bytes: tooLargePhoto, bucket: "student-photos", type: "image/jpeg", key: "student/photo.jpg"
  }), state.env, "", "put");
  assert.equal(response.status, 413);
  assert.equal(state.objects.size, 0);
});

test("rejects MIME types not present in the live Supabase bucket policy", async () => {
  const cases = [
    { bucket: "teacher-documents", type: "application/vnd.ms-excel", key: "report.xls" },
    { bucket: "teacher-shared-inbox", type: "text/plain", key: "note.txt" },
    { bucket: "teacher-shared-inbox", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", key: "report.xlsx" }
  ];
  for (const item of cases) {
    const state = fakeEnvironment();
    const response = await handleStorageReplication(await makeRequest("put", {
      bytes: OBJECT, ...item
    }), state.env, "", "put");
    assert.equal(response.status, 400, item.bucket + " " + item.type);
    assert.equal(state.objects.size, 0);
  }
});

test("rejects path traversal and content hash mismatch before R2 writes", async () => {
  const state = fakeEnvironment();
  let response = await handleStorageReplication(await makeRequest("put", { bytes: OBJECT, key: "../secret.pdf" }), state.env, "", "put");
  assert.equal(response.status, 400);
  response = await handleStorageReplication(await makeRequest("put", { bytes: OBJECT, hash: "0".repeat(64) }), state.env, "", "put");
  assert.equal(response.status, 422);
  assert.equal(state.objects.size, 0);
});

test("same object revision is idempotent and older revisions are rejected", async () => {
  const state = fakeEnvironment();
  let response = await handleStorageReplication(await makeRequest("put", { bytes: OBJECT }), state.env, "", "put");
  assert.equal(response.status, 200);
  response = await handleStorageReplication(await makeRequest("put", { bytes: OBJECT }), state.env, "", "put");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).idempotent, true);
  response = await handleStorageReplication(await makeRequest("put", { bytes: OBJECT, revision: 0,
    eventId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }), state.env, "", "put");
  assert.equal(response.status, 400);
});

test("delete is signed, versioned and leaves a tombstone manifest", async () => {
  const state = fakeEnvironment();
  await handleStorageReplication(await makeRequest("put", { bytes: OBJECT }), state.env, "", "put");
  const response = await handleStorageReplication(await makeRequest("delete", {
    revision: 2, eventId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
  }), state.env, "", "delete");
  assert.equal(response.status, 200);
  assert.equal(state.objects.size, 0);
  assert.equal(state.rows.get("teacher-documents/folder/report.pdf").is_deleted, 1);
});

test("refuses operation when R2 is unavailable", async () => {
  const state = fakeEnvironment();
  delete state.env.BACKUP_BUCKET;
  const response = await handleStorageReplication(await makeRequest("put", { bytes: OBJECT }), state.env, "", "put");
  assert.equal(response.status, 503);
});

async function makeCompletionRequest(objects, options = {}) {
  const baselineId = BASELINE;
  const ordered = await Promise.all(objects.map(async item => ({
    item,
    orderKey: [...new Uint8Array(await crypto.subtle.digest("SHA-256",
      new TextEncoder().encode(item.bucket_name + "\n" + item.object_key)))]
      .map(x => x.toString(16).padStart(2, "0")).join("")
  })));
  ordered.sort((a,b) => a.orderKey < b.orderKey ? -1 : a.orderKey > b.orderKey ? 1 : 0);
  const canonical = ordered.map(({item:x}) =>
    x.bucket_name + "\n" + x.object_key + "\n" + x.content_sha256 + "\n" + String(x.byte_size) + "\n").join("");
  const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  const hash = [...new Uint8Array(hashBuffer)].map(x => x.toString(16).padStart(2, "0")).join("");
  const body = { baseline_id: baselineId, authority_epoch: 7, expected_count: objects.length,
    manifest_hash: options.hash || hash };
  const timestamp = String(Math.floor(Date.now() / 1000));
  const fields = ["7", "complete", baselineId, String(objects.length), body.manifest_hash];
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signatureBytes = await crypto.subtle.sign("HMAC", key,
    new TextEncoder().encode([timestamp, SOURCE, ...fields].join("\n")));
  const signature = [...new Uint8Array(signatureBytes)].map(x => x.toString(16).padStart(2, "0")).join("");
  return new Request("https://backup.test/replication/storage/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Replication-Timestamp": timestamp,
      "X-Replication-Signature": signature },
    body: JSON.stringify(body)
  });
}

function completionEnvironment(objects) {
  const state = { authority_epoch: 7, authority_mode: "standby",
    replication_source_id: SOURCE, storage_complete: 0 };
  const baselines = new Map();
  const DB = {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() {
          if (sql.includes("FROM school_storage_baselines")) {
            const row = baselines.get(args[0]);
            return row ? { source_id: row[1], authority_epoch: row[2], expected_count: row[3],
              expected_manifest_hash: row[4], status: "complete" } : null;
          }
          return state;
        },
        async all() { return { results: objects.filter(x => x.baseline_id === args[0]) }; },
        async run() {
          if (sql.includes("INSERT INTO school_storage_baselines")) baselines.set(args[0], args);
          if (sql.includes("UPDATE school_migration_state SET storage_complete=1")) state.storage_complete = 1;
          return { meta: { changes: 1 } };
        }
      };
    },
    async batch(statements) { for (const statement of statements) await statement.run(); }
  };
  const BACKUP_BUCKET = {
    async head(key) {
      const row = objects.find(x => x.bucket_name + "/" + x.object_key === key);
      return row ? { size: row.byte_size, customMetadata: { sha256: row.content_sha256 } } : null;
    }
  };
  return { env: { DB, BACKUP_BUCKET, REPLICATION_HMAC_SECRET: SECRET,
    REPLICATION_SOURCE_ID: SOURCE }, state, baselines };
}

test("storage baseline is marked complete only after count, R2 metadata and manifest hash verify", async () => {
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", OBJECT))]
    .map(x => x.toString(16).padStart(2, "0")).join("");
  const objects = [{ bucket_name: "teacher-documents", object_key: "folder/report.pdf",
    content_sha256: hash, byte_size: OBJECT.byteLength, baseline_id: BASELINE }];
  const state = completionEnvironment(objects);
  const response = await handleStorageBaselineComplete(await makeCompletionRequest(objects), state.env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).storage_complete, true);
  assert.equal(state.state.storage_complete, 1);
});

test("an empty storage baseline can complete and is verified as an empty manifest", async () => {
  const state = completionEnvironment([]);
  const response = await handleStorageBaselineComplete(await makeCompletionRequest([]), state.env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).verified_objects, 0);
  assert.equal(state.state.storage_complete, 1);
});

test("storage baseline hash mismatch never opens the storage readiness gate", async () => {
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", OBJECT))]
    .map(x => x.toString(16).padStart(2, "0")).join("");
  const objects = [{ bucket_name: "teacher-documents", object_key: "folder/report.pdf",
    content_sha256: hash, byte_size: OBJECT.byteLength, baseline_id: BASELINE }];
  const state = completionEnvironment(objects);
  const response = await handleStorageBaselineComplete(await makeCompletionRequest(objects, { hash: "0".repeat(64) }), state.env);
  assert.equal(response.status, 409);
  assert.equal(state.state.storage_complete, 0);
});
