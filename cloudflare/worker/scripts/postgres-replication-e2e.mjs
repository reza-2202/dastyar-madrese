// One-shot synthetic network rehearsal: the receiver D1 starts empty and is never reset here.
import assert from "node:assert/strict";
import pg from "pg";
import { sendReplicationBatch } from "../src/replication-lab-sender.js";

const endpoint = process.env.REPLICATION_LAB_ENDPOINT;
const secret = process.env.REPLICATION_LAB_HMAC_SECRET;
assert.ok(endpoint?.startsWith("https://"), "REPLICATION_LAB_ENDPOINT must be HTTPS");
assert.ok(secret && secret.length >= 32, "REPLICATION_LAB_HMAC_SECRET must be at least 32 characters");

const client = new pg.Client({ connectionString: process.env.PG_URL });
await client.connect();
try {
  await client.query("BEGIN");
  await client.query("CREATE EXTENSION IF NOT EXISTS pgcrypto");
  const fixture = await (await import("node:fs/promises")).readFile(
    new URL("../../d1/lab/20261201_postgres_source_fixture.sql", import.meta.url), "utf8"
  );
  await client.query(fixture);
  const { rows } = await client.query(`
    SELECT event_id, source_seq, entity_id, operation, row_revision, schema_version, payload
    FROM lab_replication_outbox ORDER BY source_seq
  `);
  assert.equal(rows.length, 3, "fixture must produce exactly insert/update/delete");
  assert.deepEqual(rows.map(x => x.operation), ["upsert", "upsert", "delete"]);
  const events = rows.map(x => ({
    event_id: x.event_id,
    source_seq: Number(x.source_seq),
    entity_id: x.entity_id,
    operation: x.operation,
    row_revision: Number(x.row_revision),
    schema_version: Number(x.schema_version),
    payload: x.payload
  }));
  await client.query("COMMIT");

  const first = await sendReplicationBatch({ endpoint, secret, events });
  assert.equal(first.ok, true);
  assert.equal(first.accepted, 3);
  assert.equal(first.last_contiguous_seq, 3);

  const replay = await sendReplicationBatch({ endpoint, secret, events });
  assert.equal(replay.ok, true);
  assert.equal(replay.duplicates, 3);
  assert.equal(replay.last_contiguous_seq, 3);

  const altered = structuredClone(events);
  altered[0].payload = { ...altered[0].payload, tampered: true };
  await assert.rejects(
    () => sendReplicationBatch({ endpoint, secret, events: [altered[0]] }),
    /replication_delivery_failed:event_id_conflict|replication_delivery_failed:409/
  );

  const sourceCheck = await client.query("SELECT COUNT(*)::int AS rows FROM lab_source_rows");
  assert.equal(sourceCheck.rows[0].rows, 0, "synthetic source row should have been deleted");
  console.log(JSON.stringify({
    ok: true,
    postgresOutboxEvents: events.length,
    operations: events.map(x => x.operation),
    receiverCursor: first.last_contiguous_seq,
    exactReplayDuplicates: replay.duplicates,
    alteredReplayRejected: true,
    sourceRowsAfterDelete: sourceCheck.rows[0].rows
  }, null, 2));
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  await client.end();
}
