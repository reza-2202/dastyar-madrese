import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BASELINE_SECRET = Deno.env.get("REPLICATION_BASELINE_SECRET") || "";
const VERIFY_SECRET = Deno.env.get("REPLICATION_VERIFY_SECRET") || "";
const HMAC_SECRET = Deno.env.get("REPLICATION_HMAC_SECRET") || "";
const TARGET_BASE_URL = Deno.env.get("REPLICATION_TARGET_BASE_URL") || "";
const SOURCE_ID = Deno.env.get("REPLICATION_SOURCE_ID") || "supabase-school-primary";
const AUTHORITY_EPOCH = Number(Deno.env.get("REPLICATION_AUTHORITY_EPOCH") || "1");
const PAGE_SIZE = 250;
const CHUNK_ROWS = 25;
const MAX_CHUNK_BYTES = 180 * 1024;

const TABLES = [
  "profiles","sa_achievements","sa_activities","sa_attendance","sa_class_homework",
  "sa_class_homework_feedback","sa_classes","sa_competencies","sa_discipline",
  "sa_evaluations","sa_homework_feedback","sa_homework_tasks","sa_messages",
  "sa_scores","sa_student_guidance","sa_students","sa_users","sa_weekly_schedules",
  "teacher_entries",
].sort();

const SELECTS: Record<string, string> = {
  profiles: "id,full_name,role,class_name,created_at",
  sa_achievements: "id,student_id,class_id,kind,status,title,category,reason,source_section,source_record_id,created_by,created_by_username,created_role,target_teacher_username,reviewed_by,reviewed_at,decision_text,award_type,medal_level,created_at,updated_at,date,manager_hidden,manager_hidden_by,manager_hidden_at",
  sa_activities: "id,student_id,class_id,type,subject,weekday,date,level,notes,recorded_by,created_at,score,teacher_group",
  sa_attendance: "id,student_id,class_id,date,status,recorded_by,created_at,weekday,notice_approved,notice_approved_by,notice_approved_at",
  sa_class_homework: "id,class_id,class_name,title,items,assigned_by,assigned_username,assigned_at,due_date,active,created_at,updated_at",
  sa_class_homework_feedback: "id,task_id,class_id,student_id,status,comment,teacher_username,teacher_name,created_at",
  sa_classes: "id,label,grade,section,teacher_name,teacher_user",
  sa_competencies: "id,student_id,name,level",
  sa_discipline: "id,student_id,class_id,date,weekday,details,created_by,created_role,status,approved_by,approved_at,decision_text,created_at,category,feedback,invite_date,invite_time",
  sa_evaluations: "id,student_id,class_id,month,subject,weekday,date,score,level,notes,recorded_by,created_at",
  sa_homework_feedback: "id,task_id,student_id,class_id,status,comment,next_step,teacher_username,teacher_name,created_at",
  sa_homework_tasks: "id,guidance_id,student_id,class_id,source_type,source_id,subject,homework,guidance,duration,assigned_by,assigned_role,assigned_at,due_date,active,created_at,updated_at,completed_at,completed_by,completed_role",
  sa_messages: "id,sender_name,sender_username,sender_role,message_text,created_at,kind,recipient_usernames,class_ids,class_labels,share_enabled,read_by,from_user,to_user,body",
  sa_scores: "id,student_id,subject,score,level,updated_at",
  sa_student_guidance: "id,student_id,class_id,source_type,source_id,month,subject,guidance,homework,duration,created_by,created_role,created_at,updated_at",
  sa_students: "id,first_name,last_name,code,class_id,father_name,created_at,nationality,birth_date",
  sa_users: "id,username,full_name,role,class_ids,created_at",
  sa_weekly_schedules: "id,class_id,owner,owner_name,updated_at,slots,created_at",
  teacher_entries: "id,teacher_id,entry_type,entry_date,student_name,subject,details,created_at",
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
    if (/(password|token|secret|authorization|credential|service[_-]?role|api[_-]?key|photo|image|certificate|file|storage|audio|video|media|attachment|path|url)/i.test(key)) continue;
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
  const tableHashEntries: Array<{ row_id: string; row_revision: number; row_hash: string }> = [];

  while (true) {
    const { data, error } = await admin.rpc("sa_replication_read_baseline_chunk", {
      p_baseline_id: baselineId,
      p_table_name: tableName,
      p_after_id: lastId,
      p_limit: PAGE_SIZE,
    });
    if (error) throw new Error("could_not_read_consistent_baseline_table:" + tableName);
    const page: any[] = data || [];
    if (!page.length) break;

    for (let offset = 0; offset < page.length; offset += CHUNK_ROWS) {
      const slice = page.slice(offset, offset + CHUNK_ROWS);
      const rows = slice.map((sourceRow: any) => {
        const payload = stripSensitive(sourceRow.payload);
        const rowId = String(sourceRow.row_id);
        if (!payload || String(payload.id) !== rowId) {
          throw new Error("baseline_snapshot_row_key_mismatch:" + tableName);
        }
        const rowRevision = Number(sourceRow.row_revision);
        if (!Number.isSafeInteger(rowRevision) || rowRevision < 0) {
          throw new Error("baseline_snapshot_row_revision_invalid:" + tableName);
        }
        return { row_id: rowId, row_revision: rowRevision, payload };
      });
      const rowHashes = await Promise.all(rows.map(row => sha256(stableJson(row.payload))));
      for (let i = 0; i < rows.length; i++) {
        tableHashEntries.push({ row_id: rows[i].row_id, row_revision: rows[i].row_revision, row_hash: rowHashes[i] });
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

    lastId = String(page[page.length - 1].row_id);
    pageNumber++;
    if (page.length < PAGE_SIZE) break;
  }

  return {
    table_name: tableName,
    expected_rows: totalRows,
    expected_hash: await sha256(
      tableHashEntries.sort((a,b) => a.row_id < b.row_id ? -1 : a.row_id > b.row_id ? 1 : 0)
        .map(x => x.row_id + ":" + x.row_revision + ":" + x.row_hash).join("\n") + (tableHashEntries.length ? "\n" : "")
    ),
  };
}

async function deriveWorkerCredential(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", hash: "SHA-256", salt, iterations: 310000,
  }, key, 256);
  return {
    password_hash: base64url(bits),
    password_salt: base64url(salt.buffer),
    password_kdf: "PBKDF2-SHA256",
    password_iterations: 310000,
  };
}

