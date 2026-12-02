import test from "node:test";
import assert from "node:assert/strict";
import { buildPostgrestSelect, projectPostgrestRow } from "../src/postgrest-select.js";

const base = { table:"sa_students", columns:["id","class_id"], filters:[], order:[], limit:50, offset:0 };
test("builds a registry-gated read-only query with bound table and pagination", () => {
 const q=buildPostgrestSelect(base);
 assert.match(q.sql,/school_api_schema_registry/);
 assert.match(q.sql,/enabled = 1/);
 assert.match(q.sql,/is_deleted = 0/);
 assert.deepEqual(q.bindings,["sa_students","sa_students",50,0]);
 assert.match(q.sql,/^SELECT row_id, row_json FROM school_rows/);
});
test("binds filter values and JSON paths rather than interpolating them", () => {
 const q=buildPostgrestSelect({...base,filters:[{column:"class_id",operator:"eq",value:"x' OR 1=1 --"}]});
 assert.equal(q.bindings[2],'$."class_id"');
 assert.equal(q.bindings[3],"x' OR 1=1 --");
 assert.doesNotMatch(q.sql,/x' OR 1=1/);
});
test("supports IN and null/boolean IS predicates", () => {
 const q=buildPostgrestSelect({...base,filters:[
  {column:"id",operator:"in",value:["a","b"]},
  {column:"active",operator:"is",value:"true"},
  {column:"deleted_at",operator:"is",value:"null"}
 ]});
 assert.match(q.sql,/ IN \(\?,\?\)/);
 assert.match(q.sql,/ IS NULL/);
 assert.deepEqual(q.bindings.slice(2),['$."id"',"a","b",'$."active"',1,'$."deleted_at"',50,0]);
});
test("emits valid explicit NULLS FIRST/LAST ordering", () => {\n const q=buildPostgrestSelect({...base,order:[{column:"created_at",direction:"desc",nulls:"nullslast"}]});\n assert.match(q.sql,/DESC NULLS LAST/);\n});\ntest("uses fixed SQL operators and validates identifiers", () => {
 assert.throws(()=>buildPostgrestSelect({...base,filters:[{column:"id;drop",operator:"eq",value:"1"}]}),/invalid_column/);
 assert.throws(()=>buildPostgrestSelect({...base,filters:[{column:"id",operator:"raw",value:"1"}]}),/unsupported_filter/);
 assert.throws(()=>buildPostgrestSelect({...base,order:[{column:"id",direction:"desc;drop",nulls:"nullslast"}]}),/invalid_order/);
});
test("maps projections without evaluating SQL or changing source rows", () => {
 const row={row_id:"s1",row_json:'{"id":"s1","name":"A","class_id":"c1"}'};
 assert.deepEqual(projectPostgrestRow(row,["id","name"]),{id:"s1",name:"A"});
 assert.deepEqual(projectPostgrestRow(row,["*"]),{id:"s1",name:"A",class_id:"c1"});
 assert.deepEqual(JSON.parse(row.row_json),{id:"s1",name:"A",class_id:"c1"});
});
test("rejects malformed or non-object mirrored JSON", () => {
 assert.throws(()=>projectPostgrestRow({row_json:"{"},["*"]),/corrupt_mirror_row/);
 assert.throws(()=>projectPostgrestRow({row_json:"[]"},["*"]),/invalid_mirror_row/);
});
