-- Milestone M0: Row Level Security, Non-Recursive Authz Helpers, Privacy Guards & Atomic RPCs

-- ============================================================================
-- 1. Enable RLS on All 16 Tables & Revoke Anonymous Privileges
-- ============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.papers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_papers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reading_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discussion_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promoted_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.metadata_lookup_cache ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON public.rate_limits FROM authenticated, anon;
REVOKE ALL ON public.metadata_lookup_cache FROM authenticated, anon;

-- ============================================================================
-- 2. Non-Recursive SECURITY DEFINER Authorization Helpers
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_group_member(p_group_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.has_group_role(p_group_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.user_id = auth.uid()
      AND gm.role = ANY(p_roles)
  );
$$;

-- Helper for initial group-owner membership bootstrap without querying groups under RLS
CREATE OR REPLACE FUNCTION public.is_group_record_owner(p_group_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.groups g
    WHERE g.id = p_group_id
      AND g.owner_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.project_group_id(p_project_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.group_id
  FROM public.projects p
  WHERE p.id = p_project_id;
$$;

CREATE OR REPLACE FUNCTION public.is_project_member(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.group_members gm ON gm.group_id = p.group_id
    WHERE p.id = p_project_id
      AND gm.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_project_paper_member(p_project_paper_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.project_papers pp
    JOIN public.projects p ON p.id = pp.project_id
    JOIN public.group_members gm ON gm.group_id = p.group_id
    WHERE pp.id = p_project_paper_id
      AND gm.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.thread_group_id(p_thread_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.group_id
  FROM public.discussion_threads dt
  JOIN public.projects p ON p.id = dt.project_id
  WHERE dt.id = p_thread_id;
$$;

CREATE OR REPLACE FUNCTION public.is_thread_member(p_thread_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.discussion_threads dt
    JOIN public.projects p ON p.id = dt.project_id
    JOIN public.group_members gm ON gm.group_id = p.group_id
    WHERE dt.id = p_thread_id
      AND gm.user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_group_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_group_role(uuid, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_group_record_owner(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.project_group_id(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_project_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_project_paper_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.thread_group_id(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_thread_member(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_group_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_group_role(uuid, text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_group_record_owner(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.project_group_id(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_project_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_project_paper_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.thread_group_id(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_thread_member(uuid) TO authenticated, service_role;

-- ============================================================================
-- 3. Privacy-Safe Profile Controls & Peer Profile RPC (V-14 / PRIV-02)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.prevent_client_email_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF NEW.email IS DISTINCT FROM OLD.email
       OR NEW.email_verified_at IS DISTINCT FROM OLD.email_verified_at THEN
      RAISE EXCEPTION 'Direct modification of email or email_verified_at is not permitted'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_prevent_client_email_change ON public.users;
CREATE TRIGGER trg_users_prevent_client_email_change
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_client_email_change();

CREATE OR REPLACE FUNCTION public.list_group_peer_profiles(p_group_id uuid)
RETURNS TABLE (
  user_id uuid,
  role text,
  joined_at timestamptz,
  display_name text,
  avatar_url text,
  short_bio text,
  institution text,
  academic_level text,
  research_interests text[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_group_member(p_group_id) THEN
    RAISE EXCEPTION 'Access denied: not a member of this group'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    gm.user_id,
    gm.role,
    gm.joined_at,
    u.display_name,
    u.avatar_url,
    u.short_bio,
    u.institution,
    u.academic_level,
    u.research_interests
  FROM public.group_members gm
  JOIN public.users u ON u.id = gm.user_id
  WHERE gm.group_id = p_group_id
  ORDER BY gm.joined_at ASC, gm.user_id ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_group_peer_profiles(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_group_peer_profiles(uuid) TO authenticated, service_role;

-- ============================================================================
-- 4. RLS Policies for All MVP Tables
-- ============================================================================

-- 1) public.users (strictly own row; peers use list_group_peer_profiles)
CREATE POLICY users_select_own
  ON public.users
  FOR SELECT
  TO authenticated
  USING (id = auth.uid());

CREATE POLICY users_update_own
  ON public.users
  FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- 2) public.groups
REVOKE UPDATE ON public.groups FROM authenticated;
GRANT UPDATE (name, description) ON public.groups TO authenticated;

CREATE OR REPLACE FUNCTION public.prevent_group_owner_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     OR COALESCE(current_setting('request.jwt.claim.role', true), '') IN ('authenticated', 'anon') THEN
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
      RAISE EXCEPTION 'Direct modification of groups.owner_id is not permitted'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_groups_prevent_owner_change ON public.groups;
CREATE TRIGGER trg_groups_prevent_owner_change
  BEFORE UPDATE ON public.groups
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_group_owner_change();

CREATE POLICY groups_select_member
  ON public.groups
  FOR SELECT
  TO authenticated
  USING (public.is_group_member(id));

CREATE POLICY groups_insert_owner
  ON public.groups
  FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY groups_update_admin
  ON public.groups
  FOR UPDATE
  TO authenticated
  USING (public.has_group_role(id, ARRAY['owner', 'admin']))
  WITH CHECK (public.has_group_role(id, ARRAY['owner', 'admin']));

CREATE POLICY groups_delete_owner
  ON public.groups
  FOR DELETE
  TO authenticated
  USING (public.has_group_role(id, ARRAY['owner']));

-- 3) public.group_members (non-recursive; hierarchy-enforced)
REVOKE UPDATE ON public.group_members FROM authenticated;
GRANT UPDATE (role) ON public.group_members TO authenticated;

CREATE POLICY group_members_select_member
  ON public.group_members
  FOR SELECT
  TO authenticated
  USING (public.is_group_member(group_id));

CREATE POLICY group_members_insert_authorized
  ON public.group_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (public.has_group_role(group_id, ARRAY['owner']) AND role IN ('admin', 'member'))
    OR (public.has_group_role(group_id, ARRAY['admin']) AND role = 'member')
    OR (
      user_id = auth.uid()
      AND role = 'owner'
      AND public.is_group_record_owner(group_id)
    )
  );

CREATE POLICY group_members_update_hierarchy
  ON public.group_members
  FOR UPDATE
  TO authenticated
  USING (
    (public.has_group_role(group_id, ARRAY['owner']) AND role <> 'owner')
    OR (public.has_group_role(group_id, ARRAY['admin']) AND role = 'member')
  )
  WITH CHECK (
    (public.has_group_role(group_id, ARRAY['owner']) AND role IN ('admin', 'member'))
    OR (public.has_group_role(group_id, ARRAY['admin']) AND role = 'member')
  );

CREATE POLICY group_members_delete_hierarchy_or_leave
  ON public.group_members
  FOR DELETE
  TO authenticated
  USING (
    (public.has_group_role(group_id, ARRAY['owner']) AND role <> 'owner' AND user_id <> auth.uid())
    OR (public.has_group_role(group_id, ARRAY['admin']) AND role = 'member')
    OR (user_id = auth.uid() AND role <> 'owner')
  );

-- 4) public.group_invitations
CREATE POLICY group_invitations_select_admin
  ON public.group_invitations
  FOR SELECT
  TO authenticated
  USING (public.has_group_role(group_id, ARRAY['owner', 'admin']));

CREATE POLICY group_invitations_select_verified_invitee
  ON public.group_invitations
  FOR SELECT
  TO authenticated
  USING (
    status = 'pending'
    AND invited_email IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = auth.uid()
        AND u.email_verified_at IS NOT NULL
        AND lower(u.email) = lower(group_invitations.invited_email)
    )
  );

CREATE POLICY group_invitations_insert_admin
  ON public.group_invitations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_group_role(group_id, ARRAY['owner', 'admin'])
    AND invited_by_user_id = auth.uid()
  );

CREATE POLICY group_invitations_update_admin
  ON public.group_invitations
  FOR UPDATE
  TO authenticated
  USING (public.has_group_role(group_id, ARRAY['owner', 'admin']))
  WITH CHECK (public.has_group_role(group_id, ARRAY['owner', 'admin']));

CREATE POLICY group_invitations_delete_admin
  ON public.group_invitations
  FOR DELETE
  TO authenticated
  USING (public.has_group_role(group_id, ARRAY['owner', 'admin']));

-- 5) public.projects
REVOKE UPDATE ON public.projects FROM authenticated;
GRANT UPDATE (title, description, research_objectives, status) ON public.projects TO authenticated;

CREATE OR REPLACE FUNCTION public.prevent_project_immutable_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     OR COALESCE(current_setting('request.jwt.claim.role', true), '') IN ('authenticated', 'anon') THEN
    IF NEW.group_id IS DISTINCT FROM OLD.group_id
       OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id THEN
      RAISE EXCEPTION 'Direct modification of projects.group_id or projects.created_by_user_id is not permitted'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_projects_prevent_immutable_change ON public.projects;
CREATE TRIGGER trg_projects_prevent_immutable_change
  BEFORE UPDATE ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_project_immutable_change();

CREATE POLICY projects_select_member
  ON public.projects
  FOR SELECT
  TO authenticated
  USING (public.is_group_member(group_id));

CREATE POLICY projects_insert_member
  ON public.projects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_group_member(group_id)
    AND created_by_user_id = auth.uid()
  );

CREATE POLICY projects_update_member
  ON public.projects
  FOR UPDATE
  TO authenticated
  USING (public.is_group_member(group_id))
  WITH CHECK (public.is_group_member(group_id));

CREATE POLICY projects_delete_admin_or_creator
  ON public.projects
  FOR DELETE
  TO authenticated
  USING (
    public.has_group_role(group_id, ARRAY['owner', 'admin'])
    OR (public.is_group_member(group_id) AND created_by_user_id = auth.uid())
  );

-- 6) public.papers (public_cached: auth SELECT, service_role writes; group_private: group member CRUD)
REVOKE UPDATE ON public.papers FROM authenticated;
GRANT UPDATE (canonical_url, title, authors, authors_text, abstract, year, venue, keywords) ON public.papers TO authenticated;

CREATE POLICY papers_select_public_cached
  ON public.papers
  FOR SELECT
  TO authenticated
  USING (visibility_scope = 'public_cached');

CREATE POLICY papers_select_group_private
  ON public.papers
  FOR SELECT
  TO authenticated
  USING (
    visibility_scope = 'group_private'
    AND owner_group_id IS NOT NULL
    AND public.is_group_member(owner_group_id)
  );

CREATE POLICY papers_insert_group_private
  ON public.papers
  FOR INSERT
  TO authenticated
  WITH CHECK (
    visibility_scope = 'group_private'
    AND owner_group_id IS NOT NULL
    AND public.is_group_member(owner_group_id)
  );

CREATE POLICY papers_update_group_private
  ON public.papers
  FOR UPDATE
  TO authenticated
  USING (
    visibility_scope = 'group_private'
    AND owner_group_id IS NOT NULL
    AND public.is_group_member(owner_group_id)
  )
  WITH CHECK (
    visibility_scope = 'group_private'
    AND owner_group_id IS NOT NULL
    AND public.is_group_member(owner_group_id)
  );

CREATE POLICY papers_delete_group_private
  ON public.papers
  FOR DELETE
  TO authenticated
  USING (
    visibility_scope = 'group_private'
    AND owner_group_id IS NOT NULL
    AND public.is_group_member(owner_group_id)
  );

-- 7) public.project_papers
REVOKE UPDATE ON public.project_papers FROM authenticated;
GRANT UPDATE (local_summary_note, local_tags) ON public.project_papers TO authenticated;

CREATE POLICY project_papers_select_member
  ON public.project_papers
  FOR SELECT
  TO authenticated
  USING (public.is_project_member(project_id));

CREATE POLICY project_papers_insert_member
  ON public.project_papers
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_project_member(project_id)
    AND added_by_user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.papers pa
      WHERE pa.id = paper_id
        AND (
          pa.visibility_scope = 'public_cached'
          OR pa.owner_group_id = public.project_group_id(project_id)
        )
    )
  );

CREATE POLICY project_papers_update_member
  ON public.project_papers
  FOR UPDATE
  TO authenticated
  USING (public.is_project_member(project_id))
  WITH CHECK (
    public.is_project_member(project_id)
    AND EXISTS (
      SELECT 1
      FROM public.papers pa
      WHERE pa.id = paper_id
        AND (
          pa.visibility_scope = 'public_cached'
          OR pa.owner_group_id = public.project_group_id(project_id)
        )
    )
  );

CREATE POLICY project_papers_delete_member
  ON public.project_papers
  FOR DELETE
  TO authenticated
  USING (public.is_project_member(project_id));

-- 8) public.reading_progress (strictly own-user per PO-07)
REVOKE UPDATE ON public.reading_progress FROM authenticated;
GRANT UPDATE (status) ON public.reading_progress TO authenticated;

CREATE POLICY reading_progress_select_own
  ON public.reading_progress
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_project_paper_member(project_paper_id)
  );

CREATE POLICY reading_progress_insert_own
  ON public.reading_progress
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_project_paper_member(project_paper_id)
  );

CREATE POLICY reading_progress_update_own
  ON public.reading_progress
  FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_project_paper_member(project_paper_id)
  )
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_project_paper_member(project_paper_id)
  );

CREATE POLICY reading_progress_delete_own
  ON public.reading_progress
  FOR DELETE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_project_paper_member(project_paper_id)
  );

