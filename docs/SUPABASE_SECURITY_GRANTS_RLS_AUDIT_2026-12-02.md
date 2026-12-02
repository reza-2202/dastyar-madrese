# Supabase security exposure inventory — 2026-12-02

## Scope

Read-only catalog inspection of the current Supabase project. No grants, RLS policies, function permissions, secrets, records, or application code were changed.

## Findings

### Table grants

The `anon` role currently has **121 table privilege entries across 20 public tables**. The privilege inventory includes SELECT (20), INSERT (20), UPDATE (17), and DELETE (16), as well as REFERENCES, TRIGGER, and TRUNCATE privileges. This is a material exposure surface and must not be interpreted as a safe authenticated teacher boundary.

### Row-level security policies

There are **37 public RLS policies**. Multiple application tables use permissive policies with `qual=true` and/or `with_check=true`, including school data tables such as attendance, activities, classes, competencies, discipline, evaluations, finance, scores, students, users, messages, homework and weekly schedules. Several policies explicitly apply to `public`, `anon`, and/or `authenticated`.

The `profiles` and `teacher_entries` tables have narrower authenticated policies using `auth.uid()` and `is_manager()`, but this does not protect the other tables that have permissive policies.

### Function execution grants

The read-only routine privilege inventory found **33 EXECUTE grants** to `anon` and/or `authenticated`. This includes manager-sensitive and data-bearing SECURITY DEFINER functions. Examples include achievement save/review/delete operations, birthday reminder operations, parent portal publishing/access operations, student-photo token issuance, and helper functions.

There are **23 public functions**, of which **21 are SECURITY DEFINER**. Their grants and bodies need individual review for caller identity, password verification, search_path, object ownership, and authorization enforcement. A function accepting username/password parameters is not automatically safe merely because the caller supplies credentials.

## Operational risk and safe response

- Do not abruptly revoke `anon` privileges or replace RLS policies in production. The current PWA uses anonymous Supabase access and client-side teacher login/offline caching; a blanket permission change could break the live school app.
- Do not copy the existing broad policies into D1 or the Worker gateway.
- Build a compatibility layer first: manager and teacher identity, class scope, per-operation authorization, manager-controlled password assignment and visibility, teacher login, and offline behavior.
- Add negative tests proving unauthenticated access fails and one teacher cannot read or modify another teacher's class data.
- Migrate one operation at a time in a separately approved staged plan, with monitoring and rollback. Do not remove the old access path until all required operations are proven through the new gateway.

## Release gate

**CRITICAL — OPEN.** Production Supabase grants and policies remain unchanged. The current security posture is not a reason to perform an emergency untested revoke; it is a reason to block cutover until the compatible authenticated gateway and migration plan are complete.
