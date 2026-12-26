import test from "node:test";
import assert from "node:assert/strict";
import { authorizeBackupMutation } from "../src/postgrest-write-authorization.js";

function fakeDb(rows = {}) {
  return { prepare(sql) {
    let args = [];
    const q = { bind(...values) { args = values; return q; }, async first() {
      if (sql.includes("table_name='sa_students'")) return rows["sa_students:"+args[0]] || null;
      if (sql.includes("table_name='sa_classes'")) return Object.prototype.hasOwnProperty.call(rows, "sa_classes:"+args[0]) ? rows["sa_classes:"+args[0]] : stored({ id: args[0] });
      if (sql.includes("FROM school_rows")) return rows[args[0]+":"+args[1]] || null;
      return null;
    }};
    return q;
  }};
}
const teacher = { userId:"t-1", username:"teacher.one", role:"teacher", classScope:["class-a"] };
const stored = (row) => ({ row_json:JSON.stringify(row), is_deleted:0 });

test("teacher can write only within an assigned class", async () => {
  const DB = fakeDb();
  assert.equal((await authorizeBackupMutation({DB,table:"sa_attendance",operation:"insert",
    payload:{id:"a1",class_id:"class-a",status:"present"},actor:teacher})).ok,true);
  assert.equal((await authorizeBackupMutation({DB,table:"sa_attendance",operation:"insert",
    payload:{id:"a2",class_id:"class-b",status:"present"},actor:teacher})).error,"class_scope_denied");
});

test("teacher cannot take over an out-of-scope row through primary-key upsert", async () => {
  const DB = fakeDb({
    "sa_attendance:a1": stored({ id:"a1", class_id:"class-b", status:"present" })
  });
  const result = await authorizeBackupMutation({
    DB, table:"sa_attendance", rowId:"a1", operation:"upsert",
    payload:{ class_id:"class-a", status:"absent" }, actor:teacher
  });
  assert.equal(result.ok, false);
  assert.equal(result.error, "class_scope_denied");
});

test("teacher cannot move an existing row between classes they both teach", async () => {
  const multiClassTeacher = { ...teacher, classScope:["class-a","class-b"] };
  const DB = fakeDb({
    "sa_attendance:a1": stored({ id:"a1", class_id:"class-a", status:"present" })
  });
  const result = await authorizeBackupMutation({
    DB, table:"sa_attendance", rowId:"a1", operation:"update",
    payload:{ class_id:"class-b", status:"absent" }, actor:multiClassTeacher
  });
  assert.equal(result.ok, false);
  assert.equal(result.error, "class_scope_reassignment_forbidden");
});

test("student_id is resolved against authoritative student row, not payload class_id", async () => {
  const DB = fakeDb({"sa_students:student-1":stored({id:"student-1",class_id:"class-b"})});
  const result = await authorizeBackupMutation({DB,table:"sa_attendance",operation:"insert",
    payload:{id:"a1",student_id:"student-1",class_id:"class-a"},actor:teacher});
  assert.equal(result.error,"student_class_mismatch");
});

test("student-scoped score writes require a real student in the teacher's class", async () => {
  const DB = fakeDb({"sa_students:student-1":stored({id:"student-1",class_id:"class-a"})});
  assert.equal((await authorizeBackupMutation({DB,table:"sa_scores",operation:"insert",
    payload:{id:"s1",student_id:"student-1",score:18},actor:teacher})).ok,true);
  assert.equal((await authorizeBackupMutation({DB,table:"sa_scores",operation:"insert",
    payload:{id:"s2",student_id:"missing",score:18},actor:teacher})).error,"student_not_found_or_unassigned");
});

test("teacher cannot write manager-only, sensitive, unknown or ambiguous resources", async () => {
  const DB = fakeDb();
  assert.equal((await authorizeBackupMutation({DB,table:"sa_finance",operation:"update",rowId:"f1",payload:{status:"approved"},actor:teacher})).error,"finance_update_delete_manager_only");
  assert.equal((await authorizeBackupMutation({DB,table:"sa_messages",operation:"insert",payload:{id:"m1"},actor:teacher})).error,"write_resource_blocked");
  assert.equal((await authorizeBackupMutation({DB,table:"sa_students",operation:"insert",payload:{id:"st1"},actor:teacher})).error,"manager_role_required");
  assert.equal((await authorizeBackupMutation({DB,table:"sa_attendance",operation:"insert",payload:{id:"a1",class_id:"class-a",password:"x"},actor:teacher})).error,"sensitive_column_forbidden");
});

