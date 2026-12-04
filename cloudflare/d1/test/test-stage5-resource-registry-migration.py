import pathlib
import sqlite3

root = pathlib.Path(__file__).resolve().parents[1]
db = sqlite3.connect(":memory:")
db.execute("""
CREATE TABLE school_api_schema_registry (
  table_name TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT ''
)
""")
tables = [
    "sa_activities", "sa_attendance", "sa_class_homework",
    "sa_class_homework_feedback", "sa_classes", "sa_competencies",
    "sa_discipline", "sa_documents", "sa_evaluations", "sa_finance",
    "sa_homework_feedback", "sa_homework_tasks", "sa_messages",
    "sa_parent_contacts", "sa_scores", "sa_student_guidance",
    "sa_students", "sa_users", "sa_weekly_schedules",
    "sa_achievements", "sa_parent_portal_packages", "sa_teacher_parent_link_permission"
]
db.executemany("INSERT INTO school_api_schema_registry(table_name) VALUES(?)", [(t,) for t in tables])
db.executescript((root / "migrations/0022_enable_stage5_supported_crud_resources.sql").read_text())

enabled = {row[0] for row in db.execute("SELECT table_name FROM school_api_schema_registry WHERE enabled=1")}
expected = {
    "sa_activities", "sa_attendance", "sa_class_homework", "sa_class_homework_feedback",
    "sa_classes", "sa_competencies", "sa_discipline", "sa_evaluations",
    "sa_finance", "sa_homework_feedback", "sa_homework_tasks", "sa_scores", "sa_students", "sa_weekly_schedules"
}
assert enabled == expected, (enabled, expected)
assert db.execute("SELECT COUNT(*) FROM school_api_schema_registry WHERE enabled=0").fetchone()[0] == len(tables) - len(expected)
print("Stage 5 registry migration passed: exactly fourteen reviewed resources enabled; all others remain disabled.")
