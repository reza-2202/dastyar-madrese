function base64url(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/**
 * Sends already-read PostgreSQL outbox events to the isolated lab receiver.
 * The caller must fetch rows in source_seq order and acknowledge/advance its
 * local checkpoint only after this function returns an accepted response.
 */
export async function sendReplicationBatch({ endpoint, secret, events, fetchImpl = fetch, now = Date.now }) {
  if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) throw new Error("https_endpoint_required");
  if (typeof secret !== "string" || secret.length < 32) throw new Error("lab_secret_too_short");
  if (!Array.isArray(events) || events.length < 1 || events.length > 100) throw new Error("invalid_event_batch");
  const body = JSON.stringify({ schema_version: 1, events });
  const timestamp = String(Math.floor(now() / 1000));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + body));
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Replication-Timestamp": timestamp,
      "X-Replication-Signature": "v1=" + base64url(signature)
    },
    body
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) throw new Error("replication_delivery_failed:" + (result?.error || response.status));
  return result;
}
