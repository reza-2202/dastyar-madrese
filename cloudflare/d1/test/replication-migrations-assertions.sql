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
  (baseline_id,table_name,row_id,row_json,row_hash)
VALUES
  ('baseline-test','sa_attendance','att-1','{"id":"att-1","status":"old-baseline"}','row-hash-old'),
  ('baseline-test','sa_attendance','att-deleted','{"id":"att-deleted","status":"present"}','row-hash-resurrect'),
  ('baseline-test','sa_attendance','att-new','{"id":"att-new","status":"present"}','row-hash-new');

-- The same merge predicate as the baseline receiver: a baseline row can only
-- insert or refresh a revision-zero row, never overwrite a live event/tombstone.
INSERT INTO school_rows
  (table_name,row_id,row_json,source_updated_at,row_revision,is_deleted,last_event_id,row_hash)
SELECT table_name,row_id,row_json,CURRENT_TIMESTAMP,0,0,NULL,row_hash
FROM school_replication_baseline_rows
WHERE baseline_id='baseline-test' AND table_name='sa_attendance'
ON CONFLICT(table_name,row_id) DO UPDATE SET
  row_json=excluded.row_json,
  source_updated_at=excluded.source_updated_at,
  row_hash=excluded.row_hash,
  row_revision=0,
  is_deleted=0,
  last_event_id=NULL
WHERE school_rows.row_revision=0 AND school_rows.is_deleted=0;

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

SELECT CASE WHEN count(*)=3 THEN 1 ELSE RAISE(ABORT,'live RPC-backed tables missing from API registry') END
FROM school_api_schema_registry
WHERE table_name IN ('sa_achievements','sa_parent_portal_packages','sa_teacher_parent_link_permission');
SELECT CASE WHEN count(*)=0 THEN 1 ELSE RAISE(ABORT,'new API registry entries must remain disabled') END
FROM school_api_schema_registry
WHERE table_name IN ('sa_achievements','sa_parent_portal_packages','sa_teacher_parent_link_permission') AND enabled<>0;
SELECT CASE WHEN count(*)=1 THEN 1 ELSE RAISE(ABORT,'unresolved parent_contacts must remain registered as disabled metadata only') END
FROM school_api_schema_registry WHERE table_name='sa_parent_contacts' AND enabled=0;
