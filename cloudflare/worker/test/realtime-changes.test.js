import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { handleRealtimeChanges } from "../src/realtime-changes.js";

function database({ state={authority_mode:"backup_active",baseline_complete:1}, events=[] }={}) {
  const calls=[];
  return {
    calls,
    prepare(sql) {
      return {
        sql,args:[],
        bind(...args){ this.args=args; return this; },
        async first(){ calls.push({kind:"first",sql:this.sql,args:this.args}); return state; },
        async all(){ calls.push({kind:"all",sql:this.sql,args:this.args}); return {results:events}; }
      };
    }
  };
}
const teacher={role:"teacher",username:"teacher.a",classScope:["class-1"]};
const manager={role:"manager",username:"manager",classScope:[]};

test("change feed requires promoted authority and verified baseline", async()=>{
  const DB=database({state:{authority_mode:"standby",baseline_complete:0}});
  const res=await handleRealtimeChanges(new Request("https://worker.test/realtime/changes"),{DB},manager);
  assert.equal(res.status,503);
  assert.equal((await res.json()).error,"standby_api_not_promoted_or_baseline_incomplete");
  assert.equal(DB.calls.some(x=>x.kind==="all"),false);
});

test("teacher change feed returns only changed table names inside assigned class", async()=>{
  const DB=database({events:[
    {cursor:11,table_name:"sa_attendance",row_id:"a1",operation:"update",row_json:JSON.stringify({id:"a1",class_id:"class-1"}),is_deleted:0},
    {cursor:12,table_name:"sa_attendance",row_id:"a2",operation:"update",row_json:JSON.stringify({id:"a2",class_id:"class-2"}),is_deleted:0},
    {cursor:13,table_name:"sa_finance",row_id:"f1",operation:"update",row_json:JSON.stringify({id:"f1",class_id:"class-1"}),is_deleted:0},
    {cursor:14,table_name:"sa_attendance",row_id:"a3",operation:"delete",row_json:null,is_deleted:1}
  ]});
  const res=await handleRealtimeChanges(new Request("https://worker.test/realtime/changes?after=10"),{DB},teacher);
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{ok:true,cursor:14,changed_tables:["sa_attendance"]});
  assert.deepEqual(DB.calls.find(x=>x.kind==="all").args,[10,250]);
});

test("teacher message changes require participant, recipient or assigned class", async()=>{
  const DB=database({events:[
    {cursor:1,table_name:"sa_messages",row_json:JSON.stringify({sender_username:"other",recipient_usernames:["teacher.a"],class_ids:[]}),is_deleted:0},
    {cursor:2,table_name:"sa_messages",row_json:JSON.stringify({sender_username:"other",recipient_usernames:[],class_ids:["class-2"]}),is_deleted:0},
    {cursor:3,table_name:"sa_messages",row_json:JSON.stringify({sender_username:"other",recipient_usernames:[],class_ids:["class-1"]}),is_deleted:0}
  ]});
  const res=await handleRealtimeChanges(new Request("https://worker.test/realtime/changes"),{DB},teacher);
  assert.deepEqual((await res.json()).changed_tables,["sa_messages"]);
});

test("teacher receives a payload-free inbox invalidation when a message is deleted", async()=>{
  const DB=database({events:[
    {cursor:31,table_name:"sa_messages",row_id:"private-message-id",operation:"delete",row_json:null,is_deleted:1}
  ]});
  const res=await handleRealtimeChanges(
    new Request("https://worker.test/realtime/changes?after=30"),{DB},teacher
  );
  const body=await res.json();
  assert.equal(res.status,200);
  assert.deepEqual(body,{ok:true,cursor:31,changed_tables:["sa_messages"]});
  assert.equal(JSON.stringify(body).includes("private-message-id"),false);
  assert.equal(JSON.stringify(body).includes("message_text"),false);
});

test("manager change feed includes manager-only finance changes but exposes no row payload", async()=>{
  const DB=database({events:[
    {cursor:8,table_name:"sa_finance",row_id:"f1",operation:"insert",row_json:JSON.stringify({amount:100}),is_deleted:0}
  ]});
  const res=await handleRealtimeChanges(new Request("https://worker.test/realtime/changes"),{DB},manager);
  assert.deepEqual(await res.json(),{ok:true,cursor:8,changed_tables:["sa_finance"]});
});

test("change feed rejects malformed cursors", async()=>{
  const DB=database();
  const res=await handleRealtimeChanges(new Request("https://worker.test/realtime/changes?after=-1"),{DB},manager);
  assert.equal(res.status,400);
  assert.equal((await res.json()).error,"invalid_cursor");
});

