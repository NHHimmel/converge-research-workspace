# Research Workspace — Supabase Database & RLS (Milestone M0)

This directory contains the Supabase configuration and Milestone M0 PostgreSQL migrations for **Research Workspace**.

## Scope (18 Tables)

In accordance with locked Product-Owner decisions (`PO-01`..`PO-12`) and the Converge comment-upvoting & private-saved-items upgrade, the schema establishes **18 tables** backed by **Supabase Auth (`auth.users`)**:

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
11. `public.contribution_upvotes` (unique `(user_id, contribution_id)`, active group-member RLS)
12. `public.user_saved_categories` (per-user categories with starter defaults `"Research Gap"`, `"Key Idea"`, `"Methodology"`, strict `user_id = auth.uid()` RLS)
13. `public.promoted_candidates` (strictly private per-user saved items linked to `user_saved_categories`, `user_id = auth.uid()` + active project membership RLS)
14. `public.activity_events`
15. `public.notifications` (carries `group_id` for immediate purge on member removal)
16. `public.audit_logs`
17. `public.rate_limits` (DB-backed rate limiting; `service_role` only)
18. `public.metadata_lookup_cache` (DB-backed negative/hit metadata cache; `service_role` only)

**Explicitly excluded in M0:**
- `auth_sessions`, `auth_tokens` (`PO-01`: Supabase Auth is used)
- `paper_files`, `annotations` (`PO-02`: deferred to M4 Go/No-Go)
- Phase 2 knowledge graph, gap workflow, and synthesis tables (`PO-04` / `PO-12`)

## Migrations

1. `supabase/migrations/20261205000001_m0_core_schema.sql` — Extensions (`pgcrypto`, `pg_trgm`), `set_updated_at()` helper, 16 M0 tables, all `pg_trgm` GIN / partial unique / composite keyset indexes, auth sync triggers, and 1-level reply depth trigger.
2. `supabase/migrations/20261205000002_m0_rls_and_security.sql` — Enables RLS on all 16 M0 tables, revokes `anon` table privileges, installs non-recursive `SECURITY DEFINER` authorization helpers (`SET search_path = ''`), protects `users.email` from peers (`list_group_peer_profiles`), defines table RLS policies, and installs server-only (`service_role`) RPCs (`check_rate_limit`, `remove_group_member_and_purge`).
3. `supabase/migrations/20261206000001_upvotes_and_private_saved_items.sql` — Adds `public.contribution_upvotes` with active group-member RLS, adds `public.user_saved_categories` with starter defaults (`"Research Gap"`, `"Key Idea"`, `"Methodology"`) and strict `user_id = auth.uid()` RLS, and migrates `public.promoted_candidates` to strictly private per-user saved items (`user_id`, `category_id` composite FK, replacing legacy group-readable/moderator policies).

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
3. `supabase/migrations/20261206000001_upvotes_and_private_saved_items.sql`

> **Note:** Both migrations assume Supabase's built-in `auth.users` table and `auth.uid()`, `anon`, `authenticated`, and `service_role` database roles exist.
