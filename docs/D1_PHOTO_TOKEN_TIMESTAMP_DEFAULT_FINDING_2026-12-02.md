# Photo-token timestamp default compatibility finding — 2026-12-02

## Finding

The live Supabase catalog defines `sa_student_photo_tokens.expires_at` as `timestamptz NOT NULL DEFAULT (now() + interval '12 hours')`.

The D1 lab schema previously used SQLite `datetime('now','+12 hours')`, which emits a timezone-naive string such as `YYYY-MM-DD HH:MM:SS`. That is not an adequate representation for the Worker contract, which requires offset-aware timestamps.

## Safe correction staged

- Updated the reproducible D1 baseline `cloudflare/d1/lab/20261201_school_schema_parity.sql` to use `strftime('%Y-%m-%dT%H:%M:%fZ','now','+12 hours')`, producing UTC RFC3339 text with an explicit `Z`.
- Added proposed lab migration `cloudflare/d1/lab/006_student_photo_token_timestamp_default.sql`. It rebuilds the lab table while preserving all current columns/values and correcting only the default.
- A read-only count showed the isolated lab table had zero rows before the migration was prepared.

## Application status

The migration has **not** been applied to the D1 lab. The attempted DDL execution was blocked by the safety layer, so no claim of successful application or synthetic insert test is made. The currently running lab table therefore retains its old default until a permitted, reviewed application step is available. The committed baseline is corrected for future clean builds.

## Safety and release impact

No Supabase production schema/data, Worker deployment, Pages app, or teacher traffic changed. This is another confirmed default mismatch; schema/default parity remains PARTIAL / OPEN. Do not enable the data gateway until the lab migration is applied and verified, then add a runtime test confirming that an omitted `expires_at` yields a timezone-aware value accepted by the timestamp codec.
