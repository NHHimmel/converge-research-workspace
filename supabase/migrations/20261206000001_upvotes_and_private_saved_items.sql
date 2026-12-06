-- Converge Upgrade: Comment Upvotes, User-Defined Saved Categories & Strictly Private Saved Items
-- Adds:
--   1. public.contribution_upvotes (unique (user_id, contribution_id), active group member RLS)
--   2. public.user_saved_categories (unique (user_id, lower(name)), starter defaults, strict user_id = auth.uid() RLS)
-- Updates:
--   3. public.promoted_candidates (migrates created_by_user_id -> user_id, replaces candidate_type with category_id FK,
--      replaces group-readable/moderator RLS policies with strict user_id = auth.uid() + active project membership RLS)

-- ============================================================================
-- 1. Comment Upvotes (public.contribution_upvotes)
-- ============================================================================
CREATE TABLE public.contribution_upvotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contribution_id uuid NOT NULL REFERENCES public.contributions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_contribution_upvotes_user_contribution UNIQUE (user_id, contribution_id)
);

CREATE INDEX idx_contribution_upvotes_contribution_id
  ON public.contribution_upvotes (contribution_id);

CREATE INDEX idx_contribution_upvotes_user_created
  ON public.contribution_upvotes (user_id, created_at DESC);