-- 9) public.discussion_threads
REVOKE UPDATE ON public.discussion_threads FROM authenticated;
GRANT UPDATE (title, is_resolved) ON public.discussion_threads TO authenticated;

CREATE POLICY discussion_threads_select_member
  ON public.discussion_threads
  FOR SELECT
  TO authenticated
  USING (public.is_project_member(project_id));

CREATE POLICY discussion_threads_insert_member
  ON public.discussion_threads
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_project_member(project_id)
    AND created_by_user_id = auth.uid()
  );

CREATE POLICY discussion_threads_update_owner_or_mod
  ON public.discussion_threads
  FOR UPDATE
  TO authenticated
  USING (
    public.is_project_member(project_id)
    AND (
      created_by_user_id = auth.uid()
      OR public.has_group_role(public.project_group_id(project_id), ARRAY['owner', 'admin'])
    )
  )
  WITH CHECK (
    public.is_project_member(project_id)
    AND (
      created_by_user_id = auth.uid()
      OR public.has_group_role(public.project_group_id(project_id), ARRAY['owner', 'admin'])
    )
  );

CREATE POLICY discussion_threads_delete_owner_or_mod
  ON public.discussion_threads
  FOR DELETE
  TO authenticated
  USING (
    public.is_project_member(project_id)
    AND (
      created_by_user_id = auth.uid()
      OR public.has_group_role(public.project_group_id(project_id), ARRAY['owner', 'admin'])
    )
  );

