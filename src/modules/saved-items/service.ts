import "server-only";

import { requireProjectAccess, type DbClientLike } from "@/lib/authz/guards";
import {
  buildPageResult,
  decodeCursor,
  type PageResult,
} from "@/lib/db/cursor";
import {
  conflictError,
  forbiddenError,
  internalError,
  notFoundError,
  validationError,
} from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  contributionTypeSchema,
  epistemicRoleSchema,
  formatZodErrors,
  uuidSchema,
  type ContributionType,
  type EpistemicRole,
} from "@/lib/validation/primitives";
import {
  createCategorySchema,
  listMySavedItemsQuerySchema,
  listProjectSavedItemsQuerySchema,
  saveItemSchema,
  updateSavedItemSchema,
  type CreateCategoryInput,
  type ListMySavedItemsQuery,
  type ListProjectSavedItemsQuery,
  type SaveItemInput,
  type UpdateSavedItemInput,
} from "@/modules/saved-items/schemas";
import type {
  ContributionSavedItemDTO,
  RemoveSavedItemResult,
  SavedCategoryDTO,
  SavedCategoryWithCountDTO,
  SavedItemDTO,
  SavedItemFilterOptionsDTO,
  SavedItemProjectOptionDTO,
} from "@/modules/saved-items/types";

export type SavedItemsDbClient = ReturnType<typeof createAdminSupabaseClient>;

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

const SAVED_CATEGORY_SELECT =
  "id, user_id, name, is_default, sort_order, created_at, updated_at";

const SAVED_ITEM_SELECT =
  "id, project_id, source_contribution_id, user_id, category_id, title, summary, created_at, updated_at";

function assertValidUuidOrNotFound(id: string, entityLabel: string): string {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) {
    throw notFoundError(`${entityLabel} not found`);
  }
  return parsed.data;
}

function assertValidUserId(userId: string): string {
  const parsed = uuidSchema.safeParse(userId);
  if (!parsed.success) {
    throw validationError("Invalid user identifier");
  }
  return parsed.data;
}

function parseIsoCursor(
  cursor: string | undefined,
): { sortVal: string; id: string } | null {
  if (!cursor) {
    return null;
  }
  const decoded = decodeCursor(cursor);
  if (
    !ISO_TIMESTAMP_REGEX.test(decoded.sortVal) ||
    Number.isNaN(Date.parse(decoded.sortVal))
  ) {
    throw validationError("Invalid pagination cursor");
  }
  return decoded;
}

