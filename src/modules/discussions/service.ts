import "server-only";

import {
  canModerateResource,
  requireProjectAccess,
  type DbClientLike,
} from "@/lib/authz/guards";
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
  candidateTypeSchema,
  contributionTypeSchema,
  epistemicRoleSchema,
  formatZodErrors,
  uuidSchema,
  type CandidateType,
  type ContributionType,
  type EpistemicRole,
} from "@/lib/validation/primitives";
import {
  createThreadSchema,
  editContributionSchema,
  isWithinThreadEditWindow,
  listPaperThreadsQuerySchema,
  listProjectThreadsQuerySchema,
  listPromotedCandidatesQuerySchema,
  listThreadContributionsQuerySchema,
  postContributionSchema,
  promoteContributionSchema,
  softDeleteContributionSchema,
  THREAD_EDIT_WINDOW_MS,
  updateThreadSchema,
  type CreateThreadInput,
  type EditContributionInput,
  type ListPaperThreadsQuery,
  type ListProjectThreadsQuery,
  type ListPromotedCandidatesQuery,
  type ListThreadContributionsQuery,
  type PostContributionInput,
  type PromoteContributionInput,
  type SoftDeleteContributionInput,
  type UpdateThreadInput,
} from "@/modules/discussions/schemas";
import type {
  ContributionItemDTO,
  ContributionPromotionSummaryDTO,
  DeletePromotedCandidateResult,
  DiscussionAuthorDTO,
  ProjectThreadListItemDTO,
  PromotedCandidateDTO,
  RootContributionDTO,
  ThreadListItemDTO,
} from "@/modules/discussions/types";
import {
  createNotificationsForEvent,
  type NotificationsDbClient,
} from "@/modules/notifications/service";

export type DiscussionsDbClient = ReturnType<typeof createAdminSupabaseClient>;

export { THREAD_EDIT_WINDOW_MS, isWithinThreadEditWindow };

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

const THREAD_SELECT =
  "id, project_id, project_paper_id, created_by_user_id, title, is_resolved, created_at, updated_at";

const CONTRIBUTION_SELECT =
  "id, thread_id, parent_id, author_id, contribution_type, epistemic_role, body, page_number, section_label, figure_or_table_label, passage_quote, is_edited, edited_at, deleted_at, created_at";

const PROMOTED_CANDIDATE_SELECT =
  "id, project_id, source_contribution_id, created_by_user_id, candidate_type, title, summary, created_at, updated_at";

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

function buildAscKeysetFilter(
  column: string,
  cursor: { sortVal: string; id: string },
): string {
  return `${column}.gt."${cursor.sortVal}",and(${column}.eq."${cursor.sortVal}",id.gt."${cursor.id}")`;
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
  client?: DiscussionsDbClient,
): Promise<DiscussionsDbClient> {
  if (client) {
    return client;
  }
  return (await createServerSupabaseClient()) as unknown as DiscussionsDbClient;
}

function resolveServiceClient(
  adminClient?: DiscussionsDbClient,
  fallbackClient?: DiscussionsDbClient,
): DiscussionsDbClient {
  if (adminClient) {
    return adminClient;
  }
  if (fallbackClient) {
    return fallbackClient;
  }
  return createAdminSupabaseClient();
}

function parseContributionType(raw: unknown): ContributionType {
  const parsed = contributionTypeSchema.safeParse(raw);
  return parsed.success ? parsed.data : "observation";
}

function parseEpistemicRole(raw: unknown): EpistemicRole {
  const parsed = epistemicRoleSchema.safeParse(raw);
  return parsed.success ? parsed.data : "interpretation";
}

function parseCandidateType(raw: unknown): CandidateType {
  const parsed = candidateTypeSchema.safeParse(raw);
  return parsed.success ? parsed.data : "research_gap";
}

async function fetchGroupPeerAuthorMap(
  db: DiscussionsDbClient,
  groupId: string,
): Promise<Map<string, DiscussionAuthorDTO>> {
  const { data, error } = await db.rpc("list_group_peer_profiles", {
    p_group_id: groupId,
  });

  const authorMap = new Map<string, DiscussionAuthorDTO>();
  if (error) {
    logger.warn("Failed to load group peer profiles", { groupId });
    return authorMap;
  }

  const rows = Array.isArray(data) ? data : [];
  for (const raw of rows) {
    const rec = asRecord(raw);
    const id = typeof rec.user_id === "string" ? rec.user_id : null;
    if (!id) {
      continue;
    }
    const displayName =
      typeof rec.display_name === "string" && rec.display_name.trim().length > 0
        ? rec.display_name
        : "Former member";
    const avatarUrl =
      typeof rec.avatar_url === "string" ? rec.avatar_url : null;
    authorMap.set(id, { id, displayName, avatarUrl });
  }

  return authorMap;
}

function resolveAuthor(
  authorMap: Map<string, DiscussionAuthorDTO>,
  userId: string,
): DiscussionAuthorDTO {
  return (
    authorMap.get(userId) ?? {
      id: userId,
      displayName: "Former member",
      avatarUrl: null,
    }
  );
}

interface ThreadContributionStats {
  count: number;
  hasPeerContribution: boolean;
}