-- 10) public.contributions (no direct hard DELETE for authenticated)
REVOKE UPDATE ON public.contributions FROM authenticated;
GRANT UPDATE (
  contribution_type,
  epistemic_role,
  body,
  page_number,
  section_label,
  figure_or_table_label,
  passage_quote,
  is_edited,
  edited_at,
  deleted_at
) ON public.contributions TO authenticated;

CREATE POLICY contributions_select_member
  ON public.contributions
  FOR SELECT
  TO authenticated
  USING (public.is_thread_member(thread_id));

CREATE POLICY contributions_insert_author
  ON public.contributions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND public.is_thread_member(thread_id)
  );

CREATE POLICY contributions_update_author_or_mod
  ON public.contributions
  FOR UPDATE
  TO authenticated
  USING (
    public.is_thread_member(thread_id)
    AND (
      author_id = auth.uid()
      OR public.has_group_role(public.thread_group_id(thread_id), ARRAY['owner', 'admin'])
    )
  )
  WITH CHECK (
    public.is_thread_member(thread_id)
    AND (
      author_id = auth.uid()
      OR public.has_group_role(public.thread_group_id(thread_id), ARRAY['owner', 'admin'])
    )
  );

-- 11) public.promoted_candidates
REVOKE UPDATE ON public.promoted_candidates FROM authenticated;
GRANT UPDATE (candidate_type, title, summary) ON public.promoted_candidates TO authenticated;

