import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VERIFY_SECRET = Deno.env.get("REPLICATION_VERIFY_SECRET") || "";
const HMAC_SECRET = Deno.env.get("REPLICATION_HMAC_SECRET") || "";
const TARGET_BASE_URL = (Deno.env.get("REPLICATION_TARGET_BASE_URL") || "").replace(/\/$/, "");
const MIGRATION_TOKEN = Deno.env.get("REPLICATION_MIGRATION_TOKEN") || "";
const SOURCE_ID = Deno.env.get("REPLICATION_SOURCE_ID") || "supabase-school-primary";
const PAGE_SIZE = 100;

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
function constantTimeEqual(a: string, b: string) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
function stableJson(value: any): string {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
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
async function signature(timestamp: string, raw: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(HMAC_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return "v1=" + base64url(await crypto.subtle.sign("HMAC", key,
    new TextEncoder().encode(timestamp + "." + raw)));
}
async function postPage(watermark: number, events: any[]) {
  const raw = JSON.stringify({ schema_version: 1, source_id: SOURCE_ID, watermark, events });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const response = await fetch(TARGET_BASE_URL + "/replication/watermark-manifest/page", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Replication-Timestamp": timestamp,
      "X-Replication-Signature": await signature(timestamp, raw) },
    body: raw,
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true || result?.page_match !== true) {
    throw new Error("receiver_manifest_page_mismatch");
  }
  return events.length;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ ok: false, error: "method_not_allowed" }, 405);
  if (!VERIFY_SECRET || VERIFY_SECRET.length < 32 || !HMAC_SECRET || HMAC_SECRET.length < 32 ||
      !TARGET_BASE_URL || !MIGRATION_TOKEN) {
    return reply({ ok: false, error: "watermark_verifier_not_configured" }, 503);
  }
  if (!constantTimeEqual(req.headers.get("x-replication-verify-secret") || "", VERIFY_SECRET)) {
    return reply({ ok: false, error: "unauthorized" }, 401);
  }
  let requestBody: any;
  try { requestBody = await req.json(); } catch { return reply({ ok: false, error: "invalid_json" }, 400); }
  const baselineId = typeof requestBody?.baseline_id === "string" ? requestBody.baseline_id : "";
  const authorityEpoch = Number(requestBody?.authority_epoch);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(baselineId) ||
      !Number.isSafeInteger(authorityEpoch) || authorityEpoch < 1) {
    return reply({ ok: false, error: "baseline_identity_required" }, 400);
  }

  try {
    // The source itself supplies the immutable start boundary for this active baseline.
    const { data: capturedStart, error: startError } = await admin.rpc(
      "sa_replication_baseline_start_watermark", { p_baseline_id: baselineId },
    );
    const snapshotStartEventSeq = Number(capturedStart);
    if (startError || !Number.isSafeInteger(snapshotStartEventSeq) || snapshotStartEventSeq < 0) {
      throw new Error("baseline_start_watermark_unavailable");
    }

    // Capture a fresh committed high-water mark under the source advisory-lock barrier.
    const { data: capturedWatermark, error: captureError } =
      await admin.rpc("sa_replication_capture_outbox_watermark");
    const watermark = Number(capturedWatermark);
    if (captureError || !Number.isSafeInteger(watermark) || watermark < 0) {
      throw new Error("could_not_capture_fenced_source_watermark");
    }
    const { data: statusRows, error: statusError } = await admin.rpc("sa_replication_watermark_status", {
      p_watermark: watermark,
    });
    if (statusError || !Array.isArray(statusRows) || statusRows.length !== 1) {
      throw new Error("source_watermark_status_unavailable");
    }
    const sourceStatus = statusRows[0];
    const expectedCount = Number(sourceStatus.total_events);
    if (!Number.isSafeInteger(expectedCount) || expectedCount < 0 ||
        Number(sourceStatus.pending_events) !== 0) {
      return reply({ ok: false, exact_source_event_set_proven: false,
        reason: "source_outbox_not_drained", source_status: sourceStatus }, 409);
    }

    let afterEventSeq = 0;
    let verifiedEvents = 0;
    while (true) {
      const { data, error } = await admin.rpc("sa_replication_read_watermark_manifest", {
        p_watermark: watermark, p_after_event_seq: afterEventSeq, p_limit: PAGE_SIZE,
      });
      if (error || !Array.isArray(data)) throw new Error("source_manifest_page_unavailable");
      if (!data.length) break;
      const events = data.map((row: any) => ({
        event_id: row.event_id,
        table_name: row.table_name,
        row_id: row.row_id,
        operation: row.operation,
        row_revision: Number(row.row_revision),
        event_seq: Number(row.event_seq),
        schema_version: Number(row.schema_version),
        occurred_at: row.occurred_at,
        payload: row.payload,
      }));
      if (events.some((event: any) => !Number.isSafeInteger(event.event_seq) ||
          event.event_seq <= afterEventSeq || event.event_seq > watermark)) {
        throw new Error("source_manifest_order_invalid");
      }
      const page = await Promise.all(events.map(async (event: any) => ({
        event_seq: event.event_seq,
        event_id: event.event_id,
        event_hash: await sha256(stableJson(event)),
      })));
      verifiedEvents += await postPage(watermark, page);
      afterEventSeq = events[events.length - 1].event_seq;
      if (data.length < PAGE_SIZE) break;
    }
    if (verifiedEvents !== expectedCount) throw new Error("source_manifest_count_mismatch");

    const inventoryUrl = TARGET_BASE_URL + "/replication/watermark-inventory?watermark=" +
      encodeURIComponent(String(watermark)) + "&expected_count=" + encodeURIComponent(String(expectedCount));
    const inventoryResponse = await fetch(inventoryUrl, {
      headers: { Authorization: "Bearer " + MIGRATION_TOKEN },
      signal: AbortSignal.timeout(15000),
    });
    const inventoryBody = await inventoryResponse.json().catch(() => null);
    const inventory = inventoryBody?.inventory;
    const exact = inventoryResponse.ok && inventoryBody?.ok === true &&
      inventory?.inventory_consistent === true && inventory?.count_matches_expected === true &&
      Number(inventory?.received_events) === expectedCount;
    if (!exact || watermark < snapshotStartEventSeq) return reply({ ok: false, exact_source_event_set_proven: false,
      verified_source_events: verifiedEvents, expected_source_events: expectedCount,
      receiver_inventory: inventory || null, snapshot_start_event_seq: snapshotStartEventSeq }, 409);

    const proofBody = {
      schema_version: 1, source_id: SOURCE_ID, baseline_id: baselineId,
      authority_epoch: authorityEpoch, snapshot_start_event_seq: snapshotStartEventSeq,
      watermark, expected_events: expectedCount,
    };
    const proofRaw = JSON.stringify(proofBody);
    const proofTimestamp = String(Math.floor(Date.now() / 1000));
    const proofResponse = await fetch(TARGET_BASE_URL + "/replication/watermark-manifest/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Replication-Timestamp": proofTimestamp,
        "X-Replication-Signature": await signature(proofTimestamp, proofRaw) },
      body: proofRaw,
      signal: AbortSignal.timeout(15000),
    });
    const proofResult = await proofResponse.json().catch(() => null);
    if (!proofResponse.ok || proofResult?.ok !== true || proofResult?.proof_recorded !== true) {
      throw new Error("receiver_rejected_exact_watermark_proof");
    }

    return reply({ ok: true, exact_source_event_set_proven: true, proof_recorded: true,
      baseline_id: baselineId, snapshot_start_event_seq: snapshotStartEventSeq, watermark,
      verified_source_events: verifiedEvents, source_pending_events: 0,
      receiver_inventory: inventory,
      baseline_complete_changed: false,
      note: "Exact outbox event-set catch-up is proven for this watermark only; baseline completion and teacher activation remain separately gated." });
  } catch (error) {
    return reply({ ok: false, exact_source_event_set_proven: false,
      error: error instanceof Error ? error.message : "watermark_verification_failed" }, 503);
  }
});