async function fetchThreadContributionStats(
  db: DiscussionsDbClient,
  threads: Array<{ id: string; createdByUserId: string }>,
): Promise<Map<string, ThreadContributionStats>> {
  const statsMap = new Map<string, ThreadContributionStats>();
  if (threads.length === 0) {
    return statsMap;
  }

  const creatorByThreadId = new Map<string, string>();
  const threadIds: string[] = [];
  for (const thread of threads) {
    creatorByThreadId.set(thread.id, thread.createdByUserId);
    threadIds.push(thread.id);
    statsMap.set(thread.id, { count: 0, hasPeerContribution: false });
  }

  const { data, error } = await db
    .from("contributions")
    .select("thread_id, author_id, deleted_at")
    .in("thread_id", threadIds);

  if (error) {
    throw internalError("Failed to count thread contributions");
  }

  for (const raw of data ?? []) {
    const rec = asRecord(raw);
    const tid = rec.thread_id;
    if (typeof tid !== "string") {
      continue;
    }
    const entry = statsMap.get(tid);
    if (!entry) {
      continue;
    }
    const deletedAt =
      typeof rec.deleted_at === "string" ? rec.deleted_at : null;
    if (deletedAt === null) {
      entry.count += 1;
    }
    const authorId = typeof rec.author_id === "string" ? rec.author_id : null;
    const creatorId = creatorByThreadId.get(tid);
    if (authorId && creatorId && authorId !== creatorId) {
      entry.hasPeerContribution = true;
    }
  }

  return statsMap;
}

async function fetchPromotionsByContributionIds(
  db: DiscussionsDbClient,
  projectId: string,
  contributionIds: string[],
): Promise<Map<string, ContributionPromotionSummaryDTO[]>> {
  const promotionsMap = new Map<string, ContributionPromotionSummaryDTO[]>();
  if (contributionIds.length === 0) {
    return promotionsMap;
  }

  const { data, error } = await db
    .from("promoted_candidates")
    .select("id, source_contribution_id, candidate_type, title")
    .eq("project_id", projectId)
    .in("source_contribution_id", contributionIds)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) {
    throw internalError("Failed to load contribution promotions");
  }

  for (const raw of data ?? []) {
    const rec = asRecord(raw);
    const sourceId =
      typeof rec.source_contribution_id === "string"
        ? rec.source_contribution_id
        : null;
    if (!sourceId) {
      continue;
    }
    const list = promotionsMap.get(sourceId) ?? [];
    list.push({
      id: String(rec.id),
      candidateType: parseCandidateType(rec.candidate_type),
      title: String(rec.title ?? ""),
    });
    promotionsMap.set(sourceId, list);
  }

  return promotionsMap;
}