test("teacher shared inbox notifications are scoped to owner or assigned class", async()=> {
  const DB=database({events:[
    {cursor:21,table_name:"sa_shared_inbox_files",row_json:JSON.stringify({teacher_username:"teacher.a",class_ids:[]}),is_deleted:0},
    {cursor:22,table_name:"sa_shared_inbox_files",row_json:JSON.stringify({teacher_username:"other",class_ids:["class-2"]}),is_deleted:0},
    {cursor:23,table_name:"sa_shared_inbox_files",row_json:JSON.stringify({teacher_username:"other",class_ids:["class-1"]}),is_deleted:0},
    {cursor:24,table_name:"sa_teacher_parent_link_permission",row_json:JSON.stringify({id:true,enabled:true}),is_deleted:0}
  ]});
  const res=await handleRealtimeChanges(new Request("https://worker.test/realtime/changes"),{DB},teacher);
  assert.deepEqual((await res.json()).changed_tables,["sa_shared_inbox_files"]);
});

test("manager receives permission-setting change notifications", async()=> {
  const DB=database({events:[
    {cursor:25,table_name:"sa_teacher_parent_link_permission",row_json:JSON.stringify({id:true,enabled:true}),is_deleted:0}
  ]});
  const res=await handleRealtimeChanges(new Request("https://worker.test/realtime/changes"),{DB},manager);
  assert.deepEqual((await res.json()).changed_tables,["sa_teacher_parent_link_permission"]);
});