async function mirrorBaselineAuthUsers() {
  const { data, error } = await admin.from("sa_users")
    .select("id,username,full_name,password,role,class_ids,auth_revision")
    .order("id", { ascending: true });
  if (error) throw new Error("could_not_read_baseline_auth_users");
  const rows: any[] = data || [];
  for (let offset = 0; offset < rows.length; offset += 50) {
    const users = [];
    for (const row of rows.slice(offset, offset + 50)) {
      const username = typeof row.username === "string" ? row.username.trim() : "";
      const password = typeof row.password === "string" ? row.password : "";
      const displayName = typeof row.full_name === "string" && row.full_name.trim()
        ? row.full_name.trim() : username;
      const sourceRevision = Number(row.auth_revision);
      const role = row.role === "admin" ? "manager" : row.role;
      const classScope = Array.isArray(row.class_ids) ? row.class_ids.map(String) : [];
      if (!username || !password || !displayName || displayName.length > 160 ||
          !Number.isSafeInteger(sourceRevision) || sourceRevision < 1 ||
          !["manager", "teacher"].includes(role) ||
          classScope.length > 100 || classScope.some((value: string) => !value || value.length > 128)) {
        throw new Error("baseline_auth_user_not_eligible");
      }
      users.push({
        user_id: String(row.id),
        action: "upsert",
        source_revision: sourceRevision,
        username,
        display_name: displayName,
        role,
        class_scope: classScope,
        enabled: true,
        ...(await deriveWorkerCredential(password)),
      });
    }
    if (users.length) {
      await postSigned("/replication/auth-users", {
        schema_version: 1,
        source_id: SOURCE_ID,
        authority_epoch: AUTHORITY_EPOCH,
        users,
      });
    }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  if (!BASELINE_SECRET || BASELINE_SECRET.length < 32 ||
      !VERIFY_SECRET || VERIFY_SECRET.length < 32 ||
      !HMAC_SECRET || HMAC_SECRET.length < 32 || !TARGET_BASE_URL ||
      !Number.isSafeInteger(AUTHORITY_EPOCH) || AUTHORITY_EPOCH < 1) {
    return reply({ error: "baseline_not_configured" }, 503);
  }
  if (!constantTimeEqual(req.headers.get("x-replication-baseline-secret") || "", BASELINE_SECRET)) {
    return reply({ error: "unauthorized" }, 401);
  }

  let baselineId = "";
  try {
    const snapshot = await admin.rpc("sa_replication_create_fenced_baseline_snapshot");
    if (snapshot.error || typeof snapshot.data !== "string") {
      throw new Error("could_not_create_consistent_baseline_snapshot");
    }
    baselineId = snapshot.data;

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

    // Passwords are never included in the baseline row payloads. Build
    // PBKDF2 credential mirrors separately and complete this before readiness.
    await mirrorBaselineAuthUsers();

    // Require the source verifier to prove every outbox event from the fenced
    // snapshot boundary through a fresh watermark is applied on D1. The Worker
    // persists this signed proof and refuses baseline completion without it.
    const verifyResponse = await fetch(SUPABASE_URL.replace(/\/$/, "") + "/functions/v1/replication-verify-watermark", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + SERVICE_ROLE,
        "apikey": SERVICE_ROLE,
        "x-replication-verify-secret": VERIFY_SECRET,
      },
      body: JSON.stringify({ baseline_id: baselineId, authority_epoch: AUTHORITY_EPOCH }),
      signal: AbortSignal.timeout(120000),
    });
    const verifyResult = await verifyResponse.json().catch(() => null);
    if (!verifyResponse.ok || verifyResult?.ok !== true ||
        verifyResult?.exact_source_event_set_proven !== true || verifyResult?.proof_recorded !== true) {
      throw new Error("exact_source_watermark_proof_failed");
    }

    const completed = await postSigned("/replication/baseline/complete", {
      schema_version: 1,
      source_id: SOURCE_ID,
      authority_epoch: AUTHORITY_EPOCH,
      baseline_id: baselineId,
    });
    const finish = await admin.rpc("sa_replication_finish_baseline_snapshot", {
      p_baseline_id: baselineId,
      p_success: true,
    });
    if (finish.error) throw new Error("could_not_finalize_source_baseline_snapshot");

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
    if (baselineId) {
      try {
        await admin.rpc("sa_replication_finish_baseline_snapshot", {
          p_baseline_id: baselineId,
          p_success: false,
        });
      } catch {
        // Keep the original baseline failure response; cleanup is best effort.
      }
    }
    console.error("replication-baseline", error instanceof Error ? error.message : "unknown");
    return reply({ ok: false, baseline_id: baselineId || null, error: "baseline_transfer_failed" }, 502);
  }
});
