\set ON_ERROR_STOP on
DROP SCHEMA IF EXISTS sync_lab CASCADE;
CREATE SCHEMA sync_lab;

CREATE TABLE sync_lab.students (
  id text PRIMARY KEY,
  name text NOT NULL
);

-- Minimal metadata only: no student names, row JSON, or other personal data.
CREATE TABLE sync_lab.change_log (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  table_name text NOT NULL,
  row_id text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('INSERT','UPDATE','DELETE')),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE OR REPLACE FUNCTION sync_lab.capture_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_row jsonb;
  v_id text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
  ELSE
    v_row := to_jsonb(NEW);
  END IF;
  v_id := v_row ->> 'id';
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'sync_lab requires a stable id primary key on %.%', TG_TABLE_SCHEMA, TG_TABLE_NAME;
  END IF;
  INSERT INTO sync_lab.change_log(table_name,row_id,operation)
  VALUES (TG_TABLE_NAME,v_id,TG_OP);
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER students_change_capture
AFTER INSERT OR UPDATE OR DELETE ON sync_lab.students
FOR EACH ROW EXECUTE FUNCTION sync_lab.capture_change();

-- INSERT, UPDATE, DELETE each produce a monotonically ordered event.
INSERT INTO sync_lab.students(id,name) VALUES ('s-1','Test student');
UPDATE sync_lab.students SET name='Updated test student' WHERE id='s-1';
DELETE FROM sync_lab.students WHERE id='s-1';

DO $$
DECLARE n integer; ops text[]; ids text[];
BEGIN
  SELECT count(*), array_agg(operation ORDER BY seq), array_agg(row_id ORDER BY seq)
    INTO n,ops,ids FROM sync_lab.change_log;
  IF n <> 3 THEN RAISE EXCEPTION 'expected 3 change events, got %', n; END IF;
  IF ops <> ARRAY['INSERT','UPDATE','DELETE'] THEN
    RAISE EXCEPTION 'wrong operation sequence: %', ops;
  END IF;
  IF ids <> ARRAY['s-1','s-1','s-1'] THEN
    RAISE EXCEPTION 'wrong row identifiers: %', ids;
  END IF;
  IF EXISTS (
    SELECT 1 FROM (
      SELECT seq, lag(seq) OVER (ORDER BY seq) previous_seq
      FROM sync_lab.change_log
    ) q WHERE previous_seq IS NOT NULL AND seq <= previous_seq
  ) THEN RAISE EXCEPTION 'sequence is not strictly increasing'; END IF;
END $$;

-- A rolled-back business write must not leave a phantom change event.
DO $$
DECLARE before_count bigint; after_count bigint;
BEGIN
  SELECT count(*) INTO before_count FROM sync_lab.change_log;
  BEGIN
    INSERT INTO sync_lab.students(id,name) VALUES ('rollback-1','Rollback test');
    RAISE EXCEPTION 'force rollback';
  EXCEPTION WHEN raise_exception THEN
    NULL;
  END;
  SELECT count(*) INTO after_count FROM sync_lab.change_log;
  IF after_count <> before_count THEN
    RAISE EXCEPTION 'rolled-back write left a change-log event';
  END IF;
END $$;

-- Stable cursor pagination: the next page starts strictly after the last seq.
DO $$
DECLARE first_cursor bigint; next_min bigint;
BEGIN
  SELECT max(seq) INTO first_cursor
    FROM (SELECT seq FROM sync_lab.change_log ORDER BY seq LIMIT 2) p;
  SELECT min(seq) INTO next_min
    FROM sync_lab.change_log WHERE seq > first_cursor;
  IF first_cursor IS NULL OR next_min IS NULL OR next_min <= first_cursor THEN
    RAISE EXCEPTION 'cursor pagination is not strictly forward';
  END IF;
END $$;

-- Ensure the log stores metadata only, never full row content.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='sync_lab' AND table_name='change_log'
      AND column_name IN ('payload','row_data','student_name','name')
  ) THEN RAISE EXCEPTION 'change log unexpectedly stores row data'; END IF;
END $$;

SELECT 'incremental sync lab: PASS' AS result;