function mapThreadRow(
  row: Record<string, unknown>,
  authorMap: Map<string, DiscussionAuthorDTO>,
  stats: ThreadContributionStats,
): ThreadListItemDTO {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    projectPaperId: String(row.project_paper_id),
    title: String(row.title ?? ""),
    isResolved: Boolean(row.is_resolved),
    createdBy: resolveAuthor(authorMap, String(row.created_by_user_id)),
    contributionCount: stats.count,
    hasPeerContribution: stats.hasPeerContribution,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapContributionRow(
  row: Record<string, unknown>,
  authorMap: Map<string, DiscussionAuthorDTO>,
  promotionsMap: Map<string, ContributionPromotionSummaryDTO[]>,
): ContributionItemDTO {
  const id = String(row.id);
  const deletedAt = typeof row.deleted_at === "string" ? row.deleted_at : null;
  const isDeleted = deletedAt !== null;

  return {
    id,
    threadId: String(row.thread_id),
    parentId: typeof row.parent_id === "string" ? row.parent_id : null,
    author: resolveAuthor(authorMap, String(row.author_id)),
    contributionType: parseContributionType(row.contribution_type),
    epistemicRole: parseEpistemicRole(row.epistemic_role),
    body: isDeleted ? "" : String(row.body ?? ""),
    anchor: isDeleted
      ? {
          pageNumber: null,
          sectionLabel: null,
          figureOrTableLabel: null,
          passageQuote: null,
        }
      : {
          pageNumber:
            typeof row.page_number === "number" ? row.page_number : null,
          sectionLabel:
            typeof row.section_label === "string" ? row.section_label : null,
          figureOrTableLabel:
            typeof row.figure_or_table_label === "string"
              ? row.figure_or_table_label
              : null,
          passageQuote:
            typeof row.passage_quote === "string" ? row.passage_quote : null,
        },
    isEdited: Boolean(row.is_edited),
    editedAt: typeof row.edited_at === "string" ? row.edited_at : null,
    isDeleted,
    deletedAt,
    createdAt: String(row.created_at),
    promotions: promotionsMap.get(id) ?? [],
  };
}

async function fetchPaperTitleYearByProjectPaperIds(
  db: DiscussionsDbClient,
  projectPaperIds: string[],
): Promise<Map<string, { title: string; year: number | null }>> {
  const result = new Map<string, { title: string; year: number | null }>();
  if (projectPaperIds.length === 0) {
    return result;
  }

  const { data: ppRows, error: ppError } = await db
    .from("project_papers")
    .select("id, paper_id")
    .in("id", projectPaperIds);

  if (ppError) {
    throw internalError("Failed to load paper references");
  }

  const ppToPaperId = new Map<string, string>();
  const paperIds = new Set<string>();
  for (const raw of ppRows ?? []) {
    const rec = asRecord(raw);
    if (typeof rec.id === "string" && typeof rec.paper_id === "string") {
      ppToPaperId.set(rec.id, rec.paper_id);
      paperIds.add(rec.paper_id);
    }
  }

  if (paperIds.size === 0) {
    return result;
  }

  const { data: paperRows, error: paperError } = await db
    .from("papers")
    .select("id, title, year")
    .in("id", Array.from(paperIds));

  if (paperError) {
    throw internalError("Failed to load paper metadata");
  }

  const paperMap = new Map<string, { title: string; year: number | null }>();
  for (const raw of paperRows ?? []) {
    const rec = asRecord(raw);
    if (typeof rec.id === "string") {
      paperMap.set(rec.id, {
        title: typeof rec.title === "string" ? rec.title : "",
        year: typeof rec.year === "number" ? rec.year : null,
      });
    }
  }

  for (const [ppId, paperId] of ppToPaperId.entries()) {
    const info = paperMap.get(paperId);
    if (info) {
      result.set(ppId, info);
    }
  }

  return result;
}

async function loadContributionInProject(
  db: DiscussionsDbClient,
  projectId: string,
  contributionId: string,
): Promise<{
  contribution: Record<string, unknown>;
  thread: Record<string, unknown>;
}> {
  const { data: contribution, error: contribError } = await db
    .from("contributions")
    .select(CONTRIBUTION_SELECT)
    .eq("id", contributionId)
    .maybeSingle();

  if (contribError) {
    throw internalError("Failed to look up contribution");
  }
  if (!contribution) {
    throw notFoundError("Contribution not found");
  }

  const contribRec = asRecord(contribution);
  const { data: thread, error: threadError } = await db
    .from("discussion_threads")
    .select("id, project_id, project_paper_id, title")
    .eq("id", String(contribRec.thread_id))
    .eq("project_id", projectId)
    .maybeSingle();

  if (threadError) {
    throw internalError("Failed to verify contribution thread");
  }
  if (!thread) {
    throw notFoundError("Contribution not found");
  }

  return {
    contribution: contribRec,
    thread: asRecord(thread),
  };
}

export async function listPaperThreads(
  projectId: string,
  projectPaperId: string,
  userId: string,
  expectedGroupId?: string,
  query: ListPaperThreadsQuery | Record<string, unknown> = {},
  client?: DiscussionsDbClient,
): Promise<PageResult<ThreadListItemDTO>> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validProjectPaperId = assertValidUuidOrNotFound(projectPaperId, "Paper");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsedQuery = listPaperThreadsQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw validationError(
      "Invalid thread query parameters",
      formatZodErrors(parsedQuery.error),
    );
  }

  const { cursor, limit } = parsedQuery.data;
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { data: projectPaper, error: ppError } = await db
    .from("project_papers")
    .select("id")
    .eq("id", validProjectPaperId)
    .eq("project_id", validProjectId)
    .maybeSingle();

  if (ppError) {
    throw internalError("Failed to verify project paper");
  }
  if (!projectPaper) {
    throw notFoundError("Paper not found in project");
  }

  let threadQuery = db
    .from("discussion_threads")
    .select(THREAD_SELECT)
    .eq("project_id", validProjectId)
    .eq("project_paper_id", validProjectPaperId)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (decodedCursor) {
    threadQuery = threadQuery.or(buildDescKeysetFilter("updated_at", decodedCursor));
  }

  const [threadsRes, authorMap] = await Promise.all([
    threadQuery,
    fetchGroupPeerAuthorMap(db, access.groupId),
  ]);

  if (threadsRes.error) {
    throw internalError("Failed to list paper discussion threads");
  }

  const rawList = (threadsRes.data ?? []).map((r) => asRecord(r));
  const page = buildPageResult(rawList, limit, (item) => ({
    sortVal: String(item.updated_at),
    id: String(item.id),
  }));

  const statsMap = await fetchThreadContributionStats(
    db,
    page.items.map((item) => ({
      id: String(item.id),
      createdByUserId: String(item.created_by_user_id),
    })),
  );

  return {
    items: page.items.map((row) =>
      mapThreadRow(
        row,
        authorMap,
        statsMap.get(String(row.id)) ?? { count: 0, hasPeerContribution: false },
      ),
    ),
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

export async function listProjectThreads(
  projectId: string,
  userId: string,
  expectedGroupId?: string,
  query: ListProjectThreadsQuery | Record<string, unknown> = {},
  client?: DiscussionsDbClient,
): Promise<PageResult<ProjectThreadListItemDTO>> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsedQuery = listProjectThreadsQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw validationError(
      "Invalid project thread query parameters",
      formatZodErrors(parsedQuery.error),
    );
  }

  const { cursor, limit, paper, type } = parsedQuery.data;
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  let matchedThreadIds: string[] | null = null;
  if (type) {
    let candidateQuery = db
      .from("discussion_threads")
      .select("id")
      .eq("project_id", validProjectId);

    if (paper) {
      candidateQuery = candidateQuery.eq("project_paper_id", paper);
    }

    const { data: candidateThreads, error: candError } = await candidateQuery;
    if (candError) {
      throw internalError("Failed to filter project discussion threads");
    }

    const candidateIds = (candidateThreads ?? [])
      .map((row) => asRecord(row).id)
      .filter((id): id is string => typeof id === "string");

    if (candidateIds.length === 0) {
      return { items: [], nextCursor: null, hasMore: false };
    }

    const { data: typedContribs, error: contribError } = await db
      .from("contributions")
      .select("thread_id")
      .in("thread_id", candidateIds)
      .eq("contribution_type", type)
      .is("deleted_at", null);

    if (contribError) {
      throw internalError("Failed to filter threads by contribution type");
    }

    matchedThreadIds = Array.from(
      new Set(
        (typedContribs ?? [])
          .map((row) => asRecord(row).thread_id)
          .filter((id): id is string => typeof id === "string"),
      ),
    );

    if (matchedThreadIds.length === 0) {
      return { items: [], nextCursor: null, hasMore: false };
    }
  }

  let threadQuery = db
    .from("discussion_threads")
    .select(THREAD_SELECT)
    .eq("project_id", validProjectId)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (paper) {
    threadQuery = threadQuery.eq("project_paper_id", paper);
  }
  if (matchedThreadIds !== null) {
    threadQuery = threadQuery.in("id", matchedThreadIds);
  }
  if (decodedCursor) {
    threadQuery = threadQuery.or(buildDescKeysetFilter("updated_at", decodedCursor));
  }

  const [threadsRes, authorMap] = await Promise.all([
    threadQuery,
    fetchGroupPeerAuthorMap(db, access.groupId),
  ]);

  if (threadsRes.error) {
    throw internalError("Failed to list project discussion threads");
  }

  const rawList = (threadsRes.data ?? []).map((r) => asRecord(r));
  const page = buildPageResult(rawList, limit, (item) => ({
    sortVal: String(item.updated_at),
    id: String(item.id),
  }));

  if (page.items.length === 0) {
    return {
      items: [],
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  }

  const projectPaperIds = Array.from(
    new Set(page.items.map((item) => String(item.project_paper_id))),
  );

  const [statsMap, paperInfoMap] = await Promise.all([
    fetchThreadContributionStats(
      db,
      page.items.map((item) => ({
        id: String(item.id),
        createdByUserId: String(item.created_by_user_id),
      })),
    ),
    fetchPaperTitleYearByProjectPaperIds(db, projectPaperIds),
  ]);

  return {
    items: page.items.map((row): ProjectThreadListItemDTO => {
      const base = mapThreadRow(
        row,
        authorMap,
        statsMap.get(String(row.id)) ?? { count: 0, hasPeerContribution: false },
      );
      const paperInfo = paperInfoMap.get(base.projectPaperId);
      return {
        ...base,
        paperTitle: paperInfo?.title ?? "",
        paperYear: paperInfo?.year ?? null,
      };
    }),
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

export async function createThread(
  projectId: string,
  projectPaperId: string,
  userId: string,
  expectedGroupId: string | undefined,
  input: CreateThreadInput,
  client?: DiscussionsDbClient,
  adminClient?: DiscussionsDbClient,
): Promise<ThreadListItemDTO> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validProjectPaperId = assertValidUuidOrNotFound(projectPaperId, "Paper");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsed = createThreadSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Invalid discussion thread details",
      formatZodErrors(parsed.error),
    );
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { data: projectPaper, error: ppError } = await db
    .from("project_papers")
    .select("id")
    .eq("id", validProjectPaperId)
    .eq("project_id", validProjectId)
    .maybeSingle();

  if (ppError) {
    throw internalError("Failed to verify project paper");
  }
  if (!projectPaper) {
    throw notFoundError("Paper not found in project");
  }

  const { data: created, error: insertError } = await db
    .from("discussion_threads")
    .insert({
      project_id: validProjectId,
      project_paper_id: validProjectPaperId,
      created_by_user_id: validUserId,
      title: parsed.data.title,
      is_resolved: false,
    })
    .select(THREAD_SELECT)
    .single();

  if (insertError || !created) {
    throw internalError("Failed to create discussion thread");
  }

  const createdRec = asRecord(created);
  const threadId = String(createdRec.id);

  const [activityRes, authorMap] = await Promise.all([
    serviceClient.from("activity_events").insert({
      group_id: access.groupId,
      project_id: validProjectId,
      actor_user_id: validUserId,
      event_type: "thread_created",
      entity_type: "discussion_thread",
      entity_id: threadId,
      metadata: {
        title: String(createdRec.title ?? parsed.data.title),
        project_paper_id: validProjectPaperId,
      },
    }),
    fetchGroupPeerAuthorMap(db, access.groupId),
  ]);

  if (activityRes.error) {
    logger.warn("Failed to record thread_created activity", {
      groupId: access.groupId,
      projectId: validProjectId,
      threadId,
    });
  }

  return mapThreadRow(createdRec, authorMap, {
    count: 0,
    hasPeerContribution: false,
  });
}

