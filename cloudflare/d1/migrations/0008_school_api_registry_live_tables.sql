-- Register live Supabase tables that are used by the PWA through RPC-backed workflows.
-- This is metadata only: it does not create guessed table schemas or enable public API access.
INSERT OR IGNORE INTO school_api_schema_registry(table_name,storage_mode,schema_version,enabled,notes)
VALUES
 ('sa_achievements','json_document',1,0,'Live Supabase table; RPC-backed certificate/achievement workflows; disabled pending typed parity and manager/teacher authorization'),
 ('sa_parent_portal_packages','json_document',1,0,'Live Supabase table; parent portal package RPC workflows; disabled pending typed parity and token access review'),
 ('sa_teacher_parent_link_permission','json_document',1,0,'Live Supabase singleton permission table; disabled pending manager-only authorization and RPC parity');

-- sa_parent_contacts is intentionally not registered here. The PWA references it,
-- but the live public schema inventory did not contain that relation on 2026-12-02.
