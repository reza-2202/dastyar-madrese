import test from "node:test";
import assert from "node:assert/strict";
import receiver from "../src/replication-lab.js";

const SECRET = "lab-only-secret-that-is-at-least-32-bytes-long";
const now = () => String(Math.floor(Date.now()/1000));
async function signedRequest(body, overrides={}) {
  const raw=JSON.stringify(body), timestamp=now();
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(timestamp+"."+raw));
  let binary=""; for(const b of new Uint8Array(sig)) binary+=String.fromCharCode(b);
  const signature="v1="+btoa(binary).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
  return new Request("https://lab.test/lab/replication/events",{method:"POST",headers:{
    "Content-Type":"application/json","X-Replication-Timestamp":timestamp,"X-Replication-Signature":signature,...overrides
  },body:raw});
}
function fakeDb() {
 const inbox=new Map(), rows=new Map(); let cursor=0;
 const db={
  inbox,rows,get cursor(){return cursor;},
  prepare(sql){return {sql,args:[],bind(...args){this.args=args;return this;},
   async first(){
    if(this.sql.includes("SELECT event_hash")&&this.sql.includes("WHERE event_id=?")) return inbox.get(this.args[0])||null;
    if(this.sql.includes("SELECT last_contiguous_seq")) return {last_contiguous_seq:cursor};
    return null;
   }};},
  async batch(stmts){
   const [ins,upsert]=stmts;
   const a=ins.args;
   if(!inbox.has(a[0])&&!Array.from(inbox.values()).some(x=>x.source_seq===a[1])) {
    inbox.set(a[0],{event_hash:a[7],source_seq:a[1],entity_id:a[2],operation:a[3],row_revision:a[4]});
   }
   const b=upsert.args, existing=rows.get(b[0]), accepted=inbox.get(b[5]);
   if(accepted&&accepted.event_hash===b[6]&&(!existing||b[1]>existing.row_revision)) {
    rows.set(b[0],{row_revision:b[1],payload_json:b[2],is_deleted:b[3],last_event_id:b[4]});
   }
   while(Array.from(inbox.values()).some(x=>x.source_seq===cursor+1)) cursor++;
   return [];
  }
 };
 return db;
}
const ev=(overrides={})=>({event_id:"event_0001",source_seq:1,entity_id:"synthetic-1",operation:"upsert",row_revision:1,schema_version:1,payload:{label:"synthetic"},...overrides});

test("lab receiver health is explicitly non-production",async()=>{
 const res=await receiver.fetch(new Request("https://lab.test/health"),{});
 assert.equal(res.status,200); assert.equal((await res.json()).production,false);
});
test("receiver refuses unsigned requests",async()=>{
 const res=await receiver.fetch(new Request("https://lab.test/lab/replication/events",{method:"POST",body:"{}"}),{DB:fakeDb(),REPLICATION_HMAC_SECRET:SECRET});
 assert.equal(res.status,401);
});
test("receiver rejects stale timestamps and invalid schema",async()=>{
 const stale=new Request("https://lab.test/lab/replication/events",{method:"POST",headers:{"X-Replication-Timestamp":"1000000000"},body:"{}"});
 assert.equal((await receiver.fetch(stale,{DB:fakeDb(),REPLICATION_HMAC_SECRET:SECRET})).status,401);
 const req=await signedRequest({schema_version:2,events:[ev()]});
 assert.equal((await receiver.fetch(req,{DB:fakeDb(),REPLICATION_HMAC_SECRET:SECRET})).status,400);
});
test("signed event is accepted, exact replay is idempotent, altered replay conflicts",async()=>{
 const DB=fakeDb(), env={DB,REPLICATION_HMAC_SECRET:SECRET};
 let res=await receiver.fetch(await signedRequest({schema_version:1,events:[ev()]}),env);
 assert.equal(res.status,200); assert.equal((await res.json()).accepted,1);
 res=await receiver.fetch(await signedRequest({schema_version:1,events:[ev()]}),env);
 assert.equal(res.status,200); assert.equal((await res.json()).duplicates,1);
 res=await receiver.fetch(await signedRequest({schema_version:1,events:[ev({payload:{label:"tampered"}})]}),env);
 assert.equal(res.status,409);
 assert.equal(DB.inbox.size,1);
});
test("delete tombstone with newer revision defeats stale update",async()=>{
 const DB=fakeDb(),env={DB,REPLICATION_HMAC_SECRET:SECRET};
 const create=ev();
 await receiver.fetch(await signedRequest({schema_version:1,events:[create]}),env);
 const del=ev({event_id:"event_0002",source_seq:2,operation:"delete",row_revision:2,payload:null});
 await receiver.fetch(await signedRequest({schema_version:1,events:[del]}),env);
 const stale=ev({event_id:"event_0003",source_seq:3,row_revision:1});
 await receiver.fetch(await signedRequest({schema_version:1,events:[stale]}),env);
 assert.equal(DB.rows.get("synthetic-1").is_deleted,1);
 assert.equal(DB.rows.get("synthetic-1").row_revision,2);
});
test("receiver rejects duplicate sequence or event IDs inside one batch",async()=>{
 const DB=fakeDb(),env={DB,REPLICATION_HMAC_SECRET:SECRET};
 const a=ev(),b=ev({event_id:"event_0002",entity_id:"synthetic-2"});
 const res=await receiver.fetch(await signedRequest({schema_version:1,events:[a,b]}),env);
 assert.equal(res.status,400); assert.equal(DB.inbox.size,0);
});

import { sendReplicationBatch } from "../src/replication-lab-sender.js";

test("sender signs and delivers a synthetic outbox batch end-to-end to the receiver",async()=>{
 const DB=fakeDb(),env={DB,REPLICATION_HMAC_SECRET:SECRET};
 const response=await sendReplicationBatch({
  endpoint:"https://lab.test/lab/replication/events",
  secret:SECRET,
  events:[ev()],
  fetchImpl:(url,init)=>receiver.fetch(new Request(url,init),env)
 });
 assert.equal(response.ok,true);
 assert.equal(response.accepted,1);
 assert.equal(DB.rows.get("synthetic-1").is_deleted,0);
});
