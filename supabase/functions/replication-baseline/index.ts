import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BASELINE_SECRET = Deno.env.get("REPLICATION_BASELINE_SECRET") || "";
const HMAC_SECRET = Deno.env.get("REPLICATION_HMAC_SECRET") || "";
const TARGET_BASE_URL = Deno.env.get("REPLICATION_TARGET_BASE_URL") || "";
const SOURCE_ID = Deno.env.get("REPLICATION_SOURCE_ID") || "supabase-school-primary";
const AUTHORITY_EPOCH = Number(Deno.env.get("REPLICATION_AUTHORITY_EPOCH") || "1");
const PAGE_SIZE = 250;
const CHUNK_ROWS = 25;
const MAX_CHUNK_BYTES = 180 * 1024;

const TABLES = [
  "sa_achievements",
  "sa_activities",
  "sa_attendance",
  "sa_class_homework",
  "sa_class_homework_feedback",
  "sa_classes",
  "sa_competencies",
  "sa_discipline",
  "sa_documents",
  "sa_evaluations",
  "sa_finance",
  "sa_homework_feedback",
  "sa_homework_tasks",
  "sa_messages",
  "sa_scores",
  "sa_shared_inbox_files",
  "sa_student_guidance",
  "sa_students",
  "sa_teacher_parent_link_permission",
  "sa_users",
  "sa_weekly_schedules",
].sort();

const SELECTS: Record<string, string> = {
  sa_users: "id,username,full_name,role,class_ids,created_at",
  sa_shared_inbox_files: "id,teacher_username,teacher_name,class_ids,class_names,file_name,storage_path,mime_type,file_size,title,source,status,created_at,updated_at",
  sa_teacher_parent_link_permission: "id,enabled,updated_by,updated_at",
};

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function constantTimeEqual(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

function stableJson(value: any): string {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort()
      .map(key => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function base64url(bytes: ArrayBuffer) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function sha256(value: string) {
  return base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

function stripSensitive(value: any): any {
  if (Array.isArray(value)) return value.map(stripSensitive);
  if (!value || typeof value !== "object") return value;
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (/password|token|secret|authorization|credential|service[_-]?role|api[_-]?key/i.test(key)) continue;
    output[key] = stripSensitive(item);
  }
  return output;
}

async function signature(timestamp: string, raw: string) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(HMAC_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return "v1=" + base64url(await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(timestamp + "." + raw),
  ));
}

async function postSigned(path: string, body: unknown) {
  const raw = JSON.stringify(body);
  if (new TextEncoder().encode(raw).byteLength > MAX_CHUNK_BYTES && path.endsWith("/chunk")) {
    throw new Error("baseline chunk exceeds configured transfer limit");
  }
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signed = await signature(timestamp, raw);
  const response = await fetch(TARGET_BASE_URL.replace(/\/$/, "") + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Replication-Timestamp": timestamp,
      "X-Replication-Signature": signed,
    },
    body: raw,
    signal: AbortSignal.timeout(20000),
  });
  const text = await response.text();
  let result: any;
  try { result = JSON.parse(text); } catch { throw new Error("backup returned invalid JSON"); }
  if (!response.ok || result?.ok !== true) {
    throw new Error("backup rejected " + path + " with HTTP " + response.status +
      (result?.error ? " (" + String(result.error).slice(0, 100) + ")" : ""));
  }
  return result;
}

async function transferTable(baselineId: string, tableName: string) {
  let lastId: string | null = null;
  let pageNumber = 0;
  let totalRows = 0;
  const tableHashEntries: Array<{ row_id: string; row_hash: string }> = [];

  while (true) {
    let query = admin.from(tableName).select(SELECTS[tableName] || "*")
      .order("id", { ascending: true }).limit(PAGE_SIZE);
    if (lastId !== null) query = query.gt("id", lastId);
    const result: any = await query;
    if (result.error) throw new Error("could not read baseline table " + tableName);
    const page: any[] = result.data || [];
    if (!page.length) break;

    for (let offset = 0; offset < page.length; offset += CHUNK_ROWS) {
      const slice = page.slice(offset, offset + CHUNK_ROWS);
      const rows = slice.map((sourceRow: any) => {
        const payload = stripSensitive(sourceRow);
        const rowId = String(payload.id);
        return { row_id: rowId, payload };
      });
      const rowHashes = await Promise.all(rows.map(row => sha256(stableJson(row.payload))));
      for (let i = 0; i < rows.length; i++) {
        tableHashEntries.push({ row_id: rows[i].row_id, row_hash: rowHashes[i] });
      }
      const chunkId = "chunk-" + String(pageNumber).padStart(8, "0") + "-" +
        String(Math.floor(offset / CHUNK_ROWS)).padStart(4, "0");
      await postSigned("/replication/baseline/chunk", {
        schema_version: 1,
        source_id: SOURCE_ID,
        authority_epoch: AUTHORITY_EPOCH,
        baseline_id: baselineId,
        table_name: tableName,
        chunk_id: chunkId,
        rows,
      });
      totalRows += rows.length;
    }

    lastId = String(page[page.length - 1].id);
    pageNumber++;
    if (page.length < PAGE_SIZE) break;
  }

  return { table_name: tableName, expected_rows: totalRows, expected_hash: await sha256(tableHashEntries.sort((a,b) => a.row_id < b.row_id ? -1 : a.row_id > b.row_id ? 1 : 0).map(x => x.row_id + ":" + x.row_hash).join("\n") + (tableHashEntries.length ? "\n" : "")) };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  if (!BASELINE_SECRET || BASELINE_SECRET.length < 32 ||
      !HMAC_SECRET || HMAC_SECRET.length < 32 || !TARGET_BASE_URL ||
      !Number.isSafeInteger(AUTHORITY_EPOCH) || AUTHORITY_EPOCH < 1) {
    return reply({ error: "baseline_not_configured" }, 503);
  }
  if (!constantTimeEqual(req.headers.get("x-replication-baseline-secret") || "", BASELINE_SECRET)) {
    return reply({ error: "unauthorized" }, 401);
  }

  const baselineId = crypto.randomUUID();
  try {
    await postSigned("/replication/baseline/begin", {
      schema_version: 1,
      source_id: SOURCE_ID,
      authority_epoch: AUTHORITY_EPOCH,
      baseline_id: baselineId,
      tables: TABLES,
    });

    const manifest = [];
    for (const tableName of TABLES) {
      manifest.push(await transferTable(baselineId, tableName));
    }
    manifest.sort((a,b) => a.table_name < b.table_name ? -1 : a.table_name > b.table_name ? 1 : 0);
    const manifestHash = await sha256(stableJson(manifest));

    await postSigned("/replication/baseline/manifest", {
      schema_version: 1,
      source_id: SOURCE_ID,
      authority_epoch: AUTHORITY_EPOCH,
      baseline_id: baselineId,
      tables: manifest,
      manifest_hash: manifestHash,
    });
    const completed = await postSigned("/replication/baseline/complete", {
      schema_version: 1,
      source_id: SOURCE_ID,
      authority_epoch: AUTHORITY_EPOCH,
      baseline_id: baselineId,
    });

    return reply({
      ok: true,
      baseline_id: baselineId,
      tables: manifest.length,
      rows: manifest.reduce((sum, item) => sum + item.expected_rows, 0),
      baseline_complete: completed.baseline_complete === true,
      api_ready: false,
      teacher_traffic_enabled: false,
    });
  } catch (error) {
    console.error("replication-baseline", error instanceof Error ? error.message : "unknown");
    return reply({ ok: false, baseline_id: baselineId, error: "baseline_transfer_failed" }, 502);
  }
});
