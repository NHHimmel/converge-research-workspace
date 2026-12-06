-- Milestone M0: Core MVP Schema (16 tables, indexes, triggers, auth sync)
-- Strictly adheres to PO-01..PO-12:
--   - PO-01: Uses Supabase Auth (auth.users) -> no auth_sessions/auth_tokens
--   - PO-02: Defers paper_files and annotations to M4 Go/No-Go
--   - PO-04: Uses lean promoted_candidates -> no Phase 2 graph/gap/synthesis tables

-- ============================================================================
-- 1. Extensions
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ============================================================================
-- 2. Shared Trigger Helper
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. Core MVP Tables (16 Tables)
-- ============================================================================

-- 1. public.users (1:1 profile linked to auth.users)
CREATE TABLE public.users (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  email_verified_at timestamptz,
  display_name text NOT NULL,
  avatar_url text,
  short_bio text,
  institution text,
  academic_level text,
  research_interests text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_users_email_lower
  ON public.users (lower(email));

-- Auth sync triggers on auth.users
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.users (id, email, email_verified_at, display_name)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.email_confirmed_at,
    COALESCE(
      NULLIF(trim(NEW.raw_user_meta_data->>'display_name'), ''),
      split_part(NEW.email, '@', 1)
    )
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

CREATE OR REPLACE FUNCTION public.handle_auth_user_updated()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.users
  SET
    email = NEW.email,
    email_verified_at = NEW.email_confirmed_at
  WHERE id = NEW.id;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_auth_user_updated() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_updated ON auth.users;
CREATE TRIGGER on_auth_user_updated
  AFTER UPDATE OF email, email_confirmed_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_auth_user_updated();

-- 2. public.groups
CREATE TABLE public.groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_groups_owner_id
  ON public.groups (owner_id);

-- 3. public.group_members
CREATE TABLE public.group_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_group_members_group_user
  ON public.group_members (group_id, user_id);

CREATE INDEX idx_group_members_user_group
  ON public.group_members (user_id, group_id);

-- 4. public.group_invitations
CREATE TABLE public.group_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  invited_by_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  invited_email text,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  token_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  expires_at timestamptz NOT NULL,
  accepted_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_group_invitations_token_hash
  ON public.group_invitations (token_hash);

ALTER TABLE public.group_invitations
  ADD CONSTRAINT group_invitations_token_hash_key UNIQUE USING INDEX idx_group_invitations_token_hash;

CREATE INDEX idx_group_invitations_group_status
  ON public.group_invitations (group_id, status, created_at DESC);

CREATE INDEX idx_group_invitations_email_pending
  ON public.group_invitations (lower(invited_email))
  WHERE status = 'pending' AND invited_email IS NOT NULL;

-- 5. public.projects
CREATE TABLE public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  created_by_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  title text NOT NULL,
  description text,
  research_objectives text,
  status text NOT NULL DEFAULT 'exploring' CHECK (
    status IN ('exploring', 'literature_review', 'research_planning', 'experimentation', 'completed')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_projects_group_updated
  ON public.projects (group_id, updated_at DESC, id DESC);

CREATE INDEX idx_projects_group_status_updated
  ON public.projects (group_id, status, updated_at DESC, id DESC);

CREATE INDEX idx_projects_created_by
  ON public.projects (created_by_user_id);

-- 6. public.papers (no raw_provider_payload)
CREATE TABLE public.papers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visibility_scope text NOT NULL DEFAULT 'public_cached' CHECK (
    visibility_scope IN ('public_cached', 'group_private')
  ),
  owner_group_id uuid REFERENCES public.groups(id) ON DELETE CASCADE,
  doi text,
  arxiv_id text,
  canonical_url text,
  title text NOT NULL,
  authors jsonb NOT NULL DEFAULT '[]'::jsonb,
  authors_text text NOT NULL DEFAULT '',
  abstract text,
  year integer CHECK (year IS NULL OR (year >= 1400 AND year <= 2100)),
  venue text,
  keywords text[] NOT NULL DEFAULT '{}',
  metadata_source text NOT NULL CHECK (
    metadata_source IN ('crossref', 'openalex', 'semantic_scholar', 'arxiv', 'manual')
  ),
  provider_record_id text,
  metadata_verification_state text NOT NULL DEFAULT 'manual_unverified' CHECK (
    metadata_verification_state IN ('provider_verified', 'partial_unverified', 'manual_unverified', 'stale')
  ),
  external_fetched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_papers_visibility_scope CHECK (
    (visibility_scope = 'public_cached' AND owner_group_id IS NULL AND (doi IS NOT NULL OR arxiv_id IS NOT NULL))
    OR (visibility_scope = 'group_private' AND owner_group_id IS NOT NULL)
  ),
  CONSTRAINT chk_papers_authors_array CHECK (
    jsonb_typeof(authors) = 'array' AND jsonb_array_length(authors) <= 100
  )
);

CREATE UNIQUE INDEX idx_papers_public_doi
  ON public.papers (lower(doi))
  WHERE doi IS NOT NULL AND visibility_scope = 'public_cached';

CREATE UNIQUE INDEX idx_papers_public_arxiv
  ON public.papers (lower(arxiv_id))
  WHERE arxiv_id IS NOT NULL AND visibility_scope = 'public_cached';

CREATE INDEX idx_papers_owner_group
  ON public.papers (owner_group_id)
  WHERE owner_group_id IS NOT NULL;

CREATE INDEX idx_papers_verif_state
  ON public.papers (metadata_verification_state);

CREATE INDEX idx_papers_title_trgm
  ON public.papers USING GIN (title gin_trgm_ops);

CREATE INDEX idx_papers_authors_trgm
  ON public.papers USING GIN (authors_text gin_trgm_ops);

-- 7. public.project_papers
CREATE TABLE public.project_papers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  paper_id uuid NOT NULL REFERENCES public.papers(id) ON DELETE RESTRICT,
  added_by_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  local_summary_note text,
  local_tags text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_project_papers_id_project UNIQUE (id, project_id)
);