function sqliteD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE school_migration_state (
      id INTEGER PRIMARY KEY, authority_mode TEXT NOT NULL, baseline_complete INTEGER NOT NULL
    );
    INSERT INTO school_migration_state VALUES (1,'backup_active',1);
    CREATE TABLE school_rows (
      table_name TEXT NOT NULL, row_id TEXT NOT NULL, row_json TEXT NOT NULL,
      is_deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(table_name,row_id)
    );
    CREATE TABLE school_change_journal (
      change_id TEXT PRIMARY KEY, table_name TEXT NOT NULL, row_id TEXT NOT NULL,
      operation TEXT NOT NULL, direction TEXT NOT NULL
    );
  `);
  return {
    sqlite,
    prepare(sql) {
      let args=[];
      return {
        bind(...values) { args=values; return this; },
        first() { return sqlite.prepare(sql).get(...args) || null; },
        all() { return { results: sqlite.prepare(sql).all(...args) }; }
      };
    }
  };
}

test("change feed executes against real SQLite schema, scopes rows, and paginates by journal rowid", async()=> {
  const DB=sqliteD1();
  const insertRow=(table,id,row,deleted=0)=>DB.sqlite.prepare(
    "INSERT INTO school_rows(table_name,row_id,row_json,is_deleted) VALUES(?,?,?,?)"
  ).run(table,id,JSON.stringify(row),deleted);
  const event=DB.sqlite.prepare(
    "INSERT INTO school_change_journal(change_id,table_name,row_id,operation,direction) VALUES(?,?,?,?,?)"
  );
  insertRow("sa_attendance","a1",{id:"a1",class_id:"class-1"});
  insertRow("sa_attendance","a2",{id:"a2",class_id:"class-2"});
  insertRow("sa_finance","f1",{id:"f1",class_id:"class-1",amount:900000});
  insertRow("sa_students","s1",{id:"s1",class_id:"class-1"});
  insertRow("sa_scores","sc1",{id:"sc1",student_id:"s1",score:20});
  event.run("e1","sa_attendance","a1","update","backup_to_primary");
  event.run("e2","sa_attendance","a2","update","backup_to_primary");
  event.run("e3","sa_finance","f1","update","backup_to_primary");
  event.run("e4","sa_scores","sc1","update","backup_to_primary");
  event.run("e5","sa_attendance","gone","delete","backup_to_primary");
  event.run("e6","sa_attendance","ignored","update","primary_to_backup");

  const first=await handleRealtimeChanges(
    new Request("https://worker.test/realtime/changes?after=0"),
    {DB},{role:"teacher",username:"teacher.a",classScope:["class-1"]}
  );
  const firstBody=await first.json();
  assert.equal(first.status,200);
  assert.deepEqual(firstBody,{ok:true,cursor:5,changed_tables:["sa_attendance","sa_scores"]});
  assert.equal(JSON.stringify(firstBody).includes("900000"),false);

  const next=await handleRealtimeChanges(
    new Request("https://worker.test/realtime/changes?after=5"),
    {DB},{role:"manager",username:"manager",classScope:[]}
  );
  assert.deepEqual(await next.json(),{ok:true,cursor:5,changed_tables:[]});
  DB.sqlite.close();
});

test("real SQLite query rejects events from the primary-to-backup direction", async()=> {
  const DB=sqliteD1();
  DB.sqlite.prepare("INSERT INTO school_change_journal(change_id,table_name,row_id,operation,direction) VALUES(?,?,?,?,?)")
    .run("primary-event","sa_attendance","a1","insert","primary_to_backup");
  const res=await handleRealtimeChanges(new Request("https://worker.test/realtime/changes"),{DB},manager);
  assert.deepEqual(await res.json(),{ok:true,cursor:0,changed_tables:[]});
  DB.sqlite.close();
});


test("change feed runs on the canonical D1 schema after the complete committed migration chain", async()=> {
  const DB = new DatabaseSync(":memory:");
  try {
    const snapshot = readFileSync(
      new URL("../../d1/lab/20261201_school_d1_current_schema_snapshot.sql", import.meta.url),
      "utf8"
    );
    DB.exec(snapshot);

    const migrations = [
      "0001_school_failover_bootstrap.sql",
      "0002_school_auth_rate_limits.sql",
      "0003_school_failover_indexes.sql",
      "0004_school_replication_core.sql",
      "0005_school_replication_baseline.sql",
      "0006_school_auth_replication_revision.sql",
      "0007_school_failback_queue.sql",
      "0008_school_api_registry_live_tables.sql",
      "0009_school_storage_mirror_manifest.sql",
      "0010_school_storage_baseline_completion.sql",
      "0011_school_parent_contacts_exact_pwa_shape.sql",
      "0012_school_auth_snapshot_fencing.sql",
      "0013_school_auth_sync_generation_lease.sql",
      "0014_school_auth_display_name.sql",
      "0015_school_pwa_alternate_conflict_targets.sql",
      "0016_school_baseline_row_revisions.sql",
      "0017_school_replication_event_sequence.sql",
      "0018_school_replication_event_sequence_unique.sql",
      "0019_school_auth_session_source_revision.sql",
      "0020_school_mutation_idempotency.sql",
      "0021_school_supported_crud_unique_constraints.sql",
      "0022_enable_stage5_supported_crud_resources.sql",
      "0023_school_replication_baseline_input_fence.sql",
      "0024_school_replication_watermark_proofs.sql"
    ];
    for (const migration of migrations) {
      DB.exec(readFileSync(new URL(`../../d1/migrations/${migration}`, import.meta.url), "utf8"));
    }

    const columns = (table) => new Set(
      DB.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name)
    );
    assert.ok(columns("school_change_journal").has("direction"));
    assert.ok(columns("school_change_journal").has("event_seq"));
    assert.ok(columns("school_rows").has("is_deleted"));
    assert.ok(columns("school_migration_state").has("authority_mode"));
    assert.ok(columns("school_migration_state").has("baseline_complete"));

    DB.prepare(
      "INSERT INTO school_migration_state(id,baseline_complete,authority_mode) VALUES(1,1,'backup_active')"
    ).run();

    const putRow = DB.prepare(
      "INSERT INTO school_rows(table_name,row_id,row_json,is_deleted) VALUES(?,?,?,?)"
    );
    putRow.run("sa_attendance","a1",JSON.stringify({id:"a1",class_id:"class-1"}),0);
    putRow.run("sa_attendance","a2",JSON.stringify({id:"a2",class_id:"class-2"}),0);
    putRow.run("sa_finance","f1",JSON.stringify({id:"f1",class_id:"class-1",amount:900000}),0);
    putRow.run("sa_students","s1",JSON.stringify({id:"s1",class_id:"class-1"}),0);
    putRow.run("sa_scores","sc1",JSON.stringify({id:"sc1",student_id:"s1",score:20}),0);
    putRow.run("sa_attendance","gone",JSON.stringify({id:"gone",class_id:"class-1"}),1);

    const putEvent = DB.prepare(
      "INSERT INTO school_change_journal(change_id,source_device,table_name,row_id,operation,payload_json,occurred_at,direction) VALUES(?,?,?,?,?,?,?,?)"
    );
    const occurred = "2026-12-03T12:00:00Z";
    putEvent.run("e1","standby","sa_attendance","a1","update","{}",occurred,"backup_to_primary");
    putEvent.run("e2","standby","sa_attendance","a2","update","{}",occurred,"backup_to_primary");
    putEvent.run("e3","standby","sa_finance","f1","update","{}",occurred,"backup_to_primary");
    putEvent.run("e4","standby","sa_scores","sc1","update","{}",occurred,"backup_to_primary");
    putEvent.run("e5","standby","sa_attendance","gone","delete","{}",occurred,"backup_to_primary");
    putEvent.run("e6","primary","sa_attendance","a1","update","{}",occurred,"primary_to_backup");

    const adapter = {
      prepare(sql) {
        let args = [];
        return {
          bind(...values) { args = values; return this; },
          first() { return DB.prepare(sql).get(...args) || null; },
          all() { return { results: DB.prepare(sql).all(...args) }; }
        };
      }
    };

    const teacherResponse = await handleRealtimeChanges(
      new Request("https://worker.test/realtime/changes?after=0"),
      {DB:adapter},
      {role:"teacher",username:"teacher.a",classScope:["class-1"]}
    );
    assert.equal(teacherResponse.status,200);
    assert.deepEqual(await teacherResponse.json(),{
      ok:true,cursor:5,changed_tables:["sa_attendance","sa_scores"]
    });

    const managerResponse = await handleRealtimeChanges(
      new Request("https://worker.test/realtime/changes?after=0"),
      {DB:adapter},
      manager
    );
    assert.deepEqual(await managerResponse.json(),{
      ok:true,cursor:5,changed_tables:["sa_attendance","sa_finance","sa_scores"]
    });
  } finally {
    DB.close();
  }
});