export async function updateThread(
  projectId: string,
  threadId: string,
  userId: string,
  expectedGroupId: string | undefined,
  input: UpdateThreadInput,
  client?: DiscussionsDbClient,
  options?: { now?: Date },
): Promise<ThreadListItemDTO> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validThreadId = assertValidUuidOrNotFound(threadId, "Discussion thread");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsed = updateThreadSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Invalid discussion thread update",
      formatZodErrors(parsed.error),
    );
  }

  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { data: existing, error: fetchError } = await db
    .from("discussion_threads")
    .select(THREAD_SELECT)
    .eq("id", validThreadId)
    .eq("project_id", validProjectId)
    .maybeSingle();

  if (fetchError) {
    throw internalError("Failed to look up discussion thread");
  }
  if (!existing) {
    throw notFoundError("Discussion thread not found");
  }

  const existingRec = asRecord(existing);
  const createdByUserId = String(existingRec.created_by_user_id);

  if (parsed.data.title !== undefined) {
    if (createdByUserId !== validUserId) {
      throw forbiddenError("Only the thread creator can edit this thread.");
    }

    const nowMs = options?.now ? options.now.getTime() : Date.now();
    if (!isWithinThreadEditWindow(String(existingRec.created_at ?? ""), nowMs)) {
      throw conflictError(
        "This thread can no longer be edited because the 15-minute edit window has expired.",
      );
    }

    const { data: peerContribs, error: peerContribError } = await db
      .from("contributions")
      .select("id")
      .eq("thread_id", validThreadId)
      .neq("author_id", createdByUserId)
      .limit(1);

    if (peerContribError) {
      throw internalError("Failed to verify thread edit eligibility");
    }
    if ((peerContribs ?? []).length > 0) {
      throw conflictError(
        "This thread can no longer be edited because another member has already posted a contribution.",
      );
    }
  } else if (!canModerateResource(access.role, validUserId, createdByUserId)) {
    throw forbiddenError(
      "Only the thread creator or a group admin can update this thread",
    );
  }

  const patch: { title?: string; is_resolved?: boolean } = {};
  if (parsed.data.title !== undefined) {
    patch.title = parsed.data.title;
  }
  if (parsed.data.isResolved !== undefined) {
    patch.is_resolved = parsed.data.isResolved;
  }

  const { data: updated, error: updateError } = await db
    .from("discussion_threads")
    .update(patch)
    .eq("id", validThreadId)
    .eq("project_id", validProjectId)
    .select(THREAD_SELECT)
    .maybeSingle();

  if (updateError) {
    throw internalError("Failed to update discussion thread");
  }
  if (!updated) {
    throw notFoundError("Discussion thread not found");
  }

  const updatedRec = asRecord(updated);
  const [authorMap, statsMap] = await Promise.all([
    fetchGroupPeerAuthorMap(db, access.groupId),
    fetchThreadContributionStats(db, [
      {
        id: validThreadId,
        createdByUserId: String(updatedRec.created_by_user_id),
      },
    ]),
  ]);

  return mapThreadRow(
    updatedRec,
    authorMap,
    statsMap.get(validThreadId) ?? { count: 0, hasPeerContribution: false },
  );
}

