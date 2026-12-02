import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DISPATCH_SECRET = Deno.env.get("REPLICATION_DISPATCH_SECRET") || "";
const HMAC_SECRET = Deno.env.get("REPLICATION_HMAC_SECRET") || "";
const TARGET_URL = Deno.env.get("REPLICATION_TARGET_URL") || "";
const SOURCE_ID = Deno.env.get("REPLICATION_SOURCE_ID") || "supabase-school-primary";
const BATCH_SIZE = 10;
const MAX_BATCH_BYTES = 220 * 1024;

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

function encodeEvent(row: any) {
  return {
    event_id: row.event_id,
    table_name: row.table_name,
    row_id: row.row_id,
    operation: row.operation,
    row_revision: Number(row.row_revision),
    schema_version: Number(row.schema_version),
    occurred_at: row.occurred_at,
    payload: row.payload,
  };
}

async function acknowledge(events: any[], success: boolean, error = "") {
  if (!events.length) return;
  const { error: ackError } = await admin.rpc("sa_replication_ack_batch", {
    p_event_ids: events.map(x => x.event_id),
    p_lock_tokens: events.map(x => x.lock_token),
    p_success: success,
    p_error: error.slice(0, 400),
  });
  if (ackError) throw new Error("replication acknowledgement failed");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  if (!DISPATCH_SECRET || DISPATCH_SECRET.length < 32 ||
      !HMAC_SECRET || HMAC_SECRET.length < 32 || !TARGET_URL) {
    return reply({ error: "replication_dispatch_not_configured" }, 503);
  }
  if (!constantTimeEqual(req.headers.get("x-replication-dispatch-secret") || "", DISPATCH_SECRET)) {
    return reply({ error: "unauthorized" }, 401);
  }

  try {
    const { data: claimed, error: claimError } = await admin.rpc("sa_replication_claim_batch", {
      p_limit: BATCH_SIZE,
    });
    if (claimError) throw new Error("could_not_claim_replication_batch");
    const rows = Array.isArray(claimed) ? claimed : [];
    if (!rows.length) return reply({ ok: true, claimed: 0, delivered: 0 });

    const events = rows.map(encodeEvent);
    const envelope = {
      schema_version: 1,
      source_id: SOURCE_ID,
      authority_epoch: Number(rows[0].authority_epoch),
      events,
    };
    const raw = JSON.stringify(envelope);
    if (new TextEncoder().encode(raw).byteLength > MAX_BATCH_BYTES) {
      // Do not acknowledge oversized batches as delivered. Their lease expires
      // and the dispatcher retries; operational alerting can identify the row.
      await acknowledge(rows, false, "replication batch exceeds receiver limit");
      return reply({ ok: false, claimed: rows.length, error: "batch_too_large" }, 413);
    }
    if (rows.some(x => Number(x.authority_epoch) !== envelope.authority_epoch)) {
      await acknowledge(rows, false, "mixed authority epochs in one batch");
      return reply({ ok: false, error: "mixed_authority_epochs" }, 409);
    }

    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await sign(timestamp, raw);
    let response: Response;
    try {
      response = await fetch(TARGET_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Replication-Timestamp": timestamp,
          "X-Replication-Signature": signature,
        },
        body: raw,
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      await acknowledge(rows, false, "backup receiver network error");
      return reply({ ok: false, claimed: rows.length, error: "receiver_unreachable" }, 502);
    }

    const responseText = await response.text();
    let result: any = null;
    try { result = JSON.parse(responseText); } catch { /* invalid receiver response */ }
    if (!response.ok || result?.ok !== true) {
      await acknowledge(rows, false, "backup receiver rejected batch: HTTP " + response.status);
      return reply({ ok: false, claimed: rows.length, error: "receiver_rejected_batch" }, 502);
    }

    await acknowledge(rows, true);
    return reply({
      ok: true,
      claimed: rows.length,
      delivered: rows.length,
      receiver_accepted: Number(result.accepted || 0),
      receiver_duplicates: Number(result.duplicates || 0),
    });
  } catch (error) {
    console.error("replication-dispatch", error instanceof Error ? error.message : "unknown");
    return reply({ error: "replication_dispatch_failed" }, 500);
  }
});
