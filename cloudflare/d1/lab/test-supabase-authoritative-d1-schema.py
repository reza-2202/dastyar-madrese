import json,pathlib,sqlite3,re
p=pathlib.Path(__file__).parent;m=json.loads((p/"supabase_authoritative_schema_2026-12-03.json").read_text());db=sqlite3.connect(":memory:");db.execute("PRAGMA foreign_keys=ON");db.executescript((p/"supabase_authoritative_d1_schema.sql").read_text())
for t in m["tables"]:
 info=db.execute('PRAGMA table_info("'+t["name"]+'")').fetchall();cols=sorted([c for c in m["columns"] if c["table"]==t["name"]],key=lambda c:c["ordinal"]);assert [r[1] for r in info]==[c["name"] for c in cols],t["name"]
 for r,c in zip(info,cols):
  assert bool(r[3]) == (not c["nullable"]),t["name"]+"."+c["name"]
  typ={"text":"TEXT","uuid":"TEXT","timestamp with time zone":"TEXT","date":"TEXT","numeric":"TEXT","jsonb":"TEXT","ARRAY":"TEXT","boolean":"INTEGER","bigint":"INTEGER","integer":"INTEGER","double precision":"REAL"}[c["type"]];assert r[2].upper()==typ,(t["name"],c["name"],r[2],typ)
for c in m["constraints"]:
 body=db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?",(c["table"],)).fetchone()[0]
 if c["type"]=="CHECK":
  assert ('CONSTRAINT "'+c["name"]+'" CHECK') in body,c["name"]
 elif c["type"]=="PRIMARY KEY":
  wanted=re.search(r"PRIMARY KEY\s*\(([^)]*)\)",c["definition"]).group(1).replace('"',"").split(",")
  actual=[r[1] for r in db.execute('PRAGMA table_info("'+c["table"]+'")') if r[5]]
  assert [x.strip() for x in wanted]==actual,c["name"]
 elif c["type"]=="UNIQUE":
  wanted=[x.strip().replace('"',"") for x in re.search(r"UNIQUE\s*\(([^)]*)\)",c["definition"]).group(1).split(",")]
  indexes=db.execute('PRAGMA index_list("'+c["table"]+'")').fetchall()
  assert any(r[2] and [x[2] for x in db.execute('PRAGMA index_info("'+r[1]+'")')]==wanted for r in indexes),c["name"]
 elif c["type"]=="FOREIGN KEY":
  mm=re.search(r"FOREIGN KEY\s*\(([^)]*)\)\s*REFERENCES\s+([\w]+)\s*\(([^)]*)\)(?:\s+ON DELETE\s+(RESTRICT|CASCADE|SET NULL|SET DEFAULT|NO ACTION))?",c["definition"],re.I)
  assert mm,c["definition"]
  wanted=(mm.group(1).strip(),mm.group(2),mm.group(3).strip(),(mm.group(4) or "NO ACTION").upper())
  refs=db.execute('PRAGMA foreign_key_list("'+c["table"]+'")').fetchall()
  assert any((r[3],r[2],r[4],r[6].upper())==wanted for r in refs),(c["name"],wanted,refs)
# Execute each of the 13 source CHECK constraints with accepted and rejected values.
for ck in [x for x in m["constraints"] if x["type"]=="CHECK"]:
 expr=re.search(r"CHECK\s*\((.*)\)\s*$",ck["definition"]).group(1)
 col=next(x["name"] for x in m["columns"] if x["table"]==ck["table"] and re.search(r"\b"+re.escape(x["name"])+r"\b",expr))
 expr=re.sub(r"([A-Za-z_][A-Za-z0-9_]*)\s*=\s*ANY\s*\(ARRAY\[([^\]]*)\]\)",lambda z:"v IN ("+z.group(2).replace("::text","")+")",expr)
 expr=expr.replace("jsonb_typeof(","json_type(").replace("::text","").replace("(0)::numeric","0").replace("::numeric","")
 expr=re.sub(r"\b"+re.escape(col)+r"\b","v",expr)
 probe="check_probe_"+str(abs(hash(ck["name"])))
 db.execute('DROP TABLE IF EXISTS "'+probe+'"')
 db.execute('CREATE TABLE "'+probe+'" (v TEXT, CHECK ('+expr+'))')
 if "ANY" in ck["definition"]:
  vals=re.findall(r"'((?:[^']|'')*)'::text",ck["definition"])
  for value in vals: db.execute('INSERT INTO "'+probe+'" (v) VALUES (?)',(value,))
  try: db.execute('INSERT INTO "'+probe+'" (v) VALUES (?)',("__invalid_source_value__",)); raise AssertionError("CHECK accepted invalid value: "+ck["name"])
  except sqlite3.IntegrityError: pass
 elif "jsonb_typeof" in ck["definition"]:
  db.execute('INSERT INTO "'+probe+'" (v) VALUES (?)',("[]",))
  try: db.execute('INSERT INTO "'+probe+'" (v) VALUES (?)',("{}",)); raise AssertionError("JSON array CHECK accepted object")
  except sqlite3.IntegrityError: pass
 elif "amount >" in ck["definition"]:
  db.execute('INSERT INTO "'+probe+'" (v) VALUES (?)',("0.125",))
  try: db.execute('INSERT INTO "'+probe+'" (v) VALUES (?)',("0",)); raise AssertionError("NUMERIC CHECK accepted zero")
  except sqlite3.IntegrityError: pass
 elif "= true" in ck["definition"]:
  db.execute('INSERT INTO "'+probe+'" (v) VALUES (1)')
  try: db.execute('INSERT INTO "'+probe+'" (v) VALUES (0)'); raise AssertionError("boolean CHECK accepted false")
  except sqlite3.IntegrityError: pass
def source_index_parts(definition):
 mm=re.search(r"\((.*)\)\s*$",definition);assert mm,definition
 out=[]
 for term in mm.group(1).split(","):
  bits=term.strip().split();out.append((bits[0].strip('"'),len(bits)>1 and bits[-1].upper()=="DESC"))
 return out
for ix in m["indexes"]:
 wanted=source_index_parts(ix["definition"]);unique=ix["definition"].startswith("CREATE UNIQUE INDEX")
 found=False
 if ix["name"].endswith("_pkey") and len(wanted)==1:
  ti=db.execute('PRAGMA table_info("'+ix["table"]+'")').fetchall()
  pk=next((r for r in ti if r[1]==wanted[0][0] and r[5]),None)
  if pk and pk[2].upper()=="INTEGER": found=True
 for row in db.execute('PRAGMA index_list("'+ix["table"]+'")').fetchall():
  details=[x for x in db.execute('PRAGMA index_xinfo("'+row[1]+'")').fetchall() if x[5]]
  actual=[(x[2],bool(x[3])) for x in details]
  if actual==wanted and bool(row[2])==unique: found=True;break
 assert found,(ix["name"],wanted)
print("SQLite semantic DDL parity passed: %d tables, %d columns, %d constraints, %d indexes."%(len(m["tables"]),len(m["columns"]),len(m["constraints"]),len(m["indexes"])))