export async function listThreadContributions(
  projectId: string,
  threadId: string,
  userId: string,
  expectedGroupId?: string,
  query: ListThreadContributionsQuery | Record<string, unknown> = {},
  client?: DiscussionsDbClient,
): Promise<PageResult<RootContributionDTO>> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validThreadId = assertValidUuidOrNotFound(threadId, "Discussion thread");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsedQuery = listThreadContributionsQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw validationError(
      "Invalid contribution query parameters",
      formatZodErrors(parsedQuery.error),
    );
  }

  const { cursor, limit, type, epistemic } = parsedQuery.data;
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { data: thread, error: threadError } = await db
    .from("discussion_threads")
    .select("id")
    .eq("id", validThreadId)
    .eq("project_id", validProjectId)
    .maybeSingle();

  if (threadError) {
    throw internalError("Failed to verify discussion thread");
  }
  if (!thread) {
    throw notFoundError("Discussion thread not found");
  }

  let rootsQuery = db
    .from("contributions")
    .select(CONTRIBUTION_SELECT)
    .eq("thread_id", validThreadId)
    .is("parent_id", null)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(limit + 1);

  if (type) {
    rootsQuery = rootsQuery.eq("contribution_type", type);
  }
  if (epistemic) {
    rootsQuery = rootsQuery.eq("epistemic_role", epistemic);
  }
  if (decodedCursor) {
    rootsQuery = rootsQuery.or(buildAscKeysetFilter("created_at", decodedCursor));
  }

  const { data: rootsData, error: rootsError } = await rootsQuery;
  if (rootsError) {
    throw internalError("Failed to list thread contributions");
  }

  const rawRoots = (rootsData ?? []).map((r) => asRecord(r));
  const page = buildPageResult(rawRoots, limit, (item) => ({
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

  const rootIds = page.items.map((row) => String(row.id));

  const [repliesRes, authorMap] = await Promise.all([
    db
      .from("contributions")
      .select(CONTRIBUTION_SELECT)
      .in("parent_id", rootIds)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    fetchGroupPeerAuthorMap(db, access.groupId),
  ]);

  if (repliesRes.error) {
    throw internalError("Failed to load contribution replies");
  }

  const rawReplies = (repliesRes.data ?? []).map((r) => asRecord(r));
  const allIds = [...rootIds, ...rawReplies.map((r) => String(r.id))];

  const promotionsMap = await fetchPromotionsByContributionIds(
    db,
    validProjectId,
    allIds,
  );

  const repliesByParent = new Map<string, ContributionItemDTO[]>();
  for (const replyRow of rawReplies) {
    const mapped = mapContributionRow(replyRow, authorMap, promotionsMap);
    if (mapped.parentId) {
      const bucket = repliesByParent.get(mapped.parentId) ?? [];
      bucket.push(mapped);
      repliesByParent.set(mapped.parentId, bucket);
    }
  }

  const items: RootContributionDTO[] = page.items.map((rootRow) => {
    const mappedRoot = mapContributionRow(rootRow, authorMap, promotionsMap);
    return {
      ...mappedRoot,
      parentId: null,
      replies: repliesByParent.get(mappedRoot.id) ?? [],
    };
  });

  return {
    items,
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

export async function postContribution(
  projectId: string,
  threadId: string,
  userId: string,
  expectedGroupId: string | undefined,
  input: PostContributionInput,
  client?: DiscussionsDbClient,
  adminClient?: DiscussionsDbClient,
): Promise<ContributionItemDTO> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validThreadId = assertValidUuidOrNotFound(threadId, "Discussion thread");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsed = postContributionSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Invalid contribution details",
      formatZodErrors(parsed.error),
    );
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { data: thread, error: threadError } = await db
    .from("discussion_threads")
    .select("id, project_id, project_paper_id, created_by_user_id, title")
    .eq("id", validThreadId)
    .eq("project_id", validProjectId)
    .maybeSingle();

  if (threadError) {
    throw internalError("Failed to verify discussion thread");
  }
  if (!thread) {
    throw notFoundError("Discussion thread not found");
  }

  let parentAuthorId: string | null = null;
  if (parsed.data.parentId !== null) {
    const { data: parent, error: parentError } = await db
      .from("contributions")
      .select("id, thread_id, parent_id, author_id, deleted_at")
      .eq("id", parsed.data.parentId)
      .maybeSingle();

    if (parentError) {
      throw internalError("Failed to verify parent contribution");
    }
    if (!parent || String(parent.thread_id) !== validThreadId) {
      throw notFoundError("Parent contribution not found");
    }
    if (parent.parent_id !== null) {
      throw validationError("Replies cannot exceed depth 1");
    }
    if (parent.deleted_at !== null) {
      throw validationError("Cannot reply to a deleted contribution");
    }
    parentAuthorId =
      typeof parent.author_id === "string" ? parent.author_id : null;
  }

  const { data: created, error: insertError } = await db
    .from("contributions")
    .insert({
      thread_id: validThreadId,
      parent_id: parsed.data.parentId,
      author_id: validUserId,
      contribution_type: parsed.data.contributionType,
      epistemic_role: parsed.data.epistemicRole,
      body: parsed.data.body,
      page_number: parsed.data.pageNumber,
      section_label: parsed.data.sectionLabel,
      figure_or_table_label: parsed.data.figureOrTableLabel,
      passage_quote: parsed.data.passageQuote,
    })
    .select(CONTRIBUTION_SELECT)
    .single();

  if (insertError) {
    if (getPgErrorCode(insertError) === "23514") {
      throw validationError("Replies cannot exceed depth 1");
    }
    throw internalError("Failed to post contribution");
  }
  if (!created) {
    throw internalError("Failed to post contribution");
  }

  const createdRec = asRecord(created);
  const contributionId = String(createdRec.id);
  const threadRec = asRecord(thread);

  let authorMap = new Map<string, DiscussionAuthorDTO>();
  try {
    authorMap = await fetchGroupPeerAuthorMap(db, access.groupId);
  } catch (err) {
    logger.warn("Failed to load author map after posting contribution", {
      groupId: access.groupId,
      contributionId,
      error: err,
    });
  }

  // Secondary side effects (thread timestamp bump, activity log, notifications)
  // are isolated so they can never fail or break the response once the reply is saved.
  try {
    const [bumpOutcome, activityOutcome] = await Promise.allSettled([
      serviceClient
        .from("discussion_threads")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", validThreadId)
        .eq("project_id", validProjectId),
      serviceClient
        .from("activity_events")
        .insert({
          group_id: access.groupId,
          project_id: validProjectId,
          actor_user_id: validUserId,
          event_type: "contribution_posted",
          entity_type: "contribution",
          entity_id: contributionId,
          metadata: {
            thread_id: validThreadId,
            thread_title: String(threadRec.title ?? ""),
            project_paper_id: String(threadRec.project_paper_id ?? ""),
            contribution_type: parsed.data.contributionType,
            epistemic_role: parsed.data.epistemicRole,
          },
        })
        .select("id")
        .maybeSingle(),
    ]);

    if (bumpOutcome.status === "rejected" || bumpOutcome.value.error) {
      logger.warn("Failed to bump discussion thread updated_at", {
        projectId: validProjectId,
        threadId: validThreadId,
      });
    }

    if (activityOutcome.status === "rejected" || activityOutcome.value.error) {
      logger.warn("Failed to record contribution_posted activity", {
        groupId: access.groupId,
        projectId: validProjectId,
        contributionId,
      });
    } else {
      const activityEventId = asRecord(activityOutcome.value.data).id;
      if (typeof activityEventId === "string") {
        const threadCreatorId =
          typeof threadRec.created_by_user_id === "string"
            ? threadRec.created_by_user_id
            : null;
        const recipientUserIds =
          parsed.data.parentId !== null
            ? [parentAuthorId, threadCreatorId].filter(
                (id): id is string => typeof id === "string",
              )
            : threadCreatorId
              ? [threadCreatorId]
              : [];

        await createNotificationsForEvent({
          groupId: access.groupId,
          activityEventId,
          actorUserId: validUserId,
          recipientUserIds,
          adminClient: serviceClient as unknown as NotificationsDbClient,
        });
      }
    }
  } catch (err) {
    logger.warn("Secondary side effect failed after posting contribution", {
      groupId: access.groupId,
      projectId: validProjectId,
      threadId: validThreadId,
      contributionId,
      error: err,
    });
  }

  return mapContributionRow(createdRec, authorMap, new Map());
}

export async function editContribution(
  projectId: string,
  contributionId: string,
  userId: string,
  expectedGroupId: string | undefined,
  input: EditContributionInput,
  client?: DiscussionsDbClient,
): Promise<ContributionItemDTO> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validContributionId = assertValidUuidOrNotFound(
    contributionId,
    "Contribution",
  );
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsed = editContributionSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Invalid contribution update",
      formatZodErrors(parsed.error),
    );
  }

  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { contribution } = await loadContributionInProject(
    db,
    validProjectId,
    validContributionId,
  );

  if (String(contribution.author_id) !== validUserId) {
    throw forbiddenError("Only the contribution author can edit this contribution");
  }

  if (contribution.deleted_at !== null) {
    throw conflictError("Deleted contributions cannot be edited");
  }

  const editedAt = new Date().toISOString();
  const { data: updated, error: updateError } = await db
    .from("contributions")
    .update({
      contribution_type: parsed.data.contributionType,
      epistemic_role: parsed.data.epistemicRole,
      body: parsed.data.body,
      page_number: parsed.data.pageNumber,
      section_label: parsed.data.sectionLabel,
      figure_or_table_label: parsed.data.figureOrTableLabel,
      passage_quote: parsed.data.passageQuote,
      is_edited: true,
      edited_at: editedAt,
    })
    .eq("id", validContributionId)
    .eq("author_id", validUserId)
    .is("deleted_at", null)
    .select(CONTRIBUTION_SELECT)
    .maybeSingle();

  if (updateError) {
    throw internalError("Failed to edit contribution");
  }
  if (!updated) {
    throw conflictError("Deleted contributions cannot be edited");
  }

  const [authorMap, promotionsMap] = await Promise.all([
    fetchGroupPeerAuthorMap(db, access.groupId),
    fetchPromotionsByContributionIds(db, validProjectId, [validContributionId]),
  ]);

  return mapContributionRow(asRecord(updated), authorMap, promotionsMap);
}

