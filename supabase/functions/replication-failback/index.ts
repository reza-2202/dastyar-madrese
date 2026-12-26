import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const FAILBACK_SECRET = Deno.env.get("REPLICATION_FAILBACK_SECRET") || "";
const HMAC_SECRET = Deno.env.get("REPLICATION_HMAC_SECRET") || "";
const TARGET_BASE_URL = Deno.env.get("REPLICATION_TARGET_BASE_URL") || "";
const BACKUP_SOURCE_ID = "cloudflare-school-backup";
const MAX_LOOPS = 20;
const BATCH_SIZE = 50;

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

function base64url(bytes: ArrayBuffer) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function sign(timestamp: string, rawBody: string) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(HMAC_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(timestamp + "." + rawBody),
  );
  return "v1=" + base64url(signature);
}

async function callBackup(body: unknown) {
  const raw = JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await sign(timestamp, raw);
  const response = await fetch(TARGET_BASE_URL.replace(/\/$/, "") + "/replication/failback", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Replication-Timestamp": timestamp,
      "X-Replication-Signature": signature,
    },
    body: raw,
    signal: AbortSignal.timeout(15000),
  });
  const text = await response.text();
  let result: any;
  try { result = JSON.parse(text); } catch { throw new Error("backup_returned_invalid_json"); }
  if (!response.ok || result?.ok !== true) {
    throw new Error("backup_failback_action_failed:" + response.status);
  }
  return result;
}

async function failback(authorityEpoch: number) {
  const statusResult = await admin.rpc("sa_replication_failback_status", {
    p_authority_epoch: authorityEpoch,
  });
  if (statusResult.error || !Array.isArray(statusResult.data) || !statusResult.data[0]) {
    throw new Error("could_not_read_failback_authority_status");
  }
  let authority = statusResult.data[0];

  // If Supabase already completed the handoff but the final D1 acknowledgement
  // was interrupted, only finish the idempotent D1 transition on this retry.
  if (authority.authority_mode === "primary" &&
      Number(authority.authority_epoch) === authorityEpoch + 1) {
    const backup = await callBackup({
      schema_version: 1, source_id: BACKUP_SOURCE_ID, authority_epoch: authorityEpoch,
      action: "complete", new_authority_epoch: authorityEpoch + 1,
    });
    return { ok: true, resumed_after_primary_handoff: true, backup_authority: backup };
  }

  if (authority.authority_mode === "backup_active") {
    const begun = await admin.rpc("sa_replication_begin_failback", {
      p_authority_epoch: authorityEpoch,
    });
    if (begun.error || begun.data !== true) throw new Error("could_not_fence_primary_for_failback");
  } else if (authority.authority_mode !== "failback" ||
             Number(authority.authority_epoch) !== authorityEpoch) {
    throw new Error("authority_state_does_not_allow_failback");
  }

  await callBackup({
    schema_version: 1, source_id: BACKUP_SOURCE_ID, authority_epoch: authorityEpoch, action: "start",
  });

  let totalEvents = 0;
  let appliedNow = 0;
  for (let loop = 0; loop < MAX_LOOPS; loop++) {
    const claim = await callBackup({
      schema_version: 1, source_id: BACKUP_SOURCE_ID, authority_epoch: authorityEpoch,
      action: "claim", limit: BATCH_SIZE,
    });
    totalEvents = Number(claim.total_events || 0);
    const events: any[] = claim.events || [];

    if (!events.length) {
      if (Number(claim.remaining || 0) > 0) {
        return {
          ok: false, pending: true, remaining: Number(claim.remaining),
          applied_this_run: appliedNow, total_events: totalEvents,
        };
      }
      break;
    }

    const cleanEvents = events.map(({ lock_token: _lock, ...event }) => event);
    const applied = await admin.rpc("sa_replication_apply_backup_batch", {
      p_authority_epoch: authorityEpoch,
      p_events: cleanEvents,
    });
    if (applied.error || !Array.isArray(applied.data) || !applied.data[0]) {
      await callBackup({
        schema_version: 1, source_id: BACKUP_SOURCE_ID, authority_epoch: authorityEpoch,
        action: "ack", success: false,
        error: "primary_replay_failed",
        events: events.map((event: any) => ({ event_id: event.event_id, lock_token: event.lock_token })),
      }).catch(() => undefined);
      throw new Error("primary_replay_failed");
    }

    const ack = await callBackup({
      schema_version: 1, source_id: BACKUP_SOURCE_ID, authority_epoch: authorityEpoch,
      action: "ack", success: true,
      events: events.map((event: any) => ({ event_id: event.event_id, lock_token: event.lock_token })),
    });
    if (Number(ack.acknowledged) !== events.length) throw new Error("failback_ack_count_mismatch");
    appliedNow += events.length;
  }

  const finalClaim = await callBackup({
    schema_version: 1, source_id: BACKUP_SOURCE_ID, authority_epoch: authorityEpoch,
    action: "claim", limit: 1,
  });
  totalEvents = Number(finalClaim.total_events || totalEvents);
  if (Number(finalClaim.remaining || 0) !== 0 || (finalClaim.events || []).length !== 0) {
    return {
      ok: false, pending: true, remaining: Number(finalClaim.remaining || 0),
      applied_this_run: appliedNow, total_events: totalEvents,
    };
  }

  const finished = await admin.rpc("sa_replication_finish_failback", {
    p_authority_epoch: authorityEpoch,
    p_expected_events: totalEvents,
  });
  if (finished.error || finished.data !== true) throw new Error("primary_failback_handoff_failed");

  const backup = await callBackup({
    schema_version: 1, source_id: BACKUP_SOURCE_ID, authority_epoch: authorityEpoch,
    action: "complete", new_authority_epoch: authorityEpoch + 1,
  });
  return {
    ok: true,
    applied_this_run: appliedNow,
    total_events: totalEvents,
    new_authority_epoch: authorityEpoch + 1,
    backup_authority: backup,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  if (!FAILBACK_SECRET || FAILBACK_SECRET.length < 32 ||
      !HMAC_SECRET || HMAC_SECRET.length < 32 || !TARGET_BASE_URL) {
    return reply({ error: "failback_not_configured" }, 503);
  }
  if (!constantTimeEqual(req.headers.get("x-replication-failback-secret") || "", FAILBACK_SECRET)) {
    return reply({ error: "unauthorized" }, 401);
  }
  let body: any;
  try { body = await req.json(); } catch { return reply({ error: "invalid_json" }, 400); }
  const epoch = body?.authority_epoch;
  if (!Number.isSafeInteger(epoch) || epoch < 1) return reply({ error: "invalid_authority_epoch" }, 400);

  try {
    const result = await failback(epoch);
    return reply(result, result.pending ? 202 : 200);
  } catch (error) {
    console.error("replication-failback", error instanceof Error ? error.message : "unknown");
    return reply({ ok: false, error: "failback_replay_failed" }, 502);
  }
});