CREATE UNIQUE INDEX idx_project_papers_proj_paper
  ON public.project_papers (project_id, paper_id);

CREATE INDEX idx_project_papers_proj_cursor
  ON public.project_papers (project_id, created_at DESC, id DESC);

CREATE INDEX idx_project_papers_paper_id
  ON public.project_papers (paper_id);

CREATE INDEX idx_project_papers_added_by
  ON public.project_papers (added_by_user_id);

-- 8. public.reading_progress
CREATE TABLE public.reading_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_paper_id uuid NOT NULL REFERENCES public.project_papers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'unread' CHECK (
    status IN ('unread', 'reading', 'read', 'reviewed')
  ),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_reading_progress_pp_user
  ON public.reading_progress (project_paper_id, user_id);

CREATE INDEX idx_reading_progress_user_status
  ON public.reading_progress (user_id, status, updated_at DESC);

-- 9. public.discussion_threads
CREATE TABLE public.discussion_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  project_paper_id uuid NOT NULL REFERENCES public.project_papers(id) ON DELETE CASCADE,
  created_by_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  title text NOT NULL,
  is_resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_discussion_threads_project_paper_project
    FOREIGN KEY (project_paper_id, project_id)
    REFERENCES public.project_papers(id, project_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_threads_pp_cursor
  ON public.discussion_threads (project_paper_id, updated_at DESC, id DESC);

CREATE INDEX idx_threads_proj_cursor
  ON public.discussion_threads (project_id, updated_at DESC, id DESC);

CREATE INDEX idx_threads_created_by
  ON public.discussion_threads (created_by_user_id);

-- 10. public.contributions (1-level replies enforced; soft-delete via deleted_at)
CREATE TABLE public.contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.discussion_threads(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.contributions(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  contribution_type text NOT NULL CHECK (
    contribution_type IN (
      'question',
      'insight',
      'observation',
      'critique',
      'limitation',
      'research_gap_candidate',
      'resource'
    )
  ),
  epistemic_role text NOT NULL DEFAULT 'interpretation' CHECK (
    epistemic_role IN ('evidence', 'interpretation', 'hypothesis')
  ),
  body text NOT NULL,
  page_number integer CHECK (page_number IS NULL OR page_number > 0),
  section_label text,
  figure_or_table_label text,
  passage_quote text,
  is_edited boolean NOT NULL DEFAULT false,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.enforce_contribution_reply_depth()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parent_thread_id uuid;
  v_parent_parent_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.thread_id IS DISTINCT FROM NEW.thread_id THEN
    IF EXISTS (SELECT 1 FROM public.contributions c WHERE c.parent_id = NEW.id) THEN
      RAISE EXCEPTION 'Cannot change thread_id on a contribution that has replies'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    IF NEW.parent_id = NEW.id THEN
      RAISE EXCEPTION 'Contribution cannot reply to itself'
        USING ERRCODE = '23514';
    END IF;

    SELECT c.thread_id, c.parent_id
    INTO v_parent_thread_id, v_parent_parent_id
    FROM public.contributions c
    WHERE c.id = NEW.parent_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Parent contribution not found'
        USING ERRCODE = '23503';
    END IF;

    IF v_parent_thread_id <> NEW.thread_id THEN
      RAISE EXCEPTION 'Reply parent must belong to the same thread'
        USING ERRCODE = '23514';
    END IF;

    IF v_parent_parent_id IS NOT NULL THEN
      RAISE EXCEPTION 'Contribution reply depth cannot exceed 1'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_contribution_reply_depth() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_contributions_enforce_reply_depth
  BEFORE INSERT OR UPDATE OF parent_id, thread_id ON public.contributions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_contribution_reply_depth();

CREATE INDEX idx_contributions_thread_roots
  ON public.contributions (thread_id, created_at ASC, id ASC)
  WHERE parent_id IS NULL;

CREATE INDEX idx_contributions_parent_created
  ON public.contributions (parent_id, created_at ASC, id ASC)
  WHERE parent_id IS NOT NULL;

CREATE INDEX idx_contributions_author
  ON public.contributions (author_id);

CREATE INDEX idx_contributions_type
  ON public.contributions (thread_id, contribution_type)
  WHERE deleted_at IS NULL;

-- 11. public.promoted_candidates
CREATE TABLE public.promoted_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  source_contribution_id uuid NOT NULL REFERENCES public.contributions(id) ON DELETE RESTRICT,
  created_by_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  candidate_type text NOT NULL CHECK (candidate_type IN ('research_gap', 'research_idea')),
  title text NOT NULL,
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_promoted_proj_cursor
  ON public.promoted_candidates (project_id, created_at DESC, id DESC);

CREATE INDEX idx_promoted_source
  ON public.promoted_candidates (source_contribution_id);

-- 12. public.activity_events
CREATE TABLE public.activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (
    event_type IN ('member_joined', 'paper_added', 'thread_created', 'contribution_posted', 'project_updated')
  ),
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_activity_events_group_cursor
  ON public.activity_events (group_id, created_at DESC, id DESC);

CREATE INDEX idx_activity_events_proj_cursor
  ON public.activity_events (project_id, created_at DESC, id DESC)
  WHERE project_id IS NOT NULL;

CREATE INDEX idx_activity_events_actor
  ON public.activity_events (actor_user_id);

-- 13. public.notifications
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  activity_event_id uuid NOT NULL REFERENCES public.activity_events(id) ON DELETE CASCADE,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifications_user_cursor
  ON public.notifications (user_id, created_at DESC, id DESC);

CREATE INDEX idx_notifications_user_group
  ON public.notifications (user_id, group_id);

CREATE INDEX idx_notifications_user_unread
  ON public.notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX idx_notifications_activity_event
  ON public.notifications (activity_event_id);

-- 14. public.audit_logs
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid REFERENCES public.groups(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  target_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_group_cursor
  ON public.audit_logs (group_id, created_at DESC, id DESC);

CREATE INDEX idx_audit_logs_actor
  ON public.audit_logs (actor_user_id);

CREATE INDEX idx_audit_logs_target
  ON public.audit_logs (target_user_id);

-- 15. public.rate_limits
CREATE TABLE public.rate_limits (
  key text PRIMARY KEY,
  count integer NOT NULL,
  reset_at timestamptz NOT NULL
);

CREATE INDEX idx_rate_limits_reset_at
  ON public.rate_limits (reset_at);

-- 16. public.metadata_lookup_cache
CREATE TABLE public.metadata_lookup_cache (
  lookup_key text PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('hit', 'not_found', 'error')),
  paper_id uuid REFERENCES public.papers(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL
);

CREATE INDEX idx_metadata_lookup_cache_expires_at
  ON public.metadata_lookup_cache (expires_at);

-- ============================================================================
-- 4. updated_at Triggers on All Tables with updated_at
-- ============================================================================
CREATE TRIGGER set_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER set_groups_updated_at
  BEFORE UPDATE ON public.groups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER set_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER set_papers_updated_at
  BEFORE UPDATE ON public.papers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER set_project_papers_updated_at
  BEFORE UPDATE ON public.project_papers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER set_reading_progress_updated_at
  BEFORE UPDATE ON public.reading_progress
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER set_discussion_threads_updated_at
  BEFORE UPDATE ON public.discussion_threads
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER set_promoted_candidates_updated_at
  BEFORE UPDATE ON public.promoted_candidates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