test("document writes remain blocked until storage parity; schedule writes enforce owner and class", async () => {
  const DB = fakeDb();
  assert.equal((await authorizeBackupMutation({DB,table:"sa_documents",operation:"insert",
    payload:{id:"d1",teacher_username:"teacher.one",class_id:"class-a"},actor:teacher})).error,"write_resource_blocked");
  assert.equal((await authorizeBackupMutation({DB,table:"sa_weekly_schedules",operation:"insert",
    payload:{id:"w1",owner:"teacher.one",class_id:"class-b"},actor:teacher})).error,"class_scope_denied");
});

test("updates and deletes require an existing row and authorize its merged/current scope", async () => {
  const DB = fakeDb({"sa_attendance:a1":stored({id:"a1",class_id:"class-b",status:"present"})});
  assert.equal((await authorizeBackupMutation({DB,table:"sa_attendance",rowId:"a1",operation:"delete",actor:teacher})).error,"class_scope_denied");
  assert.equal((await authorizeBackupMutation({DB,table:"sa_attendance",rowId:"missing",operation:"update",
    payload:{status:"absent"},actor:teacher})).error,"row_not_found");
});


test("manager fast path cannot bypass unimplemented source workflows", async () => {
  const manager = { userId:"m-1", username:"manager", role:"manager", classScope:[] };
  const DB = fakeDb();
  for (const table of ["sa_documents","sa_student_guidance",
    "sa_messages"]) {
    const result = await authorizeBackupMutation({
      DB, table, operation:"insert", payload:{id:"x"}, actor:manager
    });
    assert.equal(result.ok, false, table);
    assert.equal(result.error, "write_resource_blocked", table);
  }
});


test("class and student master data are manager-only and student class is authoritative", async () => {
  const manager = { userId:"m-1", username:"manager", role:"manager", classScope:[] };
  const DB = fakeDb({"sa_classes:missing":null});
  assert.equal((await authorizeBackupMutation({DB,table:"sa_classes",operation:"insert",
    payload:{id:"class-a",label:"اول الف",grade:"1",section:"الف"},actor:manager})).ok,true);
  assert.equal((await authorizeBackupMutation({DB,table:"sa_students",operation:"insert",
    payload:{id:"student-1",first_name:"علی",last_name:"رضایی",code:"STU-1",class_id:"class-a"},actor:manager})).ok,true);
  assert.equal((await authorizeBackupMutation({DB,table:"sa_students",operation:"insert",
    payload:{id:"student-2",first_name:"سارا",last_name:"رضایی",code:"STU-2",class_id:"missing"},actor:manager})).error,"class_not_found");
});


test("teacher cannot spoof record attribution or write manager approval fields", async () => {
  const DB = fakeDb();
  assert.equal((await authorizeBackupMutation({DB,table:"sa_attendance",operation:"insert",
    payload:{id:"a1",class_id:"class-a",recorded_by:"someone-else"},actor:teacher})).error,"teacher_identity_mismatch");
  assert.equal((await authorizeBackupMutation({DB,table:"sa_attendance",operation:"insert",
    payload:{id:"a2",class_id:"class-a",notice_approved:true},actor:teacher})).error,"manager_approval_fields_forbidden_for_teacher");
  const withStudent = fakeDb({"sa_students:student-1":stored({id:"student-1",class_id:"class-a"})});
  assert.equal((await authorizeBackupMutation({DB:withStudent,table:"sa_discipline",operation:"insert",
    payload:{id:"d1",class_id:"class-a",student_id:"student-1",date:"2026-12-03",details:"note",status:"approved"},actor:teacher})).error,"teacher_discipline_status_must_remain_pending");
});


test("finance teacher inserts stay pending in their class; approval and mutations are manager-only", async () => {
  const DB = fakeDb({
    "sa_students:student-1":stored({id:"student-1",class_id:"class-a"}),
    "sa_finance:fin-1":stored({id:"fin-1",student_id:"student-1",class_id:"class-a",status:"pending"})
  });
  const payload = {
    id:"fin-1", student_id:"student-1", class_id:"class-a", date:"2026-12-03",
    amount:1000, topic:"شهریه", created_by:"teacher.one", created_role:"teacher",
    status:"pending", approved_by:null, approved_at:null, approval_text:null
  };
  assert.equal((await authorizeBackupMutation({DB,table:"sa_finance",operation:"insert",payload,actor:teacher})).ok,true);
  assert.equal((await authorizeBackupMutation({DB,table:"sa_finance",operation:"insert",
    payload:{...payload,status:"approved"},actor:teacher})).error,"finance_teacher_insert_must_be_pending");
  assert.equal((await authorizeBackupMutation({DB,table:"sa_finance",rowId:"fin-1",operation:"update",
    payload:{status:"approved"},actor:teacher})).error,"finance_update_delete_manager_only");
  const manager = { userId:"m-1", username:"manager", role:"manager", classScope:[] };
  assert.equal((await authorizeBackupMutation({DB,table:"sa_finance",rowId:"fin-1",operation:"update",
    payload:{status:"approved",approved_by:"مدیر",approved_at:"2026-12-03",approval_text:"تأیید شد"},actor:manager})).ok,true);
});