CREATE POLICY promoted_candidates_select_member
  ON public.promoted_candidates
  FOR SELECT
  TO authenticated
  USING (public.is_project_member(project_id));

CREATE POLICY promoted_candidates_insert_member
  ON public.promoted_candidates
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_project_member(project_id)
    AND created_by_user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.contributions c
      JOIN public.discussion_threads dt ON dt.id = c.thread_id
      WHERE c.id = source_contribution_id
        AND dt.project_id = promoted_candidates.project_id
    )
  );

CREATE POLICY promoted_candidates_update_owner_or_mod
  ON public.promoted_candidates
  FOR UPDATE
  TO authenticated
  USING (
    public.is_project_member(project_id)
    AND (
      created_by_user_id = auth.uid()
      OR public.has_group_role(public.project_group_id(project_id), ARRAY['owner', 'admin'])
    )
  )
  WITH CHECK (
    public.is_project_member(project_id)
    AND (
      created_by_user_id = auth.uid()
      OR public.has_group_role(public.project_group_id(project_id), ARRAY['owner', 'admin'])
    )
  );

CREATE POLICY promoted_candidates_delete_owner_or_mod
  ON public.promoted_candidates
  FOR DELETE
  TO authenticated
  USING (
    public.is_project_member(project_id)
    AND (
      created_by_user_id = auth.uid()
      OR public.has_group_role(public.project_group_id(project_id), ARRAY['owner', 'admin'])
    )
  );

