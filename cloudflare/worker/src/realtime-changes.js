import { json } from "./replication-ingest.js";

const MAX_PAGE = 250;
const TABLES = new Set([
  "sa_achievements","sa_activities","sa_attendance","sa_class_homework",
  "sa_class_homework_feedback","sa_classes","sa_competencies","sa_discipline",
  "sa_documents","sa_evaluations","sa_finance","sa_shared_inbox_files",
  "sa_teacher_parent_link_permission","sa_homework_feedback",
  "sa_homework_tasks","sa_messages","sa_scores","sa_student_guidance",
  "sa_students","sa_users","sa_weekly_schedules"
]);
const CLASS_SCOPED = new Set([
  "sa_activities","sa_attendance","sa_class_homework","sa_class_homework_feedback",
  "sa_discipline","sa_evaluations","sa_homework_feedback","sa_homework_tasks",
  "sa_student_guidance","sa_students"
]);

function safeArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; }
  catch { return []; }
}
function teacherCanSee(table, row, actor, studentClassId) {
  const scope = new Set(Array.isArray(actor.classScope) ? actor.classScope.map(String) : []);
  const username = String(actor.username || "");
  if (!row || typeof row !== "object" || !username) return false;
  if (table === "sa_finance" || table === "sa_achievements" || table === "sa_parent_contacts") return false;
  if (table === "sa_users") return String(row.username || "") === username;
  if (table === "sa_messages") {
    return [row.sender_username,row.from_user,row.to_user].some(value => String(value || "") === username) ||
      safeArray(row.recipient_usernames).some(value => String(value) === username) ||
      safeArray(row.class_ids).some(value => scope.has(String(value)));
  }
  if (table === "sa_documents" || table === "sa_shared_inbox_files") {
    return String(row.teacher_username || "") === username ||
      scope.has(String(row.class_id || "")) ||
      safeArray(row.class_ids).some(value => scope.has(String(value)));
  }
  if (table === "sa_weekly_schedules") {
    return String(row.owner || "") === username || scope.has(String(row.class_id || ""));
  }
  if (table === "sa_scores" || table === "sa_competencies") {
    return !!studentClassId && scope.has(String(studentClassId));
  }
  if (table === "sa_classes") return scope.has(String(row.id || ""));
  if (CLASS_SCOPED.has(table)) return scope.has(String(row.class_id || ""));
  return false;
}

export async function handleRealtimeChanges(request, env, actor, origin = "") {
  if (request.method !== "GET") return json({ ok:false,error:"method_not_allowed" },405,origin);
  const url = new URL(request.url);
  const raw = url.searchParams.get("after") || "0";
  if (!/^\d{1,16}$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
    return json({ ok:false,error:"invalid_cursor" },400,origin);
  }
  const after = Number(raw);
  const state = await env.DB.prepare(
    "SELECT authority_mode,baseline_complete FROM school_migration_state WHERE id=1"
  ).first();
  if (!state || state.authority_mode !== "backup_active" || Number(state.baseline_complete) !== 1) {
    return json({ ok:false,error:"standby_api_not_promoted_or_baseline_incomplete" },503,origin);
  }
  const batch = await env.DB.prepare(`
    SELECT j.rowid AS cursor,j.table_name,j.row_id,j.operation,
      r.row_json,r.is_deleted,
      json_extract(s.row_json,'$.class_id') AS student_class_id
    FROM school_change_journal j
    LEFT JOIN school_rows r ON r.table_name=j.table_name AND r.row_id=j.row_id
    LEFT JOIN school_rows s ON s.table_name='sa_students'
      AND s.row_id=json_extract(r.row_json,'$.student_id') AND s.is_deleted=0
    WHERE j.direction='backup_to_primary' AND j.rowid>?
    ORDER BY j.rowid ASC LIMIT ?
  `).bind(after,MAX_PAGE).all();
  const events = Array.isArray(batch?.results) ? batch.results : [];
  const changed = new Set();
  for (const event of events) {
    const table = String(event.table_name || "");
    if (!TABLES.has(table)) continue;
    if (actor.role === "manager") {
      changed.add(table);
      continue;
    }
    // Message deletions intentionally carry no row payload in the journal. Send
    // a table-only invalidation to teachers so their inbox can refresh; the
    // subsequent PostgREST read still enforces participant/class row scope.
    // No message id, content, recipient list, or other deleted-row data is exposed.
    if (table === "sa_messages" && event.operation === "delete") {
      changed.add(table);
      continue;
    }
    if (Number(event.is_deleted) === 1 || typeof event.row_json !== "string") continue;
    let row;
    try { row = JSON.parse(event.row_json); } catch { continue; }
    if (teacherCanSee(table,row,actor,event.student_class_id)) changed.add(table);
  }
  const cursor = events.length ? Number(events[events.length-1].cursor) : after;
  return json({ ok:true, cursor, changed_tables:[...changed] },200,origin);
}
