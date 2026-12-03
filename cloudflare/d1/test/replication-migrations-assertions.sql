PRAGMA foreign_keys=ON;

INSERT INTO school_change_journal
  (change_id,source_device,table_name,row_id,operation,payload_json,occurred_at,sync_status,payload_hash,
   row_revision,schema_version,authority_epoch,direction)
VALUES
  ('event-1','supabase-school-primary','sa_attendance','att-1','update','{"id":"att-1","status":"present"}',
   '2026-12-02T10:00:00Z','applied','event-hash-1',1,1,1,'primary_to_backup');

INSERT INTO school_rows
  (table_name,row_id,row_json,source_updated_at,row_revision,is_deleted,last_event_id,row_hash)
VALUES
  ('sa_attendance','att-1','{"id":"att-1","status":"present"}','2026-12-02T10:00:00Z',1,0,'event-1','row-hash-event'),
  ('sa_attendance','att-deleted','null','2026-12-02T10:00:00Z',2,1,'event-2','row-hash-delete');

INSERT INTO school_replication_baselines
  (baseline_id,source_id,authority_epoch,schema_version,status,manifest_hash)
VALUES ('baseline-test','supabase-school-primary',1,1,'loading','manifest-hash');

INSERT INTO school_replication_baseline_tables
  (baseline_id,table_name,expected_rows,expected_hash)
VALUES ('baseline-test','sa_attendance',3,'expected-hash');

INSERT INTO school_replication_baseline_rows
  (baseline_id,table_name,row_id,row_json,row_hash,row_revision)
VALUES
  ('baseline-test','sa_attendance','att-1','{"id":"att-1","status":"old-baseline"}','row-hash-old',0),
  ('baseline-test','sa_attendance','att-deleted','{"id":"att-deleted","status":"present"}','row-hash-resurrect',1),
  ('baseline-test','sa_attendance','att-new','{"id":"att-new","status":"present"}','row-hash-new',0);

-- The same merge predicate as the baseline receiver: source revisions are
-- preserved, and a delayed baseline row can never overwrite a newer event/tombstone.
INSERT INTO school_rows
  (table_name,row_id,row_json,source_updated_at,row_revision,is_deleted,last_event_id,row_hash)
SELECT table_name,row_id,row_json,CURRENT_TIMESTAMP,row_revision,0,NULL,row_hash
FROM school_replication_baseline_rows
WHERE baseline_id='baseline-test' AND table_name='sa_attendance'
ON CONFLICT(table_name,row_id) DO UPDATE SET
  row_json=excluded.row_json,
  source_updated_at=excluded.source_updated_at,
  row_hash=excluded.row_hash,
  row_revision=excluded.row_revision,
  is_deleted=0,
  last_event_id=NULL
WHERE excluded.row_revision > school_rows.row_revision;

-- Assertions for the baseline merge are performed by the workflow's sqlite3 test commands.
UPDATE school_replication_baselines
SET status='complete',expected_tables=1,expected_rows=3,completed_at=CURRENT_TIMESTAMP
WHERE baseline_id='baseline-test';

DELETE FROM school_replication_baseline_rows WHERE baseline_id='baseline-test';
DELETE FROM school_replication_baseline_chunks WHERE baseline_id='baseline-test';
DELETE FROM school_replication_baseline_tables WHERE baseline_id='baseline-test';

UPDATE school_migration_state
SET baseline_complete=1,baseline_source='supabase-school-primary'
WHERE id=1 AND authority_mode='standby' AND authority_epoch=1
  AND replication_source_id='supabase-school-primary';

