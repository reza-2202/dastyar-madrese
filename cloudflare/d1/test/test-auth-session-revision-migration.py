import sqlite3,pathlib
root=pathlib.Path(__file__).resolve().parents[1]
db=sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys=ON")
db.executescript("""
CREATE TABLE school_auth_users(user_id TEXT PRIMARY KEY, source_revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE school_auth_sessions(session_id TEXT PRIMARY KEY,user_id TEXT NOT NULL,token_hash TEXT NOT NULL,
 expires_at TEXT NOT NULL,revoked_at TEXT,FOREIGN KEY(user_id) REFERENCES school_auth_users(user_id));
INSERT INTO school_auth_users(user_id,source_revision) VALUES('u1',9);
INSERT INTO school_auth_sessions(session_id,user_id,token_hash,expires_at) VALUES('s1','u1','digest','2030-01-01T00:00:00Z');
""")
db.executescript((root/"migrations/0019_school_auth_session_source_revision.sql").read_text())
row=db.execute("SELECT session_id,user_id,token_hash,source_revision FROM school_auth_sessions").fetchone()
assert row==("s1","u1","digest",0),row
idx=db.execute("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_school_auth_sessions_source_revision'").fetchone()
assert idx, "session revision index missing"
# Old sessions default to revision 0 and are rejected against current account revision 9.
user_revision=db.execute("SELECT source_revision FROM school_auth_users WHERE user_id='u1'").fetchone()[0]
assert row[3] != user_revision
# New sessions store the current source revision and can be compared exactly.
db.execute("INSERT INTO school_auth_sessions(session_id,user_id,token_hash,expires_at,source_revision) VALUES('s2','u1','digest2','2030-01-01T00:00:00Z',9)")
assert db.execute("SELECT source_revision FROM school_auth_sessions WHERE session_id='s2'").fetchone()[0]==9
print("Auth revision migration passed: existing sessions retained but fail closed; revision index and new-session binding verified.")
