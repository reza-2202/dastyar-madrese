const MAX_BODY_BYTES = 256 * 1024;
const MAX_EVENTS = 100;
const MAX_CLOCK_SKEW_SECONDS = 300;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}
function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function equal(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}
async function verifySignature(secret, timestamp, raw, supplied) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + raw));
  return equal("v1=" + b64url(sig), supplied);
}
function validEvent(e) {
  return e && typeof e.event_id === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(e.event_id) &&
    Number.isSafeInteger(e.source_seq) && e.source_seq > 0 &&
    typeof e.entity_id === "string" && e.entity_id.length > 0 && e.entity_id.length <= 256 &&
    Number.isSafeInteger(e.row_revision) && e.row_revision > 0 &&
    (e.operation === "upsert" || e.operation === "delete") &&
    (e.operation === "delete" ? e.payload === null : e.payload && typeof e.payload === "object" && !Array.isArray(e.payload)) &&
    e.schema_version === 1;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "school-replication-lab", production: false });
    }
    if (url.pathname !== "/lab/replication/events" || request.method !== "POST") return json({ ok: false, error: "not_found" }, 404);
    if (!env.DB || typeof env.REPLICATION_HMAC_SECRET !== "string" || env.REPLICATION_HMAC_SECRET.length < 32) {
      return json({ ok: false, error: "lab_receiver_not_configured" }, 503);
    }
    const timestamp = request.headers.get("X-Replication-Timestamp") || "";
    const signature = request.headers.get("X-Replication-Signature") || "";
    if (!/^\d{10}$/.test(timestamp) || Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) {
      return json({ ok: false, error: "invalid_timestamp" }, 401);
    }
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
    if (!await verifySignature(env.REPLICATION_HMAC_SECRET, timestamp, raw, signature)) {
      return json({ ok: false, error: "invalid_signature" }, 401);
    }
    let body;
    try { body = JSON.parse(raw); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
    if (!body || body.schema_version !== 1 || !Array.isArray(body.events) || body.events.length < 1 || body.events.length > MAX_EVENTS ||
        !body.events.every(validEvent)) return json({ ok: false, error: "invalid_event_batch" }, 400);
    const seenIds = new Set(), seenSeq = new Set();
    for (const e of body.events) {
      if (seenIds.has(e.event_id) || seenSeq.has(e.source_seq)) return json({ ok: false, error: "duplicate_in_batch" }, 400);
      seenIds.add(e.event_id); seenSeq.add(e.source_seq);
    }
    const results = [];
    for (const e of body.events) {
      const payload = e.operation === "upsert" ? JSON.stringify(e.payload) : null;
      const canonical = JSON.stringify({ event_id:e.event_id, source_seq:e.source_seq, entity_id:e.entity_id,
        operation:e.operation, row_revision:e.row_revision, schema_version:e.schema_version, payload:e.payload });
      const digest = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical)));
      const existing = await env.DB.prepare("SELECT event_hash,source_seq,entity_id,operation,row_revision FROM poc_replication_inbox WHERE event_id=?")
        .bind(e.event_id).first();
      if (existing) {
        if (existing.event_hash !== digest || Number(existing.source_seq) !== e.source_seq ||
            existing.entity_id !== e.entity_id || existing.operation !== e.operation ||
            Number(existing.row_revision) !== e.row_revision) return json({ ok:false, error:"event_id_conflict" }, 409);
        results.push({ event_id:e.event_id, duplicate:true });
        continue;
      }
      const batch = [
        env.DB.prepare("INSERT OR IGNORE INTO poc_replication_inbox(event_id,source_seq,entity_id,operation,row_revision,schema_version,payload_json,event_hash) VALUES(?,?,?,?,?,?,?,?)")
          .bind(e.event_id,e.source_seq,e.entity_id,e.operation,e.row_revision,1,payload,digest),
        env.DB.prepare("INSERT INTO poc_replication_rows(entity_id,row_revision,payload_json,is_deleted,last_event_id) VALUES(?,?,?,?,?) ON CONFLICT(entity_id) DO UPDATE SET row_revision=excluded.row_revision,payload_json=excluded.payload_json,is_deleted=excluded.is_deleted,last_event_id=excluded.last_event_id,updated_at=CURRENT_TIMESTAMP WHERE excluded.row_revision>poc_replication_rows.row_revision AND EXISTS (SELECT 1 FROM poc_replication_inbox WHERE event_id=? AND event_hash=?)")
          .bind(e.entity_id,e.row_revision,payload,e.operation==="delete"?1:0,e.event_id,e.event_id,digest),
        env.DB.prepare("WITH RECURSIVE contiguous(n) AS (SELECT last_contiguous_seq FROM poc_replication_cursor WHERE singleton_id=1 UNION ALL SELECT n+1 FROM contiguous WHERE EXISTS (SELECT 1 FROM poc_replication_inbox WHERE source_seq=contiguous.n+1)) UPDATE poc_replication_cursor SET last_contiguous_seq=(SELECT MAX(n) FROM contiguous) WHERE singleton_id=1")
      ];
      await env.DB.batch(batch);
      const accepted = await env.DB.prepare("SELECT event_hash,source_seq,entity_id,operation,row_revision FROM poc_replication_inbox WHERE event_id=?")
        .bind(e.event_id).first();
      if (!accepted || accepted.event_hash !== digest || Number(accepted.source_seq) !== e.source_seq) {
        return json({ ok:false, error:"sequence_or_event_conflict" }, 409);
      }
      results.push({ event_id:e.event_id, duplicate:false });
    }
    const cursor = await env.DB.prepare("SELECT last_contiguous_seq FROM poc_replication_cursor WHERE singleton_id=1").first();
    return json({ ok:true, accepted:results.length, duplicates:results.filter(x=>x.duplicate).length,
      last_contiguous_seq:Number(cursor?.last_contiguous_seq || 0), results });
  }
};
