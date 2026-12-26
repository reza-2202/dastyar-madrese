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
    event_seq: Number(row.event_seq),
    schema_version: Number(row.schema_version),
    occurred_at: row.occurred_at,
    payload: row.payload,
  };
}

function targetBaseUrl() {
  const configured = Deno.env.get("REPLICATION_TARGET_BASE_URL") || "";
  if (configured) return configured.replace(/\/$/, "");
  return TARGET_URL.replace(/\/replication\/ingest\/?$/, "").replace(/\/$/, "");
}

async function postSigned(path: string, envelope: unknown) {
  const raw = JSON.stringify(envelope);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await sign(timestamp, raw);
  const response = await fetch(targetBaseUrl() + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Replication-Timestamp": timestamp,
      "X-Replication-Signature": signature,
    },
    body: raw,
    signal: AbortSignal.timeout(15000),
  });
  const responseText = await response.text();
  let result: any = null;
  try { result = JSON.parse(responseText); } catch { /* reject below */ }
  if (!response.ok || result?.ok !== true) {
    throw new Error("replication receiver rejected " + path + " with HTTP " + response.status);
  }
  return result;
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

    const epochs = new Set(rows.map(x => Number(x.authority_epoch)));
    if (epochs.size !== 1) {
      await acknowledge(rows, false, "mixed authority epochs in one batch");
      return reply({ ok: false, error: "mixed_authority_epochs" }, 409);
    }

    const epoch = Number(rows[0].authority_epoch);
    const chunks: any[][] = [];
    let current: any[] = [];
    for (const row of rows) {
      const candidate = [...current, row];
      const candidateEnvelope = {
        schema_version: 1,
        source_id: SOURCE_ID,
        authority_epoch: epoch,
        events: candidate.map(encodeEvent),
      };
      const candidateBytes = new TextEncoder().encode(JSON.stringify(candidateEnvelope)).byteLength;
      if (candidateBytes > MAX_BATCH_BYTES && current.length) {
        chunks.push(current);
        current = [row];
      } else if (candidateBytes > MAX_BATCH_BYTES) {
        await acknowledge([row], false, "single replication event exceeds receiver limit");
        continue;
      } else {
        current = candidate;
      }
    }
    if (current.length) chunks.push(current);

    let delivered = 0;
    let receiverAccepted = 0;
    let receiverDuplicates = 0;
    for (let index = 0; index < chunks.length; index++) {
      const chunk = chunks[index];
      const envelope = {
        schema_version: 1,
        source_id: SOURCE_ID,
        authority_epoch: epoch,
        events: chunk.map(encodeEvent),
      };
      try {
        const result = await postSigned("/replication/ingest", envelope);
        receiverAccepted += Number(result.accepted || 0);
        receiverDuplicates += Number(result.duplicates || 0);
      } catch {
        await acknowledge(chunk, false, "backup receiver rejected");
        for (const unsent of chunks.slice(index + 1)) {
          await acknowledge(unsent, false, "previous replication chunk failed");
        }
        return reply({ ok: false, claimed: rows.length, delivered, error: "receiver_rejected" }, 502);
      }

      await acknowledge(chunk, true);
      delivered += chunk.length;
    }

    const deferred = rows.length - chunks.reduce((total, chunk) => total + chunk.length, 0);
    return reply({
      ok: deferred === 0 && delivered === rows.length,
      claimed: rows.length,
      delivered,
      deferred,
      receiver_accepted: receiverAccepted,
      receiver_duplicates: receiverDuplicates,
    }, deferred === 0 ? 200 : 207);
  } catch (error) {
    console.error("replication-dispatch", error instanceof Error ? error.message : "unknown");
    return reply({ error: "replication_dispatch_failed" }, 500);
  }
});
