-- Exercise the two alternate unique keys against real SQLite JSON indexes.
INSERT INTO school_rows(table_name,row_id,row_json,row_revision,is_deleted,row_hash)
VALUES
 ('sa_homework_tasks','task-unique-1','{"id":"task-unique-1","guidance_id":"g-unique-1"}',1,0,'h1'),
 ('sa_weekly_schedules','week-unique-1','{"id":"week-unique-1","class_id":"class-unique-1","owner":"teacher-unique-1"}',1,0,'h2');

-- A duplicate natural key with a different primary key must be ignored.
INSERT OR IGNORE INTO school_rows(table_name,row_id,row_json,row_revision,is_deleted,row_hash)
VALUES
 ('sa_homework_tasks','task-unique-2','{"id":"task-unique-2","guidance_id":"g-unique-1"}',1,0,'h3'),
 ('sa_weekly_schedules','week-unique-2','{"id":"week-unique-2","class_id":"class-unique-1","owner":"teacher-unique-1"}',1,0,'h4');

-- Tombstones do not occupy a natural key, matching soft-delete/re-create semantics.
INSERT INTO school_rows(table_name,row_id,row_json,row_revision,is_deleted,row_hash)
VALUES ('sa_homework_tasks','task-tombstone','null',2,1,'h5');