export async function softDeleteContribution(
  projectId: string,
  contributionId: string,
  userId: string,
  expectedGroupId: string | undefined,
  input: SoftDeleteContributionInput = {},
  client?: DiscussionsDbClient,
  adminClient?: DiscussionsDbClient,
): Promise<ContributionItemDTO> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validContributionId = assertValidUuidOrNotFound(
    contributionId,
    "Contribution",
  );
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsed = softDeleteContributionSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Invalid deletion details",
      formatZodErrors(parsed.error),
    );
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { contribution } = await loadContributionInProject(
    db,
    validProjectId,
    validContributionId,
  );

  const authorId = String(contribution.author_id);
  if (!canModerateResource(access.role, validUserId, authorId)) {
    throw forbiddenError(
      "Only the contribution author or a group admin can delete this contribution",
    );
  }

  if (contribution.deleted_at !== null) {
    throw conflictError("Contribution is already deleted");
  }

  const deletedAt = new Date().toISOString();
  const { data: updated, error: updateError } = await db
    .from("contributions")
    .update({ deleted_at: deletedAt })
    .eq("id", validContributionId)
    .is("deleted_at", null)
    .select(CONTRIBUTION_SELECT)
    .maybeSingle();

  if (updateError) {
    throw internalError("Failed to delete contribution");
  }
  if (!updated) {
    throw conflictError("Contribution is already deleted");
  }

  if (authorId !== validUserId) {
    const { error: auditError } = await serviceClient.from("audit_logs").insert({
      group_id: access.groupId,
      actor_user_id: validUserId,
      target_user_id: authorId,
      action: "contribution_moderated_deleted",
      details: {
        project_id: validProjectId,
        thread_id: String(contribution.thread_id),
        contribution_id: validContributionId,
        reason: parsed.data.reason,
      },
    });

    if (auditError) {
      logger.warn("Failed to write audit_logs for moderated contribution deletion", {
        groupId: access.groupId,
        projectId: validProjectId,
        contributionId: validContributionId,
      });
    }
  }

  const [authorMap, promotionsMap] = await Promise.all([
    fetchGroupPeerAuthorMap(db, access.groupId),
    fetchPromotionsByContributionIds(db, validProjectId, [validContributionId]),
  ]);

  return mapContributionRow(asRecord(updated), authorMap, promotionsMap);
}

