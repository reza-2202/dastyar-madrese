import sqlite3
import pathlib

root = pathlib.Path(__file__).resolve().parents[1]
db = sqlite3.connect(":memory:")
db.execute("""
CREATE TABLE school_rows (
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL,
  row_json TEXT NOT NULL CHECK(json_valid(row_json)),
  is_deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(table_name,row_id)
)
""")
db.executescript((root / "migrations/0021_school_supported_crud_unique_constraints.sql").read_text())

def insert(table, row_id, payload, deleted=0):
    import json
    db.execute(
        "INSERT INTO school_rows(table_name,row_id,row_json,is_deleted) VALUES(?,?,?,?)",
        (table, row_id, json.dumps(payload, ensure_ascii=False), deleted)
    )

insert("sa_attendance", "a1", {"student_id":"s1","class_id":"c1","date":"2026-12-03"})
for table, row_id, payload in [
    ("sa_attendance", "a2", {"student_id":"s1","class_id":"c1","date":"2026-12-03"}),
    ("sa_competencies", "c2", {"student_id":"s1","name":"reading"}),
    ("sa_scores", "s2", {"student_id":"s1","subject":"math"}),
    ("sa_students", "s2", {"code":"STU-001"}),
    ("sa_weekly_schedules", "w2", {"class_id":"class-1","owner":"teacher-1"}),
    ("sa_homework_tasks", "h2", {"guidance_id":"classwide-task-1-student-1"}),
]:
    if table == "sa_competencies":
        insert(table, "c1", {"student_id":"s1","name":"reading"})
    elif table == "sa_scores":
        insert(table, "s1", {"student_id":"s1","subject":"math"})
    elif table == "sa_students":
        insert(table, "s1", {"code":"STU-001"})
    elif table == "sa_weekly_schedules":
        insert(table, "w1", {"class_id":"class-1","owner":"teacher-1"})
    elif table == "sa_homework_tasks":
        insert(table, "h1", {"guidance_id":"classwide-task-1-student-1"})
    try:
        insert(table, row_id, payload)
        raise AssertionError(f"duplicate unique tuple unexpectedly accepted: {table}")
    except sqlite3.IntegrityError:
        pass

# Tombstones are excluded, so a deleted natural key may be recreated.
insert("sa_attendance", "a-deleted", {"student_id":"s2","class_id":"c1","date":"2026-12-03"}, deleted=1)
insert("sa_attendance", "a-recreated", {"student_id":"s2","class_id":"c1","date":"2026-12-03"})

for index in [
    "idx_school_rows_attendance_student_class_date",
    "idx_school_rows_competencies_student_name",
    "idx_school_rows_scores_student_subject",
    "idx_school_rows_students_code",
    "idx_school_rows_weekly_schedule_class_owner",
    "idx_school_rows_homework_tasks_guidance_id",
]:
    assert db.execute("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?", (index,)).fetchone()

print("Supported CRUD unique constraints passed: attendance, competencies, scores, student codes, weekly schedule class-owner, homework task guidance IDs; tombstones remain recreatable.")