-- Non-recursive SECURITY DEFINER helpers for contribution group membership
CREATE OR REPLACE FUNCTION public.is_contribution_member(p_contribution_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.contributions c
    JOIN public.discussion_threads dt ON dt.id = c.thread_id
    JOIN public.projects p ON p.id = dt.project_id
    JOIN public.group_members gm ON gm.group_id = p.group_id
    WHERE c.id = p_contribution_id
      AND gm.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.can_upvote_contribution(p_contribution_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.contributions c
    JOIN public.discussion_threads dt ON dt.id = c.thread_id
    JOIN public.projects p ON p.id = dt.project_id
    JOIN public.group_members gm ON gm.group_id = p.group_id
    WHERE c.id = p_contribution_id
      AND c.deleted_at IS NULL
      AND gm.user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_contribution_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_upvote_contribution(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_contribution_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_upvote_contribution(uuid) TO authenticated, service_role;

ALTER TABLE public.contribution_upvotes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.contribution_upvotes FROM anon;
REVOKE UPDATE ON public.contribution_upvotes FROM authenticated;

CREATE POLICY contribution_upvotes_select_member
  ON public.contribution_upvotes
  FOR SELECT
  TO authenticated
  USING (public.is_contribution_member(contribution_id));

CREATE POLICY contribution_upvotes_insert_member_own
  ON public.contribution_upvotes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.can_upvote_contribution(contribution_id)
  );

CREATE POLICY contribution_upvotes_delete_member_own
  ON public.contribution_upvotes
  FOR DELETE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_contribution_member(contribution_id)
  );

-- ============================================================================
-- 2. User-Defined Saved Categories (public.user_saved_categories)
-- ============================================================================
CREATE TABLE public.user_saved_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (
    btrim(name) = name
    AND length(name) BETWEEN 1 AND 80
    AND position(chr(0) in name) = 0
  ),
  is_default boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 100 CHECK (sort_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_saved_categories_id_user UNIQUE (id, user_id)
);

-- Case-insensitive normalized uniqueness per user (name is trimmed by trigger + CHECK)
CREATE UNIQUE INDEX idx_user_saved_categories_user_name_lower
  ON public.user_saved_categories (user_id, lower(name));

CREATE INDEX idx_user_saved_categories_user_order
  ON public.user_saved_categories (user_id, sort_order ASC, created_at ASC, id ASC);

CREATE OR REPLACE FUNCTION public.normalize_saved_category_name()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.name IS NOT NULL THEN
    NEW.name := btrim(NEW.name);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_saved_categories_normalize_name ON public.user_saved_categories;
CREATE TRIGGER trg_user_saved_categories_normalize_name
  BEFORE INSERT OR UPDATE OF name ON public.user_saved_categories
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_saved_category_name();

CREATE TRIGGER set_user_saved_categories_updated_at
  BEFORE UPDATE ON public.user_saved_categories
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Starter category seeding ("Research Gap", "Key Idea", "Methodology")
CREATE OR REPLACE FUNCTION public.seed_default_saved_categories(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.user_saved_categories (user_id, name, is_default, sort_order)
  VALUES
    (p_user_id, 'Research Gap', true, 10),
    (p_user_id, 'Key Idea', true, 20),
    (p_user_id, 'Methodology', true, 30)
  ON CONFLICT (user_id, lower(name)) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.seed_default_saved_categories(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_default_saved_categories(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.handle_new_user_saved_categories()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.seed_default_saved_categories(NEW.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user_saved_categories() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_users_seed_default_saved_categories ON public.users;
CREATE TRIGGER trg_users_seed_default_saved_categories
  AFTER INSERT ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user_saved_categories();

-- Safe authenticated RPC: ensures caller has starter categories if they currently have none,
-- and returns caller's ordered categories.
CREATE OR REPLACE FUNCTION public.ensure_default_saved_categories()
RETURNS SETOF public.user_saved_categories
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.user_saved_categories usc
    WHERE usc.user_id = v_user_id
  ) THEN
    PERFORM public.seed_default_saved_categories(v_user_id);
  END IF;

  RETURN QUERY
  SELECT usc.*
  FROM public.user_saved_categories usc
  WHERE usc.user_id = v_user_id
  ORDER BY usc.sort_order ASC, usc.created_at ASC, usc.id ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_default_saved_categories() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_default_saved_categories() TO authenticated, service_role;

-- Strictly private RLS for public.user_saved_categories (user_id = auth.uid())
ALTER TABLE public.user_saved_categories ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_saved_categories FROM anon;
REVOKE UPDATE ON public.user_saved_categories FROM authenticated;
GRANT UPDATE (name, sort_order) ON public.user_saved_categories TO authenticated;

CREATE POLICY user_saved_categories_select_own
  ON public.user_saved_categories
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY user_saved_categories_insert_own
  ON public.user_saved_categories
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY user_saved_categories_update_own
  ON public.user_saved_categories
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY user_saved_categories_delete_own
  ON public.user_saved_categories
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- Backfill starter categories for all existing users
INSERT INTO public.user_saved_categories (user_id, name, is_default, sort_order)
SELECT u.id, starter.name, true, starter.sort_order
FROM public.users u
CROSS JOIN (
  VALUES
    ('Research Gap', 10),
    ('Key Idea', 20),
    ('Methodology', 30)
) AS starter(name, sort_order)
ON CONFLICT (user_id, lower(name)) DO NOTHING;

-- ============================================================================
-- 3. Strictly Private Saved Items (public.promoted_candidates)
-- ============================================================================

-- Drop all legacy group-readable / moderator-writable policies
DROP POLICY IF EXISTS promoted_candidates_select_member ON public.promoted_candidates;
DROP POLICY IF EXISTS promoted_candidates_insert_member ON public.promoted_candidates;
DROP POLICY IF EXISTS promoted_candidates_update_owner_or_mod ON public.promoted_candidates;
DROP POLICY IF EXISTS promoted_candidates_delete_owner_or_mod ON public.promoted_candidates;

-- Rename created_by_user_id -> user_id with ON DELETE CASCADE (strictly private user-owned rows)
ALTER TABLE public.promoted_candidates
  DROP CONSTRAINT IF EXISTS promoted_candidates_created_by_user_id_fkey;

ALTER TABLE public.promoted_candidates
  RENAME COLUMN created_by_user_id TO user_id;

ALTER TABLE public.promoted_candidates
  ADD CONSTRAINT promoted_candidates_user_id_fkey
    FOREIGN KEY (user_id)
    REFERENCES public.users(id)
    ON DELETE CASCADE;

-- Add category_id, backfill cleanly from legacy candidate_type, enforce composite ownership FK, drop candidate_type
ALTER TABLE public.promoted_candidates
  ADD COLUMN category_id uuid;

UPDATE public.promoted_candidates pc
SET category_id = usc.id
FROM public.user_saved_categories usc
WHERE usc.user_id = pc.user_id
  AND lower(usc.name) = CASE pc.candidate_type
    WHEN 'research_gap' THEN 'research gap'
    WHEN 'research_idea' THEN 'key idea'
    ELSE 'research gap'
  END;

UPDATE public.promoted_candidates pc
SET category_id = (
  SELECT usc.id
  FROM public.user_saved_categories usc
  WHERE usc.user_id = pc.user_id
  ORDER BY usc.sort_order ASC, usc.created_at ASC, usc.id ASC
  LIMIT 1
)
WHERE pc.category_id IS NULL;

ALTER TABLE public.promoted_candidates
  ALTER COLUMN category_id SET NOT NULL;

ALTER TABLE public.promoted_candidates
  ADD CONSTRAINT fk_promoted_candidates_category_owner
    FOREIGN KEY (category_id, user_id)
    REFERENCES public.user_saved_categories (id, user_id)
    ON DELETE NO ACTION;

ALTER TABLE public.promoted_candidates
  DROP COLUMN candidate_type;

-- Deduplicate any legacy rows where a user saved the same contribution multiple times,
-- keeping the most recently updated saved item per (user_id, source_contribution_id).
DELETE FROM public.promoted_candidates pc
USING (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY user_id, source_contribution_id
      ORDER BY updated_at DESC, created_at DESC, id DESC
    ) AS rn
  FROM public.promoted_candidates
) ranked
WHERE pc.id = ranked.id
  AND ranked.rn > 1;

-- Enforce 1:1 private saved record per (user_id, source_contribution_id)
CREATE UNIQUE INDEX idx_promoted_user_source
  ON public.promoted_candidates (user_id, source_contribution_id);

ALTER TABLE public.promoted_candidates
  ADD CONSTRAINT uq_promoted_candidates_user_source
    UNIQUE USING INDEX idx_promoted_user_source;

-- Indexes optimized for private per-user saved item queries
CREATE INDEX idx_promoted_user_proj_cursor
  ON public.promoted_candidates (user_id, project_id, created_at DESC, id DESC);

CREATE INDEX idx_promoted_user_proj_cat_cursor
  ON public.promoted_candidates (user_id, project_id, category_id, created_at DESC, id DESC);

CREATE INDEX idx_promoted_user_cursor
  ON public.promoted_candidates (user_id, created_at DESC, id DESC);

CREATE INDEX idx_promoted_category_id
  ON public.promoted_candidates (category_id);

-- Update column-level privileges (only category_id, title, summary are mutable)
REVOKE ALL ON public.promoted_candidates FROM anon;
REVOKE UPDATE ON public.promoted_candidates FROM authenticated;
GRANT UPDATE (category_id, title, summary) ON public.promoted_candidates TO authenticated;

-- Strictly private RLS policies (user_id = auth.uid() AND live project membership)
-- Other group members (including group owners/admins) cannot read, update, or delete another user's saved items.
CREATE POLICY promoted_candidates_select_own
  ON public.promoted_candidates
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_project_member(project_id)
  );

CREATE POLICY promoted_candidates_insert_own
  ON public.promoted_candidates
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_project_member(project_id)
    AND EXISTS (
      SELECT 1
      FROM public.user_saved_categories usc
      WHERE usc.id = category_id
        AND usc.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1
      FROM public.contributions c
      JOIN public.discussion_threads dt ON dt.id = c.thread_id
      WHERE c.id = source_contribution_id
        AND c.deleted_at IS NULL
        AND dt.project_id = promoted_candidates.project_id
    )
  );

CREATE POLICY promoted_candidates_update_own
  ON public.promoted_candidates
  FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_project_member(project_id)
  )
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_project_member(project_id)
    AND EXISTS (
      SELECT 1
      FROM public.user_saved_categories usc
      WHERE usc.id = category_id
        AND usc.user_id = auth.uid()
    )
  );

CREATE POLICY promoted_candidates_delete_own
  ON public.promoted_candidates
  FOR DELETE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_project_member(project_id)
  );
