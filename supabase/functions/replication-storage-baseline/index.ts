import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const BASELINE_SECRET = Deno.env.get("REPLICATION_STORAGE_BASELINE_SECRET") || "";
const HMAC_SECRET = Deno.env.get("REPLICATION_HMAC_SECRET") || "";
const TARGET_BASE_URL = Deno.env.get("REPLICATION_TARGET_BASE_URL") || "";
const SOURCE_ID = Deno.env.get("REPLICATION_SOURCE_ID") || "supabase-school-primary";
const AUTHORITY_EPOCH = Number(Deno.env.get("REPLICATION_AUTHORITY_EPOCH") || "1");
const PAGE_SIZE = 500;
const MAX_OBJECTS = 10000;
const MAX_OBJECT_BYTES = 15 * 1024 * 1024;
const BUCKETS = ["student-photos", "teacher-documents", "teacher-shared-inbox"];

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
function equal(a: string, b: string) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
function hex(bytes: ArrayBuffer | Uint8Array) {
  return [...new Uint8Array(bytes instanceof ArrayBuffer ? bytes : bytes.buffer)]
    .map(x => x.toString(16).padStart(2, "0")).join("");
}
async function sha256(bytes: Uint8Array | string) {
  const input = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  // Copy into a fresh ArrayBuffer-backed view for current Deno WebCrypto types.
  const digestInput = new Uint8Array(input.byteLength);
  digestInput.set(input);
  return hex(await crypto.subtle.digest("SHA-256", digestInput.buffer));
}
function uuidFromHex(value: string) {
  const chars = value.slice(0, 32).split("");
  chars[12] = "4";
  chars[16] = ((parseInt(chars[16], 16) & 3) | 8).toString(16);
  const raw = chars.join("");
  return raw.slice(0,8)+"-"+raw.slice(8,12)+"-"+raw.slice(12,16)+"-"+raw.slice(16,20)+"-"+raw.slice(20);
}
async function sign(timestamp: string, fields: string[]) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(HMAC_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key,
    new TextEncoder().encode([timestamp, SOURCE_ID, ...fields].join("\n"))));
}
function contentTypeFor(path: string, metadata: Record<string, unknown> | null) {
  const candidate = typeof metadata?.mimetype === "string" ? metadata.mimetype.toLowerCase() : "";
  if (candidate) return candidate.split(";")[0].trim();
  const ext = path.split(".").pop()?.toLowerCase();
  const known: Record<string,string> = {
    jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",mp4:"video/mp4",pdf:"application/pdf",
    doc:"application/msword",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls:"application/vnd.ms-excel",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    txt:"text/plain"
  };
  return known[ext || ""] || "application/octet-stream";
}
async function listBucket(bucket: string) {
  const output: Array<{ key: string; metadata: Record<string, unknown> | null }> = [];
  const visit = async (prefix: string): Promise<void> => {
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await admin.storage.from(bucket).list(prefix, {
        limit: PAGE_SIZE, offset, sortBy: { column: "name", order: "asc" },
      });
      if (error) throw new Error("storage_list_failed:" + bucket);
      const items = data || [];
      for (const item of items) {
        const key = prefix ? prefix + "/" + item.name : item.name;
        if (item.id === null && !item.metadata) await visit(key);
        else output.push({ key, metadata: item.metadata || null });
        if (output.length > MAX_OBJECTS) throw new Error("storage_object_limit_exceeded");
      }
      if (items.length < PAGE_SIZE) break;
    }
  };
  await visit("");
  return output.sort((a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}
async function uploadObject(bucket: string, key: string, metadata: Record<string, unknown> | null, baselineId: string, revision: number) {
  const { data, error } = await admin.storage.from(bucket).download(key);
  if (error || !data) throw new Error("storage_download_failed:" + bucket + "/" + key);
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.byteLength > MAX_OBJECT_BYTES) {
    throw new Error("storage_object_size_rejected:" + bucket + "/" + key);
  }
  const contentType = contentTypeFor(key, metadata);
  const hash = await sha256(bytes);
  const eventId = uuidFromHex(await sha256(baselineId + "\n" + bucket + "\n" + key + "\n" + hash));
  const fields = [String(AUTHORITY_EPOCH), "put", baselineId, bucket, key, eventId,
    String(revision), hash, contentType];
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await sign(timestamp, fields);
  const response = await fetch(TARGET_BASE_URL.replace(/\/$/, "") + "/replication/storage/put", {
    method: "PUT",
    headers: {
      "Content-Type": contentType,
      "X-Replication-Timestamp": timestamp,
      "X-Replication-Signature": signature,
      "X-Storage-Bucket": bucket,
      "X-Storage-Key": key,
      "X-Storage-Event-Id": eventId,
      "X-Storage-Revision": String(revision),
      "X-Storage-SHA256": hash,
      "X-Storage-Baseline-Id": baselineId,
      "X-Authority-Epoch": String(AUTHORITY_EPOCH),
    },
    body: bytes,
    signal: AbortSignal.timeout(30000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true) throw new Error("storage_receiver_rejected:" + response.status);
  return { bucket, key, hash, size: bytes.byteLength };
}
async function completeBaseline(baselineId: string, objects: Array<{bucket:string;key:string;hash:string;size:number}>) {
  const ordered = await Promise.all(objects.map(async item => ({
    item,
    orderKey: await sha256(item.bucket + "\n" + item.key),
  })));
  ordered.sort((a,b) => a.orderKey < b.orderKey ? -1 : a.orderKey > b.orderKey ? 1 : 0);
  const canonical = ordered.map(({item:x}) =>
    x.bucket + "\n" + x.key + "\n" + x.hash + "\n" + String(x.size) + "\n").join("");
  const manifestHash = await sha256(canonical);
  const body = {
    baseline_id: baselineId,
    authority_epoch: AUTHORITY_EPOCH,
    expected_count: objects.length,
    manifest_hash: manifestHash,
  };
  const fields = [String(AUTHORITY_EPOCH), "complete", baselineId, String(objects.length), manifestHash];
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await sign(timestamp, fields);
  const response = await fetch(TARGET_BASE_URL.replace(/\/$/, "") + "/replication/storage/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Replication-Timestamp": timestamp, "X-Replication-Signature": signature },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.storage_complete !== true) throw new Error("storage_baseline_verification_failed");
  return result;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SERVICE_ROLE || BASELINE_SECRET.length < 32 ||
      HMAC_SECRET.length < 32 || !TARGET_BASE_URL ||
      !Number.isSafeInteger(AUTHORITY_EPOCH) || AUTHORITY_EPOCH < 1) {
    return reply({ error: "storage_baseline_not_configured" }, 503);
  }
  if (!equal(req.headers.get("x-replication-storage-baseline-secret") || "", BASELINE_SECRET)) {
    return reply({ error: "unauthorized" }, 401);
  }
  const baselineId = crypto.randomUUID();
  const revision = Date.now();
  const transferred: Array<{bucket:string;key:string;hash:string;size:number}> = [];
  try {
    for (const bucket of BUCKETS) {
      const listed = await listBucket(bucket);
      for (const object of listed) transferred.push(await uploadObject(bucket, object.key, object.metadata, baselineId, revision));
    }
    const result = await completeBaseline(baselineId, transferred);
    return reply({ ok: true, baseline_id: baselineId, objects: transferred.length,
      bytes: transferred.reduce((sum,x)=>sum+x.size,0), storage_complete: result.storage_complete,
      note: "Initial snapshot only; continuous storage change replication is not enabled." });
  } catch (error) {
    console.error("replication-storage-baseline", error instanceof Error ? error.message : "unknown");
    return reply({ ok: false, baseline_id: baselineId, transferred: transferred.length,
      error: "storage_baseline_transfer_failed", storage_complete: false }, 502);
  }
});