-- 12) public.activity_events (SELECT for members; writes server-only via service_role)
CREATE POLICY activity_events_select_member
  ON public.activity_events
  FOR SELECT
  TO authenticated
  USING (public.is_group_member(group_id));

-- 13) public.notifications (SELECT & UPDATE read_at only when user_id = auth.uid() AND live member; V-02)
REVOKE UPDATE ON public.notifications FROM authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;

CREATE POLICY notifications_select_own_member
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_group_member(group_id)
  );

CREATE POLICY notifications_update_own_member
  ON public.notifications
  FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_group_member(group_id)
  )
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_group_member(group_id)
  );

-- 14) public.audit_logs (SELECT for owner/admin; writes server-only via service_role)
CREATE POLICY audit_logs_select_admin
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (
    group_id IS NOT NULL
    AND public.has_group_role(group_id, ARRAY['owner', 'admin'])
  );

-- 15 & 16) public.rate_limits & public.metadata_lookup_cache
-- RLS enabled, zero client policies, all client privileges revoked above (service_role only).

-- ============================================================================
-- 5. Atomic Server-Only (service_role) Security & Rate-Limit RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
RETURNS TABLE (
  allowed boolean,
  remaining integer,
  reset_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_next_reset timestamptz;
  v_count integer;
  v_reset_at timestamptz;
BEGIN
  IF p_key IS NULL OR length(trim(p_key)) = 0 THEN
    RAISE EXCEPTION 'p_key must be a non-empty string' USING ERRCODE = '22023';
  END IF;

  IF p_limit IS NULL OR p_limit <= 0 THEN
    RAISE EXCEPTION 'p_limit must be positive' USING ERRCODE = '22023';
  END IF;

  IF p_window_seconds IS NULL OR p_window_seconds <= 0 THEN
    RAISE EXCEPTION 'p_window_seconds must be positive' USING ERRCODE = '22023';
  END IF;

  v_next_reset := v_now + make_interval(secs => p_window_seconds);

  INSERT INTO public.rate_limits AS rl (key, count, reset_at)
  VALUES (p_key, 1, v_next_reset)
  ON CONFLICT (key) DO UPDATE
  SET
    count = CASE
      WHEN rl.reset_at <= v_now THEN 1
      ELSE rl.count + 1
    END,
    reset_at = CASE
      WHEN rl.reset_at <= v_now THEN v_next_reset
      ELSE rl.reset_at
    END
  RETURNING rl.count, rl.reset_at
  INTO v_count, v_reset_at;

  allowed := (v_count <= p_limit);
  remaining := GREATEST(0, p_limit - v_count);
  reset_at := v_reset_at;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.remove_group_member_and_purge(
  p_group_id uuid,
  p_target_user_id uuid,
  p_actor_user_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target_role text;
  v_actor_role text;
BEGIN
  IF p_group_id IS NULL OR p_target_user_id IS NULL OR p_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'p_group_id, p_target_user_id, and p_actor_user_id are required'
      USING ERRCODE = '22023';
  END IF;

  SELECT gm.role
  INTO v_target_role
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.user_id = p_target_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_target_role = 'owner' THEN
    RAISE EXCEPTION 'Cannot remove group owner; transfer ownership first'
      USING ERRCODE = '42501';
  END IF;

  IF p_actor_user_id IS DISTINCT FROM p_target_user_id THEN
    SELECT gm.role
    INTO v_actor_role
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.user_id = p_actor_user_id;

    IF v_actor_role IS NULL OR v_actor_role NOT IN ('owner', 'admin') THEN
      RAISE EXCEPTION 'Actor lacks permission to remove group member'
        USING ERRCODE = '42501';
    END IF;

    IF v_actor_role = 'admin' AND v_target_role <> 'member' THEN
      RAISE EXCEPTION 'Admins cannot remove owners or other admins'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  DELETE FROM public.group_members
  WHERE group_id = p_group_id
    AND user_id = p_target_user_id;

  DELETE FROM public.notifications
  WHERE user_id = p_target_user_id
    AND group_id = p_group_id;

  INSERT INTO public.audit_logs (group_id, actor_user_id, target_user_id, action, details)
  VALUES (
    p_group_id,
    p_actor_user_id,
    p_target_user_id,
    CASE
      WHEN p_actor_user_id = p_target_user_id THEN 'member_left'
      ELSE 'member_removed'
    END,
    jsonb_build_object(
      'previous_role', v_target_role,
      'reason', p_reason
    )
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.remove_group_member_and_purge(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_group_member_and_purge(uuid, uuid, uuid, text) TO service_role;
