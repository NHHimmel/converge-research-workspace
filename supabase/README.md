# Research Workspace — Supabase Database & RLS (Milestone M0)

This directory contains the Supabase configuration and Milestone M0 PostgreSQL migrations for **Research Workspace**.

## Scope (M0 — 16 MVP Tables)

In accordance with locked Product-Owner decisions (`PO-01`..`PO-12`), M0 establishes exactly **16 tables** backed by **Supabase Auth (`auth.users`)**:

1. `public.users` (1:1 profile synced from `auth.users`)
2. `public.groups`
3. `public.group_members`
4. `public.group_invitations`
5. `public.projects`
6. `public.papers` (`public_cached` vs. `group_private`; no `raw_provider_payload`)
7. `public.project_papers`
8. `public.reading_progress` (strictly per-user per `PO-07`)
9. `public.discussion_threads`
10. `public.contributions` (1-level reply depth enforced via trigger; soft-delete via `deleted_at`)
11. `public.promoted_candidates` (lean MVP provenance per `PO-04`)
12. `public.activity_events`
13. `public.notifications` (carries `group_id` for immediate purge on member removal)
14. `public.audit_logs`
15. `public.rate_limits` (DB-backed rate limiting; `service_role` only)
16. `public.metadata_lookup_cache` (DB-backed negative/hit metadata cache; `service_role` only)

**Explicitly excluded in M0:**
- `auth_sessions`, `auth_tokens` (`PO-01`: Supabase Auth is used)
- `paper_files`, `annotations` (`PO-02`: deferred to M4 Go/No-Go)
- Phase 2 knowledge graph, gap workflow, and synthesis tables (`PO-04` / `PO-12`)

## Migrations

1. `supabase/migrations/20261205000001_m0_core_schema.sql` — Extensions (`pgcrypto`, `pg_trgm`), `set_updated_at()` helper, 16 MVP tables, all `pg_trgm` GIN / partial unique / composite keyset indexes, auth sync triggers, and 1-level reply depth trigger.
2. `supabase/migrations/20261205000002_m0_rls_and_security.sql` — Enables RLS on all 16 tables, revokes `anon` table privileges, installs non-recursive `SECURITY DEFINER` authorization helpers (`SET search_path = ''`), protects `users.email` from peers (`list_group_peer_profiles`), defines table RLS policies, and installs server-only (`service_role`) RPCs (`check_rate_limit`, `remove_group_member_and_purge`).

## Applying Migrations

### Option 1: Supabase CLI (Linked Remote or Local Stack)

```powershell
# Apply migrations to a linked Supabase project
npx supabase db push

# Or apply pending migrations to a local Supabase Postgres instance
npx supabase migration up
```

### Option 2: Supabase Dashboard SQL Editor

Run the migration files **in order** in the Supabase Dashboard **SQL Editor**:

1. `supabase/migrations/20261205000001_m0_core_schema.sql`
2. `supabase/migrations/20261205000002_m0_rls_and_security.sql`

> **Note:** Both migrations assume Supabase's built-in `auth.users` table and `auth.uid()`, `anon`, `authenticated`, and `service_role` database roles exist.
