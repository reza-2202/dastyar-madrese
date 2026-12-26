import pathlib
import sqlite3

root = pathlib.Path(__file__).resolve().parents[1]
db = sqlite3.connect(":memory:")
migration = root / "migrations/0020_school_mutation_idempotency.sql"
db.executescript(migration.read_text())

db.execute(
    """INSERT INTO school_mutation_idempotency
       (actor_user_id,idempotency_key,request_hash,response_json,authority_epoch,created_at)
       VALUES(?,?,?,?,?,?)""",
    ("teacher-1", "request-key-00000001", "a" * 43,
     '{"ok":true,"status":200,"rowRevision":1}', 4, "2026-12-03T10:00:00Z")
)
# Same actor/key cannot produce a second receipt.
try:
    db.execute(
        """INSERT INTO school_mutation_idempotency
           (actor_user_id,idempotency_key,request_hash,response_json,authority_epoch,created_at)
           VALUES(?,?,?,?,?,?)""",
        ("teacher-1", "request-key-00000001", "b" * 43, '{"ok":true}', 4, "2026-12-03T10:01:00Z")
    )
    raise AssertionError("duplicate actor/key unexpectedly accepted")
except sqlite3.IntegrityError:
    pass

# Different actors may independently use the same opaque key.
db.execute(
    """INSERT INTO school_mutation_idempotency
       (actor_user_id,idempotency_key,request_hash,response_json,authority_epoch,created_at)
       VALUES(?,?,?,?,?,?)""",
    ("teacher-2", "request-key-00000001", "c" * 43, '{"ok":true}', 4, "2026-12-03T10:02:00Z")
)

# Invalid hashes and malformed response JSON are rejected by the database.
for bad_hash, bad_json in [("short", '{"ok":true}'), ("d" * 43, 'not-json')]:
    try:
        db.execute(
            """INSERT INTO school_mutation_idempotency
               (actor_user_id,idempotency_key,request_hash,response_json,authority_epoch,created_at)
               VALUES(?,?,?,?,?,?)""",
            ("teacher-3", "request-key-00000002", bad_hash, bad_json, 4, "2026-12-03T10:03:00Z")
        )
        raise AssertionError("invalid receipt unexpectedly accepted")
    except sqlite3.IntegrityError:
        pass

assert db.execute("SELECT COUNT(*) FROM school_mutation_idempotency").fetchone()[0] == 2
assert db.execute("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_school_mutation_idempotency_created'").fetchone()
print("Mutation idempotency migration passed: actor-scoped unique keys, hash/JSON checks, and retention index verified.")