export async function promoteContribution(
  projectId: string,
  contributionId: string,
  userId: string,
  expectedGroupId: string | undefined,
  input: PromoteContributionInput,
  client?: DiscussionsDbClient,
): Promise<PromotedCandidateDTO> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validContributionId = assertValidUuidOrNotFound(
    contributionId,
    "Contribution",
  );
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsed = promoteContributionSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Invalid promotion details",
      formatZodErrors(parsed.error),
    );
  }

  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { contribution, thread } = await loadContributionInProject(
    db,
    validProjectId,
    validContributionId,
  );

  if (contribution.deleted_at !== null) {
    throw conflictError("Deleted contributions cannot be promoted");
  }

  const { data: created, error: insertError } = await db
    .from("promoted_candidates")
    .insert({
      project_id: validProjectId,
      source_contribution_id: validContributionId,
      created_by_user_id: validUserId,
      candidate_type: parsed.data.candidateType,
      title: parsed.data.title,
      summary: parsed.data.summary,
    })
    .select(PROMOTED_CANDIDATE_SELECT)
    .single();

  if (insertError || !created) {
    throw internalError("Failed to promote contribution");
  }

  const projectPaperId = String(thread.project_paper_id);
  const [authorMap, paperInfoMap] = await Promise.all([
    fetchGroupPeerAuthorMap(db, access.groupId),
    fetchPaperTitleYearByProjectPaperIds(db, [projectPaperId]),
  ]);

  const createdRec = asRecord(created);
  const paperInfo = paperInfoMap.get(projectPaperId);

  return {
    id: String(createdRec.id),
    projectId: validProjectId,
    sourceContributionId: validContributionId,
    threadId: String(thread.id),
    threadTitle: String(thread.title ?? ""),
    projectPaperId,
    paperTitle: paperInfo?.title ?? "",
    candidateType: parseCandidateType(createdRec.candidate_type),
    title: String(createdRec.title ?? parsed.data.title),
    summary: String(createdRec.summary ?? parsed.data.summary),
    createdBy: resolveAuthor(authorMap, validUserId),
    sourceAuthorDisplayName: resolveAuthor(
      authorMap,
      String(contribution.author_id),
    ).displayName,
    sourceContributionType: parseContributionType(contribution.contribution_type),
    sourceEpistemicRole: parseEpistemicRole(contribution.epistemic_role),
    sourceAnchor: {
      pageNumber:
        typeof contribution.page_number === "number"
          ? contribution.page_number
          : null,
      sectionLabel:
        typeof contribution.section_label === "string"
          ? contribution.section_label
          : null,
      figureOrTableLabel:
        typeof contribution.figure_or_table_label === "string"
          ? contribution.figure_or_table_label
          : null,
    },
    createdAt: String(createdRec.created_at),
    updatedAt: String(createdRec.updated_at),
  };
}

