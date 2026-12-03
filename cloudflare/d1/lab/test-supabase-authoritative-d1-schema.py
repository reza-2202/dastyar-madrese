import json,pathlib,sqlite3,re
p=pathlib.Path(__file__).parent;m=json.loads((p/"supabase_authoritative_schema_2026-12-03.json").read_text());db=sqlite3.connect(":memory:");db.execute("PRAGMA foreign_keys=ON");db.executescript((p/"supabase_authoritative_d1_schema.sql").read_text())
for t in m["tables"]:
 info=db.execute('PRAGMA table_info("'+t["name"]+'")').fetchall();cols=sorted([c for c in m["columns"] if c["table"]==t["name"]],key=lambda c:c["ordinal"]);assert [r[1] for r in info]==[c["name"] for c in cols],t["name"]
 for r,c in zip(info,cols):
  assert bool(r[3]) == (not c["nullable"]),t["name"]+"."+c["name"]
  typ={"text":"TEXT","uuid":"TEXT","timestamp with time zone":"TEXT","date":"TEXT","numeric":"TEXT","jsonb":"TEXT","ARRAY":"TEXT","boolean":"INTEGER","bigint":"INTEGER","integer":"INTEGER","double precision":"REAL"}[c["type"]];assert r[2].upper()==typ,(t["name"],c["name"],r[2],typ)
for c in m["constraints"]:
 if c["type"]=="FOREIGN KEY":
  refs=db.execute('PRAGMA foreign_key_list("'+c["table"]+'")').fetchall();assert refs and any(r[2] in c["definition"] for r in refs),c["name"]
print("SQLite DDL execution passed: %d tables / %d columns; nullability and PG-to-D1 storage types verified."%(len(m["tables"]),len(m["columns"])))
