-- Required PostgreSQL extensions for the school application.
-- Run on a fresh Supabase project before database/schema-baseline.sql.
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pg_stat_statements with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