function buildDescKeysetFilter(
  column: string,
  cursor: { sortVal: string; id: string },
): string {
  return `${column}.lt."${cursor.sortVal}",and(${column}.eq."${cursor.sortVal}",id.lt."${cursor.id}")`;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function getPgErrorCode(error: unknown): string | undefined {
  if (error !== null && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

async function resolveUserClient(
  client?: SavedItemsDbClient,
): Promise<SavedItemsDbClient> {
  if (client) {
    return client;
  }
  return (await createServerSupabaseClient()) as unknown as SavedItemsDbClient;
}

function parseContributionType(raw: unknown): ContributionType {
  const parsed = contributionTypeSchema.safeParse(raw);
  return parsed.success ? parsed.data : "observation";
}

function parseEpistemicRole(raw: unknown): EpistemicRole {
  const parsed = epistemicRoleSchema.safeParse(raw);
  return parsed.success ? parsed.data : "interpretation";
}

function mapCategoryRow(row: Record<string, unknown>): SavedCategoryDTO {
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    isDefault: Boolean(row.is_default),
    sortOrder: typeof row.sort_order === "number" ? row.sort_order : 100,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function sortCategories(categories: SavedCategoryDTO[]): SavedCategoryDTO[] {
  return [...categories].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    if (a.createdAt !== b.createdAt) {
      return a.createdAt.localeCompare(b.createdAt);
    }
    return a.id.localeCompare(b.id);
  });
}

async function fetchGroupPeerDisplayNames(
  db: SavedItemsDbClient,
  groupIds: string[],
): Promise<Map<string, Map<string, string>>> {
  const result = new Map<string, Map<string, string>>();
  if (groupIds.length === 0) {
    return result;
  }

  const entries = await Promise.all(
    groupIds.map(async (groupId) => {
      const { data, error } = await db.rpc("list_group_peer_profiles", {
        p_group_id: groupId,
      });
      const map = new Map<string, string>();
      if (error) {
        logger.warn("Failed to load group peer profiles for saved items", {
          groupId,
        });
        return [groupId, map] as const;
      }

      const rows = Array.isArray(data) ? data : [];
      for (const raw of rows) {
        const rec = asRecord(raw);
        const uid = typeof rec.user_id === "string" ? rec.user_id : null;
        if (!uid) {
          continue;
        }
        const displayName =
          typeof rec.display_name === "string" &&
          rec.display_name.trim().length > 0
            ? rec.display_name
            : "Former member";
        map.set(uid, displayName);
      }
      return [groupId, map] as const;
    }),
  );

  for (const [groupId, map] of entries) {
    result.set(groupId, map);
  }
  return result;
}

interface ProjectMeta {
  id: string;
  title: string;
  groupId: string;
  groupName: string;
}

async function fetchAccessibleProjectMetaMap(
  db: SavedItemsDbClient,
  userId: string,
  filterProjectId?: string,
): Promise<Map<string, ProjectMeta>> {
  const metaMap = new Map<string, ProjectMeta>();

  const { data: memberships, error: memError } = await db
    .from("group_members")
    .select("group_id")
    .eq("user_id", userId);

  if (memError) {
    throw internalError("Failed to resolve user group memberships");
  }

  const activeGroupIds = Array.from(
    new Set(
      (memberships ?? [])
        .map((row) => asRecord(row).group_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  );

  if (activeGroupIds.length === 0) {
    return metaMap;
  }

  let projectQuery = db
    .from("projects")
    .select("id, group_id, title")
    .in("group_id", activeGroupIds);

  if (filterProjectId) {
    projectQuery = projectQuery.eq("id", filterProjectId);
  }

  const [projectsRes, groupsRes] = await Promise.all([
    projectQuery,
    db.from("groups").select("id, name").in("id", activeGroupIds),
  ]);

  if (projectsRes.error) {
    throw internalError("Failed to load accessible projects");
  }
  if (groupsRes.error) {
    throw internalError("Failed to load group names");
  }

  const groupNameMap = new Map<string, string>();
  for (const raw of groupsRes.data ?? []) {
    const rec = asRecord(raw);
    if (typeof rec.id === "string" && typeof rec.name === "string") {
      groupNameMap.set(rec.id, rec.name);
    }
  }

  for (const raw of projectsRes.data ?? []) {
    const rec = asRecord(raw);
    const id = typeof rec.id === "string" ? rec.id : null;
    const groupId = typeof rec.group_id === "string" ? rec.group_id : null;
    if (!id || !groupId) {
      continue;
    }
    metaMap.set(id, {
      id,
      title: typeof rec.title === "string" ? rec.title : "",
      groupId,
      groupName: groupNameMap.get(groupId) ?? "Research Group",
    });
  }

  return metaMap;
}

async function fetchSingleProjectMeta(
  db: SavedItemsDbClient,
  projectId: string,
  groupId: string,
): Promise<ProjectMeta> {
  const [projectRes, groupRes] = await Promise.all([
    db
      .from("projects")
      .select("id, group_id, title")
      .eq("id", projectId)
      .eq("group_id", groupId)
      .maybeSingle(),
    db.from("groups").select("id, name").eq("id", groupId).maybeSingle(),
  ]);

  if (projectRes.error) {
    throw internalError("Failed to load project details");
  }

  const projRec = asRecord(projectRes.data);
  const groupRec = asRecord(groupRes.data);
  return {
    id: projectId,
    title: typeof projRec.title === "string" ? projRec.title : "",
    groupId,
    groupName:
      typeof groupRec.name === "string" ? groupRec.name : "Research Group",
  };
}

async function hydrateSavedItemRows(
  db: SavedItemsDbClient,
  userId: string,
  rows: Record<string, unknown>[],
  projectMetaMap: Map<string, ProjectMeta>,
  knownCategoryMap?: Map<string, string>,
): Promise<SavedItemDTO[]> {
  if (rows.length === 0) {
    return [];
  }

  const contributionIds = Array.from(
    new Set(
      rows
        .map((row) => row.source_contribution_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  );

  const categoryIdsToFetch = Array.from(
    new Set(
      rows
        .map((row) => row.category_id)
        .filter(
          (id): id is string =>
            typeof id === "string" && !knownCategoryMap?.has(id),
        ),
    ),
  );

  const groupIds = Array.from(
    new Set(
      rows
        .map((row) => projectMetaMap.get(String(row.project_id))?.groupId)
        .filter((id): id is string => typeof id === "string"),
    ),
  );

  const [contribsRes, catsRes, groupPeerNameMaps] = await Promise.all([
    contributionIds.length > 0
      ? db
          .from("contributions")
          .select(
            "id, thread_id, author_id, contribution_type, epistemic_role, page_number, section_label, figure_or_table_label, deleted_at",
          )
          .in("id", contributionIds)
      : Promise.resolve({ data: [], error: null }),
    categoryIdsToFetch.length > 0
      ? db
          .from("user_saved_categories")
          .select("id, name")
          .eq("user_id", userId)
          .in("id", categoryIdsToFetch)
      : Promise.resolve({ data: [], error: null }),
    fetchGroupPeerDisplayNames(db, groupIds),
  ]);

  if (contribsRes.error) {
    throw internalError("Failed to load saved item source contributions");
  }
  if (catsRes.error) {
    throw internalError("Failed to load saved item categories");
  }

  const categoryNameMap = new Map<string, string>(knownCategoryMap ?? []);
  for (const raw of catsRes.data ?? []) {
    const rec = asRecord(raw);
    if (typeof rec.id === "string" && typeof rec.name === "string") {
      categoryNameMap.set(rec.id, rec.name);
    }
  }

  const contribMap = new Map<string, Record<string, unknown>>();
  const threadIds = new Set<string>();
  for (const raw of contribsRes.data ?? []) {
    const rec = asRecord(raw);
    if (typeof rec.id === "string") {
      contribMap.set(rec.id, rec);
      if (typeof rec.thread_id === "string") {
        threadIds.add(rec.thread_id);
      }
    }
  }

  const threadMap = new Map<string, Record<string, unknown>>();
  const projectPaperIds = new Set<string>();
  if (threadIds.size > 0) {
    const { data: threadRows, error: threadError } = await db
      .from("discussion_threads")
      .select("id, project_paper_id, title")
      .in("id", Array.from(threadIds));

    if (threadError) {
      throw internalError("Failed to load saved item discussion threads");
    }

    for (const raw of threadRows ?? []) {
      const rec = asRecord(raw);
      if (typeof rec.id === "string") {
        threadMap.set(rec.id, rec);
        if (typeof rec.project_paper_id === "string") {
          projectPaperIds.add(rec.project_paper_id);
        }
      }
    }
  }

  const ppToPaperId = new Map<string, string>();
  const paperIds = new Set<string>();
  if (projectPaperIds.size > 0) {
    const { data: ppRows, error: ppError } = await db
      .from("project_papers")
      .select("id, paper_id")
      .in("id", Array.from(projectPaperIds));

    if (ppError) {
      throw internalError("Failed to load saved item paper references");
    }

    for (const raw of ppRows ?? []) {
      const rec = asRecord(raw);
      if (typeof rec.id === "string" && typeof rec.paper_id === "string") {
        ppToPaperId.set(rec.id, rec.paper_id);
        paperIds.add(rec.paper_id);
      }
    }
  }

  const paperTitleMap = new Map<string, string>();
  if (paperIds.size > 0) {
    const { data: paperRows, error: paperError } = await db
      .from("papers")
      .select("id, title")
      .in("id", Array.from(paperIds));

    if (paperError) {
      throw internalError("Failed to load saved item paper titles");
    }

    for (const raw of paperRows ?? []) {
      const rec = asRecord(raw);
      if (typeof rec.id === "string") {
        paperTitleMap.set(
          rec.id,
          typeof rec.title === "string" ? rec.title : "",
        );
      }
    }
  }

  return rows.map((row): SavedItemDTO => {
    const projectId = String(row.project_id);
    const projectMeta = projectMetaMap.get(projectId);
    const groupId = projectMeta?.groupId ?? "";
    const sourceContributionId = String(row.source_contribution_id);
    const contrib = contribMap.get(sourceContributionId) ?? {};
    const threadId =
      typeof contrib.thread_id === "string" ? contrib.thread_id : "";
    const thread = threadMap.get(threadId) ?? {};
    const projectPaperId =
      typeof thread.project_paper_id === "string"
        ? thread.project_paper_id
        : "";
    const paperId = ppToPaperId.get(projectPaperId) ?? "";
    const paperTitle = paperTitleMap.get(paperId) ?? "";
    const categoryId = String(row.category_id);
    const categoryName = categoryNameMap.get(categoryId) ?? "Uncategorized";
    const isSourceDeleted =
      typeof contrib.deleted_at === "string" && contrib.deleted_at.length > 0;
    const peerNames = groupPeerNameMaps.get(groupId);
    const sourceAuthorDisplayName =
      typeof contrib.author_id === "string"
        ? (peerNames?.get(contrib.author_id) ?? "Former member")
        : "Former member";

    return {
      id: String(row.id),
      projectId,
      projectTitle: projectMeta?.title ?? "",
      groupId,
      groupName: projectMeta?.groupName ?? "Research Group",
      sourceContributionId,
      threadId,
      threadTitle: typeof thread.title === "string" ? thread.title : "",
      projectPaperId,
      paperId,
      paperTitle,
      categoryId,
      categoryName,
      title: String(row.title ?? ""),
      summary: String(row.summary ?? ""),
      sourceAuthorDisplayName,
      sourceContributionType: parseContributionType(contrib.contribution_type),
      sourceEpistemicRole: parseEpistemicRole(contrib.epistemic_role),
      sourceAnchor: isSourceDeleted
        ? {
            pageNumber: null,
            sectionLabel: null,
            figureOrTableLabel: null,
          }
        : {
            pageNumber:
              typeof contrib.page_number === "number"
                ? contrib.page_number
                : null,
            sectionLabel:
              typeof contrib.section_label === "string"
                ? contrib.section_label
                : null,
            figureOrTableLabel:
              typeof contrib.figure_or_table_label === "string"
                ? contrib.figure_or_table_label
                : null,
          },
      isSourceDeleted,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  });
}

/**
 * Ensures the authenticated user's starter default categories ("Research Gap",
 * "Key Idea", "Methodology") exist if they currently have none, and returns all
 * of the user's strictly private categories in deterministic display order.
 */
export async function ensureUserSavedCategories(
  userId: string,
  client?: SavedItemsDbClient,
): Promise<SavedCategoryDTO[]> {
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);

  const { data, error } = await db.rpc("ensure_default_saved_categories");
  if (error) {
    if (getPgErrorCode(error) === "42501") {
      throw forbiddenError("Authentication required");
    }
    throw internalError("Failed to load saved categories");
  }

  const rows = Array.isArray(data) ? data : [];
  const ownCategories: SavedCategoryDTO[] = [];
  for (const raw of rows) {
    const rec = asRecord(raw);
    if (
      typeof rec.id === "string" &&
      (rec.user_id === undefined || String(rec.user_id) === validUserId)
    ) {
      ownCategories.push(mapCategoryRow(rec));
    }
  }

  return sortCategories(ownCategories);
}

/**
 * Lists the viewer's strictly private saved categories, auto-ensuring starter
 * defaults exist on first use.
 */
export async function listUserSavedCategories(
  userId: string,
  client?: SavedItemsDbClient,
): Promise<SavedCategoryDTO[]> {
  return ensureUserSavedCategories(userId, client);
}

/**
 * Creates a new strictly private custom category for the current user.
 * Automatically ensures starter defaults exist first and rejects duplicate
 * category names case-insensitively per user.
 */
export async function createCategory(
  userId: string,
  input: CreateCategoryInput,
  client?: SavedItemsDbClient,
): Promise<SavedCategoryDTO> {
  const validUserId = assertValidUserId(userId);
  const parsed = createCategorySchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Please enter a valid category name.",
      formatZodErrors(parsed.error),
    );
  }

  const db = await resolveUserClient(client);
  const existingCategories = await ensureUserSavedCategories(validUserId, db);

  const normalizedName = parsed.data.name.toLowerCase();
  if (
    existingCategories.some(
      (category) => category.name.toLowerCase() === normalizedName,
    )
  ) {
    throw conflictError("A category with that name already exists.", {
      name: ["A category with that name already exists."],
    });
  }

  const { data: created, error: insertError } = await db
    .from("user_saved_categories")
    .insert({
      user_id: validUserId,
      name: parsed.data.name,
      is_default: false,
      sort_order: 100,
    })
    .select(SAVED_CATEGORY_SELECT)
    .single();

  if (insertError) {
    const code = getPgErrorCode(insertError);
    if (code === "23505") {
      throw conflictError("A category with that name already exists.", {
        name: ["A category with that name already exists."],
      });
    }
    if (code === "23514") {
      throw validationError("Please enter a valid category name.", {
        name: ["Category name must be between 1 and 80 characters."],
      });
    }
    throw internalError("Failed to create category");
  }

  if (!created) {
    throw internalError("Failed to create category");
  }

  return mapCategoryRow(asRecord(created));
}

/**
 * Saves a discussion contribution as a strictly private item for the current user.
 * Enforces active project membership, category ownership, non-deleted source
 * contribution belonging to the project, and a clean 1:1 saved record per
 * `(user_id, source_contribution_id)` (updating the existing record if already saved).
 */
export async function saveItem(
  userId: string,
  input: SaveItemInput,
  client?: SavedItemsDbClient,
): Promise<SavedItemDTO> {
  const validUserId = assertValidUserId(userId);
  const parsed = saveItemSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Please check the saved item details.",
      formatZodErrors(parsed.error),
    );
  }

  const {
    projectId,
    sourceContributionId,
    categoryId,
    title,
    summary,
    groupId: expectedGroupId,
  } = parsed.data;
  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(projectId, validUserId, {
    expectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const [categoryRes, contribRes] = await Promise.all([
    db
      .from("user_saved_categories")
      .select(SAVED_CATEGORY_SELECT)
      .eq("id", categoryId)
      .eq("user_id", validUserId)
      .maybeSingle(),
    db
      .from("contributions")
      .select("id, thread_id, deleted_at")
      .eq("id", sourceContributionId)
      .maybeSingle(),
  ]);

  if (categoryRes.error) {
    throw internalError("Failed to verify saved category");
  }
  if (!categoryRes.data) {
    throw validationError("Selected category was not found.", {
      categoryId: ["Please select one of your categories."],
    });
  }

  if (contribRes.error) {
    throw internalError("Failed to look up source contribution");
  }
  if (!contribRes.data) {
    throw notFoundError("Contribution not found");
  }

  const contribRec = asRecord(contribRes.data);
  const { data: thread, error: threadError } = await db
    .from("discussion_threads")
    .select("id, project_id, project_paper_id")
    .eq("id", String(contribRec.thread_id))
    .eq("project_id", projectId)
    .maybeSingle();

  if (threadError) {
    throw internalError("Failed to verify contribution thread");
  }
  if (!thread) {
    throw notFoundError("Contribution not found");
  }

  if (contribRec.deleted_at !== null) {
    throw conflictError("Deleted contributions cannot be saved");
  }

  const { data: existingSaved, error: existingError } = await db
    .from("promoted_candidates")
    .select("id")
    .eq("user_id", validUserId)
    .eq("source_contribution_id", sourceContributionId)
    .maybeSingle();

  if (existingError) {
    throw internalError("Failed to check existing saved item");
  }

  let savedRow: Record<string, unknown> | null = null;

  if (existingSaved && typeof asRecord(existingSaved).id === "string") {
    const existingId = String(asRecord(existingSaved).id);
    const { data: updated, error: updateError } = await db
      .from("promoted_candidates")
      .update({
        category_id: categoryId,
        title,
        summary,
      })
      .eq("id", existingId)
      .eq("user_id", validUserId)
      .eq("project_id", projectId)
      .select(SAVED_ITEM_SELECT)
      .maybeSingle();

    if (updateError) {
      throw internalError("Failed to update saved item");
    }
    if (!updated) {
      throw notFoundError("Saved item not found");
    }
    savedRow = asRecord(updated);
  } else {
    const { data: inserted, error: insertError } = await db
      .from("promoted_candidates")
      .insert({
        project_id: projectId,
        source_contribution_id: sourceContributionId,
        user_id: validUserId,
        category_id: categoryId,
        title,
        summary,
      })
      .select(SAVED_ITEM_SELECT)
      .single();

    if (insertError) {
      if (getPgErrorCode(insertError) === "23505") {
        // Concurrent save of the same contribution: update the existing record cleanly.
        const { data: recovered, error: recoverError } = await db
          .from("promoted_candidates")
          .update({
            category_id: categoryId,
            title,
            summary,
          })
          .eq("user_id", validUserId)
          .eq("source_contribution_id", sourceContributionId)
          .eq("project_id", projectId)
          .select(SAVED_ITEM_SELECT)
          .maybeSingle();

        if (recoverError || !recovered) {
          throw internalError("Failed to save item");
        }
        savedRow = asRecord(recovered);
      } else {
        throw internalError("Failed to save item");
      }
    } else if (inserted) {
      savedRow = asRecord(inserted);
    }
  }

  if (!savedRow) {
    throw internalError("Failed to save item");
  }

  const projectMeta = await fetchSingleProjectMeta(db, projectId, access.groupId);
  const projectMetaMap = new Map<string, ProjectMeta>([[projectId, projectMeta]]);
  const knownCategoryMap = new Map<string, string>([
    [categoryId, String(asRecord(categoryRes.data).name ?? "")],
  ]);

  const hydrated = await hydrateSavedItemRows(
    db,
    validUserId,
    [savedRow],
    projectMetaMap,
    knownCategoryMap,
  );
  const item = hydrated[0];
  if (!item) {
    throw internalError("Failed to load saved item");
  }
  return item;
}

/**
 * Updates `categoryId`, `title`, and `summary` on a strictly private saved item
 * belonging to the current user. Verifies active project membership and category ownership.
 */
export async function updateSavedItem(
  userId: string,
  input: UpdateSavedItemInput,
  client?: SavedItemsDbClient,
): Promise<SavedItemDTO> {
  const validUserId = assertValidUserId(userId);
  const parsed = updateSavedItemSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Please check the saved item details.",
      formatZodErrors(parsed.error),
    );
  }

  const { savedItemId, categoryId, title, summary } = parsed.data;
  const db = await resolveUserClient(client);

  const [existingRes, categoryRes] = await Promise.all([
    db
      .from("promoted_candidates")
      .select("id, project_id, user_id")
      .eq("id", savedItemId)
      .eq("user_id", validUserId)
      .maybeSingle(),
    db
      .from("user_saved_categories")
      .select(SAVED_CATEGORY_SELECT)
      .eq("id", categoryId)
      .eq("user_id", validUserId)
      .maybeSingle(),
  ]);

  if (existingRes.error) {
    throw internalError("Failed to look up saved item");
  }
  if (!existingRes.data) {
    throw notFoundError("Saved item not found");
  }

  const existingRec = asRecord(existingRes.data);
  if (String(existingRec.user_id) !== validUserId) {
    throw notFoundError("Saved item not found");
  }

  const projectId = String(existingRec.project_id);
  const access = await requireProjectAccess(projectId, validUserId, {
    client: db as unknown as DbClientLike,
  });

  if (categoryRes.error) {
    throw internalError("Failed to verify saved category");
  }
  if (!categoryRes.data) {
    throw validationError("Selected category was not found.", {
      categoryId: ["Please select one of your categories."],
    });
  }

  const { data: updated, error: updateError } = await db
    .from("promoted_candidates")
    .update({
      category_id: categoryId,
      title,
      summary,
    })
    .eq("id", savedItemId)
    .eq("user_id", validUserId)
    .eq("project_id", access.projectId)
    .select(SAVED_ITEM_SELECT)
    .maybeSingle();

  if (updateError) {
    throw internalError("Failed to update saved item");
  }
  if (!updated) {
    throw notFoundError("Saved item not found");
  }

  const projectMeta = await fetchSingleProjectMeta(
    db,
    access.projectId,
    access.groupId,
  );
  const projectMetaMap = new Map<string, ProjectMeta>([
    [access.projectId, projectMeta],
  ]);
  const knownCategoryMap = new Map<string, string>([
    [categoryId, String(asRecord(categoryRes.data).name ?? "")],
  ]);

  const hydrated = await hydrateSavedItemRows(
    db,
    validUserId,
    [asRecord(updated)],
    projectMetaMap,
    knownCategoryMap,
  );
  const item = hydrated[0];
  if (!item) {
    throw internalError("Failed to load updated saved item");
  }
  return item;
}

/**
 * Deletes a strictly private saved item belonging ONLY to the current user.
 * Never permits group owners or admins to delete another member's saved item.
 */
export async function removeSavedItem(
  userId: string,
  savedItemId: string,
  client?: SavedItemsDbClient,
): Promise<RemoveSavedItemResult> {
  const validUserId = assertValidUserId(userId);
  const validSavedItemId = assertValidUuidOrNotFound(savedItemId, "Saved item");
  const db = await resolveUserClient(client);

  const { data: existing, error: fetchError } = await db
    .from("promoted_candidates")
    .select("id, project_id, source_contribution_id, user_id")
    .eq("id", validSavedItemId)
    .eq("user_id", validUserId)
    .maybeSingle();

  if (fetchError) {
    throw internalError("Failed to look up saved item");
  }
  if (!existing) {
    throw notFoundError("Saved item not found");
  }

  const existingRec = asRecord(existing);
  if (String(existingRec.user_id) !== validUserId) {
    throw notFoundError("Saved item not found");
  }

  const projectId = String(existingRec.project_id);
  const sourceContributionId = String(existingRec.source_contribution_id);

  const access = await requireProjectAccess(projectId, validUserId, {
    client: db as unknown as DbClientLike,
  });

  // Resolve projectPaperId before delete so callers can revalidate the paper route precisely.
  let projectPaperId: string | null = null;
  const { data: contribRow } = await db
    .from("contributions")
    .select("thread_id")
    .eq("id", sourceContributionId)
    .maybeSingle();

  const threadId = asRecord(contribRow).thread_id;
  if (typeof threadId === "string") {
    const { data: threadRow } = await db
      .from("discussion_threads")
      .select("project_paper_id")
      .eq("id", threadId)
      .eq("project_id", access.projectId)
      .maybeSingle();
    const ppId = asRecord(threadRow).project_paper_id;
    if (typeof ppId === "string") {
      projectPaperId = ppId;
    }
  }

  const { data: deleted, error: deleteError } = await db
    .from("promoted_candidates")
    .delete()
    .eq("id", validSavedItemId)
    .eq("user_id", validUserId)
    .eq("project_id", access.projectId)
    .select("id")
    .maybeSingle();

  if (deleteError) {
    throw internalError("Failed to remove saved item");
  }
  if (!deleted) {
    throw notFoundError("Saved item not found");
  }

  return {
    deleted: true,
    savedItemId: validSavedItemId,
    projectId: access.projectId,
    groupId: access.groupId,
    projectPaperId,
    sourceContributionId,
  };
}

/**
 * Batch-fetches the viewer's strictly private saved item records for a list of
 * discussion contribution IDs within a project. Used to hydrate `viewerSavedItem`
 * onto discussion contributions without N+1 queries or cross-user leakage.
 */
export async function fetchViewerSavedItemsByContributionIds(
  db: SavedItemsDbClient,
  userId: string,
  projectId: string,
  contributionIds: string[],
): Promise<Map<string, ContributionSavedItemDTO>> {
  const savedMap = new Map<string, ContributionSavedItemDTO>();
  if (contributionIds.length === 0) {
    return savedMap;
  }

  const { data, error } = await db
    .from("promoted_candidates")
    .select(
      "id, source_contribution_id, category_id, title, summary, created_at, updated_at",
    )
    .eq("user_id", userId)
    .eq("project_id", projectId)
    .in("source_contribution_id", contributionIds)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false });

  if (error) {
    throw internalError("Failed to load viewer saved items");
  }

  const rows = (data ?? []).map((raw) => asRecord(raw));
  if (rows.length === 0) {
    return savedMap;
  }

  const categoryIds = Array.from(
    new Set(
      rows
        .map((row) => row.category_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  );

  const categoryNameMap = new Map<string, string>();
  if (categoryIds.length > 0) {
    const { data: catRows, error: catError } = await db
      .from("user_saved_categories")
      .select("id, name")
      .eq("user_id", userId)
      .in("id", categoryIds);

    if (catError) {
      throw internalError("Failed to load viewer saved categories");
    }

    for (const raw of catRows ?? []) {
      const rec = asRecord(raw);
      if (typeof rec.id === "string" && typeof rec.name === "string") {
        categoryNameMap.set(rec.id, rec.name);
      }
    }
  }

  for (const row of rows) {
    const sourceId =
      typeof row.source_contribution_id === "string"
        ? row.source_contribution_id
        : null;
    if (!sourceId || savedMap.has(sourceId)) {
      continue;
    }
    const categoryId = String(row.category_id);
    savedMap.set(sourceId, {
      id: String(row.id),
      categoryId,
      categoryName: categoryNameMap.get(categoryId) ?? "Uncategorized",
      title: String(row.title ?? ""),
      summary: String(row.summary ?? ""),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  return savedMap;
}

/**
 * Counts the current user's strictly private saved items within a single
 * project, enforcing active project/group membership. Uses a lightweight
 * `HEAD` exact count query (zero row payload).
 */
export async function countProjectSavedItems(
  projectId: string,
  userId: string,
  expectedGroupId?: string,
  client?: SavedItemsDbClient,
): Promise<number> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);

  await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { count, data, error } = await db
    .from("promoted_candidates")
    .select("id", { count: "exact", head: true })
    .eq("user_id", validUserId)
    .eq("project_id", validProjectId);

  if (error) {
    throw internalError("Failed to count project saved items");
  }

  if (typeof count === "number") {
    return count;
  }
  return Array.isArray(data) ? data.length : 0;
}

/**
 * Fetches the current user's strictly private saved items scoped to a single
 * project (e.g., Project Overview).
 */
export async function listProjectSavedItems(
  projectId: string,
  userId: string,
  expectedGroupId?: string,
  query: ListProjectSavedItemsQuery | Record<string, unknown> = {},
  client?: SavedItemsDbClient,
): Promise<PageResult<SavedItemDTO>> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsedQuery = listProjectSavedItemsQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw validationError(
      "Invalid saved items query parameters",
      formatZodErrors(parsedQuery.error),
    );
  }

  const { cursor, limit, categoryId } = parsedQuery.data;
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  let savedQuery = db
    .from("promoted_candidates")
    .select(SAVED_ITEM_SELECT)
    .eq("user_id", validUserId)
    .eq("project_id", validProjectId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (categoryId) {
    savedQuery = savedQuery.eq("category_id", categoryId);
  }
  if (decodedCursor) {
    savedQuery = savedQuery.or(buildDescKeysetFilter("created_at", decodedCursor));
  }

  const [savedRes, projectMeta] = await Promise.all([
    savedQuery,
    fetchSingleProjectMeta(db, validProjectId, access.groupId),
  ]);

  if (savedRes.error) {
    throw internalError("Failed to list project saved items");
  }

  const rawList = (savedRes.data ?? []).map((r) => asRecord(r));
  const page = buildPageResult(rawList, limit, (item) => ({
    sortVal: String(item.created_at),
    id: String(item.id),
  }));

  if (page.items.length === 0) {
    return {
      items: [],
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  }

  const projectMetaMap = new Map<string, ProjectMeta>([
    [validProjectId, projectMeta],
  ]);
  const items = await hydrateSavedItemRows(
    db,
    validUserId,
    page.items,
    projectMetaMap,
  );

  return {
    items,
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

/**
 * Global `/saved` query helper: fetches ALL of the current user's strictly
 * private saved items across active projects (enforcing live group membership),
 * filterable by `categoryId` and/or `projectId`, with cursor pagination.
 */
export async function listMySavedItems(
  userId: string,
  query: ListMySavedItemsQuery | Record<string, unknown> = {},
  client?: SavedItemsDbClient,
): Promise<PageResult<SavedItemDTO>> {
  const validUserId = assertValidUserId(userId);
  const parsedQuery = listMySavedItemsQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw validationError(
      "Invalid saved items query parameters",
      formatZodErrors(parsedQuery.error),
    );
  }

  const { cursor, limit, categoryId, projectId } = parsedQuery.data;
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  const projectMetaMap = await fetchAccessibleProjectMetaMap(
    db,
    validUserId,
    projectId,
  );
  const accessibleProjectIds = Array.from(projectMetaMap.keys());

  if (accessibleProjectIds.length === 0) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
    };
  }

  let savedQuery = db
    .from("promoted_candidates")
    .select(SAVED_ITEM_SELECT)
    .eq("user_id", validUserId)
    .in("project_id", accessibleProjectIds)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (categoryId) {
    savedQuery = savedQuery.eq("category_id", categoryId);
  }
  if (decodedCursor) {
    savedQuery = savedQuery.or(buildDescKeysetFilter("created_at", decodedCursor));
  }

  const { data, error } = await savedQuery;
  if (error) {
    throw internalError("Failed to list saved items");
  }

  const rawList = (data ?? []).map((r) => asRecord(r));
  const page = buildPageResult(rawList, limit, (item) => ({
    sortVal: String(item.created_at),
    id: String(item.id),
  }));

  if (page.items.length === 0) {
    return {
      items: [],
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  }

  const items = await hydrateSavedItemRows(
    db,
    validUserId,
    page.items,
    projectMetaMap,
  );

  return {
    items,
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

/**
 * Fetches filter metadata for the global `/saved` page:
 * - Viewer's saved categories (auto-ensuring starter defaults) with per-category item counts
 * - Active projects accessible to the viewer with per-project item counts
 * - Total private saved item count across active projects
 */
export async function listSavedItemFilterOptions(
  userId: string,
  client?: SavedItemsDbClient,
): Promise<SavedItemFilterOptionsDTO> {
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);

  const [categories, projectMetaMap] = await Promise.all([
    ensureUserSavedCategories(validUserId, db),
    fetchAccessibleProjectMetaMap(db, validUserId),
  ]);

  const accessibleProjectIds = Array.from(projectMetaMap.keys());
  const categoryCounts = new Map<string, number>();
  const projectCounts = new Map<string, number>();
  let totalSavedCount = 0;

  if (accessibleProjectIds.length > 0) {
    const { data, error } = await db
      .from("promoted_candidates")
      .select("project_id, category_id")
      .eq("user_id", validUserId)
      .in("project_id", accessibleProjectIds);

    if (error) {
      throw internalError("Failed to load saved item counts");
    }

    for (const raw of data ?? []) {
      const rec = asRecord(raw);
      const pid = typeof rec.project_id === "string" ? rec.project_id : null;
      const cid = typeof rec.category_id === "string" ? rec.category_id : null;
      if (!pid || !cid) {
        continue;
      }
      totalSavedCount += 1;
      projectCounts.set(pid, (projectCounts.get(pid) ?? 0) + 1);
      categoryCounts.set(cid, (categoryCounts.get(cid) ?? 0) + 1);
    }
  }

  const categoriesWithCounts: SavedCategoryWithCountDTO[] = categories.map(
    (category) => ({
      ...category,
      savedItemCount: categoryCounts.get(category.id) ?? 0,
    }),
  );

  const projects: SavedItemProjectOptionDTO[] = Array.from(
    projectMetaMap.values(),
  )
    .map((meta) => ({
      projectId: meta.id,
      projectTitle: meta.title,
      groupId: meta.groupId,
      groupName: meta.groupName,
      savedItemCount: projectCounts.get(meta.id) ?? 0,
    }))
    .sort((a, b) => {
      if (b.savedItemCount !== a.savedItemCount) {
        return b.savedItemCount - a.savedItemCount;
      }
      return a.projectTitle.localeCompare(b.projectTitle);
    });

  return {
    categories: categoriesWithCounts,
    projects,
    totalSavedCount,
  };
}