export async function listProjectPromotedCandidates(
  projectId: string,
  userId: string,
  expectedGroupId?: string,
  query: ListPromotedCandidatesQuery | Record<string, unknown> = {},
  client?: DiscussionsDbClient,
): Promise<PageResult<PromotedCandidateDTO>> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsedQuery = listPromotedCandidatesQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw validationError(
      "Invalid promoted candidates query parameters",
      formatZodErrors(parsedQuery.error),
    );
  }

  const { cursor, limit, candidateType } = parsedQuery.data;
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  let candQuery = db
    .from("promoted_candidates")
    .select(PROMOTED_CANDIDATE_SELECT)
    .eq("project_id", validProjectId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (candidateType) {
    candQuery = candQuery.eq("candidate_type", candidateType);
  }
  if (decodedCursor) {
    candQuery = candQuery.or(buildDescKeysetFilter("created_at", decodedCursor));
  }

  const [candsRes, authorMap] = await Promise.all([
    candQuery,
    fetchGroupPeerAuthorMap(db, access.groupId),
  ]);

  if (candsRes.error) {
    throw internalError("Failed to list promoted candidates");
  }

  const rawList = (candsRes.data ?? []).map((r) => asRecord(r));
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

  const contributionIds = Array.from(
    new Set(page.items.map((item) => String(item.source_contribution_id))),
  );
  const { data: contribRows, error: contribError } = await db
    .from("contributions")
    .select(
      "id, thread_id, author_id, contribution_type, epistemic_role, page_number, section_label, figure_or_table_label, deleted_at",
    )
    .in("id", contributionIds);

  if (contribError) {
    throw internalError("Failed to load promoted candidate sources");
  }

  const contribMap = new Map<string, Record<string, unknown>>();
  const threadIds = new Set<string>();
  for (const raw of contribRows ?? []) {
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
      throw internalError("Failed to load promoted candidate threads");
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

  const paperInfoMap = await fetchPaperTitleYearByProjectPaperIds(
    db,
    Array.from(projectPaperIds),
  );

  const items: PromotedCandidateDTO[] = page.items.map((row) => {
    const sourceId = String(row.source_contribution_id);
    const contrib = contribMap.get(sourceId) ?? {};
    const threadId =
      typeof contrib.thread_id === "string" ? contrib.thread_id : "";
    const thread = threadMap.get(threadId) ?? {};
    const projectPaperId =
      typeof thread.project_paper_id === "string" ? thread.project_paper_id : "";
    const paperInfo = paperInfoMap.get(projectPaperId);
    const isSourceDeleted =
      typeof contrib.deleted_at === "string" && contrib.deleted_at.length > 0;

    return {
      id: String(row.id),
      projectId: String(row.project_id),
      sourceContributionId: sourceId,
      threadId,
      threadTitle: typeof thread.title === "string" ? thread.title : "",
      projectPaperId,
      paperTitle: paperInfo?.title ?? "",
      candidateType: parseCandidateType(row.candidate_type),
      title: String(row.title ?? ""),
      summary: String(row.summary ?? ""),
      createdBy: resolveAuthor(authorMap, String(row.created_by_user_id)),
      sourceAuthorDisplayName:
        typeof contrib.author_id === "string"
          ? resolveAuthor(authorMap, contrib.author_id).displayName
          : "Former member",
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
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  });

  return {
    items,
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

export async function deletePromotedCandidate(
  projectId: string,
  candidateId: string,
  userId: string,
  expectedGroupId: string | undefined,
  client?: DiscussionsDbClient,
): Promise<DeletePromotedCandidateResult> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validCandidateId = assertValidUuidOrNotFound(
    candidateId,
    "Promoted candidate",
  );
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { data: existing, error: fetchError } = await db
    .from("promoted_candidates")
    .select("id, project_id, created_by_user_id")
    .eq("id", validCandidateId)
    .eq("project_id", validProjectId)
    .maybeSingle();

  if (fetchError) {
    throw internalError("Failed to look up promoted candidate");
  }
  if (!existing) {
    throw notFoundError("Promoted candidate not found");
  }

  const existingRec = asRecord(existing);
  if (
    !canModerateResource(
      access.role,
      validUserId,
      String(existingRec.created_by_user_id),
    )
  ) {
    throw forbiddenError(
      "Only the candidate creator or a group admin can remove this promoted candidate",
    );
  }

  const { data: deleted, error: deleteError } = await db
    .from("promoted_candidates")
    .delete()
    .eq("id", validCandidateId)
    .eq("project_id", validProjectId)
    .select("id")
    .maybeSingle();

  if (deleteError) {
    throw internalError("Failed to delete promoted candidate");
  }
  if (!deleted) {
    throw notFoundError("Promoted candidate not found");
  }

  return {
    deleted: true,
    candidateId: validCandidateId,
    projectId: validProjectId,
    groupId: access.groupId,
  };
}