test("teachers may mutate only deterministic classwide homework tasks in their assigned class", async () => {
  const DB = fakeDb({
    "sa_students:student-1":stored({id:"student-1",class_id:"class-a"}),
    "sa_homework_tasks:0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233":stored({
      id:"0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233", guidance_id:"classwide-task-1-student-1",
      student_id:"student-1", class_id:"class-a", source_type:"classwide", source_id:"task-1",
      homework:"تمرین", due_date:"2026-12-04", active:true
    })
  });
  const payload = {
    id:"0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233",
    guidance_id:"classwide-task-1-student-1", student_id:"student-1", class_id:"class-a",
    source_type:"classwide", source_id:"task-1", homework:"تمرین",
    assigned_by:"teacher.one", assigned_role:"teacher", due_date:"2026-12-04",
    assigned_at:"2026-12-03T10:00:00Z", active:true
  };
  assert.equal((await authorizeBackupMutation({DB,table:"sa_homework_tasks",operation:"upsert",
    payload,actor:teacher})).ok,true);
  assert.equal((await authorizeBackupMutation({DB,table:"sa_homework_tasks",operation:"insert",
    payload:{...payload,source_type:"guidance"},actor:teacher})).error,"homework_task_guidance_trigger_parity_required");
  assert.equal((await authorizeBackupMutation({DB,table:"sa_homework_tasks",operation:"delete",
    rowId:payload.id,payload:null,actor:teacher})).error,"homework_task_delete_requires_archive_workflow");
});


test("existing guidance-triggered homework tasks allow completion state only, not task creation or content edits", async () => {
  const taskId = "0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233";
  const DB = fakeDb({
    "sa_students:student-1":stored({id:"student-1",class_id:"class-a"}),
    ["sa_homework_tasks:" + taskId]:stored({
      id:taskId, guidance_id:"guidance-1", student_id:"student-1", class_id:"class-a",
      source_type:"guidance", source_id:"guidance-1", homework:"تمرین قبلی", active:true
    })
  });
  const completion = { active:false, completed_at:"2026-12-03T11:00:00Z",
    completed_by:"teacher.one", completed_role:"teacher", updated_at:"2026-12-03T11:00:00Z" };
  assert.equal((await authorizeBackupMutation({DB,table:"sa_homework_tasks",rowId:taskId,
    operation:"update",payload:completion,actor:teacher})).ok,true);
  assert.equal((await authorizeBackupMutation({DB,table:"sa_homework_tasks",rowId:taskId,
    operation:"update",payload:{homework:"تکلیف تغییر یافته"},actor:teacher})).error,
    "homework_task_guidance_trigger_parity_required");
});


test("student photo paths cannot change until the storage failover path is ready", async () => {
  const manager = { userId:"m-1", username:"manager", role:"manager", classScope:[] };
  const existing = stored({id:"student-1",first_name:"علی",last_name:"رضایی",code:"STU-1",photo_path:"old/photo.jpg"});
  const DB = fakeDb({"sa_students:student-1":existing});
  const result = await authorizeBackupMutation({DB,table:"sa_students",rowId:"student-1",
    operation:"update",payload:{photo_path:"new/photo.jpg"},actor:manager});
  assert.equal(result.error,"student_photo_storage_not_enabled");
});

test("sa_messages remains fail-closed for every generic mutation verb and both roles", async () => {
  const DB = fakeDb();
  const manager = { userId:"m-1", username:"manager", role:"manager", classScope:[] };
  for (const actor of [teacher, manager]) {
    for (const operation of ["insert", "upsert", "update", "delete"]) {
      const result = await authorizeBackupMutation({
        DB, table:"sa_messages", rowId:"message-1", operation,
        payload: operation === "delete" ? null : { id:"message-1", kind:"admin_urgent" },
        actor
      });
      assert.equal(result.ok, false, actor.role + ":" + operation);
      assert.equal(result.status, 403, actor.role + ":" + operation);
      assert.equal(result.error, "write_resource_blocked", actor.role + ":" + operation);
    }
  }
});
