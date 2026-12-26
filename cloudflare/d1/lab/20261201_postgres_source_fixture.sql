-- Synthetic PostgreSQL source fixture. Never run on the school Supabase project.
-- Run only in a disposable local PostgreSQL database.
CREATE TABLE IF NOT EXISTS lab_source_rows (
  entity_id TEXT PRIMARY KEY,
  revision BIGINT NOT NULL CHECK (revision > 0),
  payload JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS lab_replication_outbox (
  source_seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('upsert','delete')),
  row_revision BIGINT NOT NULL CHECK (row_revision > 0),
  schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((operation='delete' AND payload IS NULL) OR (operation='upsert' AND payload IS NOT NULL))
);
CREATE OR REPLACE FUNCTION lab_bump_row_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.revision := OLD.revision + 1;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION lab_capture_row_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    INSERT INTO lab_replication_outbox(event_id,entity_id,operation,row_revision,payload)
    VALUES (replace(gen_random_uuid()::text,'-',''),OLD.entity_id,'delete',OLD.revision + 1,NULL);
    RETURN OLD;
  ELSIF TG_OP='INSERT' THEN
    INSERT INTO lab_replication_outbox(event_id,entity_id,operation,row_revision,payload)
    VALUES (replace(gen_random_uuid()::text,'-',''),NEW.entity_id,'upsert',NEW.revision,to_jsonb(NEW));
    RETURN NEW;
  ELSE
    INSERT INTO lab_replication_outbox(event_id,entity_id,operation,row_revision,payload)
    VALUES (replace(gen_random_uuid()::text,'-',''),NEW.entity_id,'upsert',NEW.revision,to_jsonb(NEW));
    RETURN NEW;
  END IF;
END $$;
DROP TRIGGER IF EXISTS lab_source_rows_revision ON lab_source_rows;
CREATE TRIGGER lab_source_rows_revision
BEFORE UPDATE ON lab_source_rows
FOR EACH ROW EXECUTE FUNCTION lab_bump_row_revision();
DROP TRIGGER IF EXISTS lab_source_rows_outbox ON lab_source_rows;
CREATE TRIGGER lab_source_rows_outbox
AFTER INSERT OR UPDATE OR DELETE ON lab_source_rows
FOR EACH ROW EXECUTE FUNCTION lab_capture_row_change();

-- Synthetic scenarios:
INSERT INTO lab_source_rows(entity_id,revision,payload) VALUES ('lab-student-001',1,'{"name":"نمونه","grade":1}');
UPDATE lab_source_rows SET payload='{"name":"نمونه ویرایش‌شده","grade":2}' WHERE entity_id='lab-student-001';
DELETE FROM lab_source_rows WHERE entity_id='lab-student-001';
SELECT source_seq,event_id,entity_id,operation,row_revision,schema_version,payload
FROM lab_replication_outbox ORDER BY source_seq;
