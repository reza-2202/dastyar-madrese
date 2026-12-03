-- Consistent, retryable baseline snapshot for Supabase -> standby D1 replication.
-- All rows are captured under one PostgreSQL statement snapshot. The snapshot
-- contains only the operational allowlist and strips credential-like fields.

CREATE TABLE IF NOT EXISTS school_private.replication_baselines (
  baseline_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  status text NOT NULL DEFAULT 'loading' CHECK (status IN ('loading','complete','discarded')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz
);

CREATE TABLE IF NOT EXISTS school_private.replication_baseline_rows (
  baseline_id uuid NOT NULL REFERENCES school_private.replication_baselines(baseline_id) ON DELETE CASCADE,
  table_name text NOT NULL,
  row_id text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  row_revision bigint NOT NULL DEFAULT 0 CHECK (row_revision >= 0),
  PRIMARY KEY (baseline_id, table_name, row_id)
);

CREATE INDEX IF NOT EXISTS replication_baseline_rows_page_idx
  ON school_private.replication_baseline_rows(baseline_id, table_name, row_id);

ALTER TABLE school_private.replication_baselines ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_private.replication_baseline_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA school_private FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA school_private TO service_role;

CREATE OR REPLACE FUNCTION public.sa_replication_create_baseline_snapshot()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $$
DECLARE
  v_id uuid := gen_random_uuid();
  v_table text;
  v_tables text[] := ARRAY[
    'sa_achievements','sa_activities','sa_attendance','sa_class_homework',
    'sa_class_homework_feedback','sa_classes','sa_competencies','sa_discipline',
    'sa_documents','sa_evaluations','sa_finance','sa_homework_feedback',
    'sa_homework_tasks','sa_messages','sa_scores','sa_shared_inbox_files',
    'sa_student_guidance','sa_students','sa_teacher_parent_link_permission',
    'sa_users','sa_weekly_schedules'
  ];
  v_selects text := '';
BEGIN
  INSERT INTO school_private.replication_baselines(baseline_id,schema_version,status)
  VALUES (v_id,1,'loading');

  -- Validate every source before building the snapshot statement.
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass(format('public.%I',v_table)) IS NULL THEN
      RAISE EXCEPTION 'Required baseline source table public.% is missing', v_table;
    END IF;

    -- Compose one UNION ALL SELECT. Executing the final INSERT ... SELECT once
    -- gives every source table the same PostgreSQL statement-level MVCC snapshot.
    v_selects := v_selects ||
      CASE WHEN v_selects = '' THEN '' ELSE ' UNION ALL ' END ||
      format(
        'SELECT $1::uuid AS baseline_id, %L::text AS table_name, ' ||
        't.id::text AS row_id, school_private.strip_sensitive_jsonb(to_jsonb(t)) AS payload, ' ||
        'COALESCE(r.revision,0)::bigint AS row_revision ' ||
        'FROM public.%I AS t LEFT JOIN school_private.replication_row_revisions AS r ' ||
        'ON r.table_name=%L AND r.row_id=t.id::text',
        v_table,v_table,v_table
      );
  END LOOP;

  EXECUTE
    'INSERT INTO school_private.replication_baseline_rows(baseline_id,table_name,row_id,payload,row_revision) ' ||
    'SELECT baseline_id,table_name,row_id,payload,row_revision FROM (' || v_selects || ') AS snapshot_rows'
    USING v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sa_replication_read_baseline_chunk(
  p_baseline_id uuid,
  p_table_name text,
  p_after_id text DEFAULT NULL,
  p_limit integer DEFAULT 25
)
RETURNS TABLE(row_id text,payload jsonb,row_revision bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $$
DECLARE
  v_allowed text[] := ARRAY[
    'sa_achievements','sa_activities','sa_attendance','sa_class_homework',
    'sa_class_homework_feedback','sa_classes','sa_competencies','sa_discipline',
    'sa_documents','sa_evaluations','sa_finance','sa_homework_feedback',
    'sa_homework_tasks','sa_messages','sa_scores','sa_shared_inbox_files',
    'sa_student_guidance','sa_students','sa_teacher_parent_link_permission',
    'sa_users','sa_weekly_schedules'
  ];
BEGIN
  IF p_table_name IS NULL OR NOT (p_table_name = ANY(v_allowed)) OR
     p_limit < 1 OR p_limit > 250 THEN
    RAISE EXCEPTION 'Invalid baseline chunk request';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM school_private.replication_baselines b
    WHERE b.baseline_id=p_baseline_id AND b.status='loading'
  ) THEN
    RAISE EXCEPTION 'Baseline snapshot is not available';
  END IF;

  RETURN QUERY
  SELECT r.row_id,r.payload,r.row_revision
  FROM school_private.replication_baseline_rows r
  WHERE r.baseline_id=p_baseline_id AND r.table_name=p_table_name
    AND (p_after_id IS NULL OR r.row_id > p_after_id)
  ORDER BY r.row_id
  LIMIT p_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.sa_replication_baseline_manifest(p_baseline_id uuid)
RETURNS TABLE(table_name text,expected_rows bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM school_private.replication_baselines b
    WHERE b.baseline_id=p_baseline_id AND b.status='loading'
  ) THEN
    RAISE EXCEPTION 'Baseline snapshot is not available';
  END IF;
  RETURN QUERY
  SELECT t.table_name,COUNT(r.row_id)::bigint
  FROM unnest(ARRAY[
    'sa_achievements','sa_activities','sa_attendance','sa_class_homework',
    'sa_class_homework_feedback','sa_classes','sa_competencies','sa_discipline',
    'sa_documents','sa_evaluations','sa_finance','sa_homework_feedback',
    'sa_homework_tasks','sa_messages','sa_scores','sa_shared_inbox_files',
    'sa_student_guidance','sa_students','sa_teacher_parent_link_permission',
    'sa_users','sa_weekly_schedules'
  ]) AS t(table_name)
  LEFT JOIN school_private.replication_baseline_rows r
    ON r.baseline_id=p_baseline_id AND r.table_name=t.table_name
  GROUP BY t.table_name
  ORDER BY t.table_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.sa_replication_finish_baseline_snapshot(
  p_baseline_id uuid,
  p_success boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $func$
DECLARE
  v_updated boolean;
BEGIN
  IF p_success THEN
    UPDATE school_private.replication_baselines
    SET status='complete',completed_at=clock_timestamp()
    WHERE baseline_id=p_baseline_id AND status='loading';
  ELSE
    UPDATE school_private.replication_baselines
    SET status='discarded',completed_at=clock_timestamp()
    WHERE baseline_id=p_baseline_id AND status='loading';
  END IF;
  v_updated := FOUND;
  DELETE FROM school_private.replication_baseline_rows WHERE baseline_id=p_baseline_id;
  RETURN v_updated;
END;
$func$;

REVOKE ALL ON FUNCTION public.sa_replication_create_baseline_snapshot() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sa_replication_read_baseline_chunk(uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sa_replication_baseline_manifest(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sa_replication_finish_baseline_snapshot(uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sa_replication_create_baseline_snapshot() TO service_role;
GRANT EXECUTE ON FUNCTION public.sa_replication_read_baseline_chunk(uuid,text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.sa_replication_baseline_manifest(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.sa_replication_finish_baseline_snapshot(uuid,boolean) TO service_role;

COMMENT ON TABLE school_private.replication_baseline_rows IS
  'Temporary MVCC-consistent operational data snapshot for initial standby seeding; service_role only.';
