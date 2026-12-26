-- Apply only to the isolated school schema-lab D1 database.
ALTER TABLE poc_replication_inbox ADD COLUMN event_hash TEXT;
