import "server-only";

import { requireProjectAccess, type DbClientLike } from "@/lib/authz/guards";
import {
  buildPageResult,
  decodeCursor,
  type PageResult,
} from "@/lib/db/cursor";
import {
  conflictError,
  internalError,
  notFoundError,
  validationError,
} from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  formatZodErrors,
  readingStatusSchema,
  uuidSchema,
  verificationStateSchema,
  type ReadingStatus,
  type VerificationState,
} from "@/lib/validation/primitives";
import {
  createNotificationsForEvent,
  type NotificationsDbClient,
} from "@/modules/notifications/service";
import {
  addPaperInputSchema,
  listAccessiblePapersQuerySchema,
  listProjectPapersQuerySchema,
  updateProjectPaperSchema,
  updateReadingStatusSchema,
  type AddPaperInput,
  type ListAccessiblePapersQuery,
  type ListProjectPapersQuery,
  type UpdateProjectPaperInput,
  type UpdateReadingStatusInput,
} from "@/modules/papers/schemas";
import type {
  AddPaperResult,
  PaperListItemDTO,
  PaperMetadataSource,
  PaperVisibilityScope,
  ProjectPaperDetailDTO,
  RemovePaperResult,
  UpdateProjectPaperResult,
  UpdateReadingStatusResult,
  WritableProjectOption,
} from "@/modules/papers/types";

export type PapersDbClient = ReturnType<typeof createAdminSupabaseClient>;

export interface ProjectLinkedPaperKeys {
  paperIds: Set<string>;
  dois: Set<string>;
  arxivIds: Set<string>;
  titles: Set<string>;
}

export function normalizeDoiForMatch(
  doi: string | null | undefined,
): string | null {
  if (typeof doi !== "string") {
    return null;
  }
  let cleaned = doi
    .trim()
    .replace(/^doi:\s*/i, "")
    .replace(/^https?:\/\/(?:www\.|dx\.)?doi\.org\//i, "")
    .trim();
  while (cleaned.length > 0 && /[.,;:!?'"\]}>]$/.test(cleaned)) {
    cleaned = cleaned.slice(0, -1).trim();
  }
  return cleaned.length > 0 ? cleaned.toLowerCase() : null;
}

export function normalizeArxivForMatch(
  arxivId: string | null | undefined,
): string | null {
  if (typeof arxivId !== "string") {
    return null;
  }
  const cleaned = arxivId
    .trim()
    .replace(/^arxiv:\s*/i, "")
    .replace(/\.pdf$/i, "")
    .replace(/v\d+$/i, "")
    .trim();
  return cleaned.length > 0 ? cleaned.toLowerCase() : null;
}

export function normalizeTitleForMatch(
  title: string | null | undefined,
): string | null {
  if (typeof title !== "string") {
    return null;
  }
  const normalized = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return normalized.length > 0 ? normalized : null;
}

export function matchesProjectPaperKeys(
  candidate: {
    paperId?: string | null;
    doi?: string | null;
    arxivId?: string | null;
    title?: string | null;
  },
  keys: ProjectLinkedPaperKeys,
): boolean {
  if (candidate.paperId && keys.paperIds.has(candidate.paperId)) {
    return true;
  }
  const doi = normalizeDoiForMatch(candidate.doi);
  if (doi && keys.dois.has(doi)) {
    return true;
  }
  const arxivId = normalizeArxivForMatch(candidate.arxivId);
  if (arxivId && keys.arxivIds.has(arxivId)) {
    return true;
  }
  const title = normalizeTitleForMatch(candidate.title);
  if (title && keys.titles.has(title)) {
    return true;
  }
  return false;
}

const PROJECT_LINKED_PAPER_KEYS_SELECT = `
  paper_id,
  papers!inner (
    id,
    doi,
    arxiv_id,
    title
  )
`;

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

// Strict list projection: NEVER select `abstract` on list queries.
const PROJECT_PAPER_LIST_SELECT = `
  id,
  project_id,
  paper_id,
  local_summary_note,
  local_tags,
  created_at,
  papers!inner (
    id,
    visibility_scope,
    owner_group_id,
    doi,
    arxiv_id,
    canonical_url,
    title,
    authors,
    authors_text,
    year,
    venue,
    metadata_source,
    metadata_verification_state
  )
`;

const PROJECT_PAPER_DETAIL_SELECT = `
  id,
  project_id,
  paper_id,
  local_summary_note,
  local_tags,
  created_at,
  papers!inner (
    id,
    visibility_scope,
    owner_group_id,
    doi,
    arxiv_id,
    canonical_url,
    title,
    authors,
    authors_text,
    abstract,
    year,
    venue,
    keywords,
    metadata_source,
    metadata_verification_state
  )
`;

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

function buildKeysetFilter(
  column: string,
  cursor: { sortVal: string; id: string },
): string {
  return `${column}.lt."${cursor.sortVal}",and(${column}.eq."${cursor.sortVal}",id.lt."${cursor.id}")`;
}

function buildPaperSearchOrFilter(rawQuery: string): string {
  const sanitized = rawQuery
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_");
  const pattern = `"%${sanitized}%"`;
  return `title.ilike.${pattern},authors_text.ilike.${pattern},doi.ilike.${pattern},arxiv_id.ilike.${pattern}`;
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
  client?: PapersDbClient,
): Promise<PapersDbClient> {
  if (client) {
    return client;
  }
  return (await createServerSupabaseClient()) as unknown as PapersDbClient;
}

function resolveServiceClient(
  adminClient?: PapersDbClient,
  fallbackClient?: PapersDbClient,
): PapersDbClient {
  if (adminClient) {
    return adminClient;
  }
  if (fallbackClient) {
    return fallbackClient;
  }
  return createAdminSupabaseClient();
}

function parseVisibilityScope(raw: unknown): PaperVisibilityScope {
  return raw === "group_private" ? "group_private" : "public_cached";
}

function parseMetadataSource(raw: unknown): PaperMetadataSource {
  switch (raw) {
    case "crossref":
    case "openalex":
    case "semantic_scholar":
    case "arxiv":
    case "manual":
      return raw;
    default:
      return "manual";
  }
}

function parseVerificationState(raw: unknown): VerificationState {
  const parsed = verificationStateSchema.safeParse(raw);
  return parsed.success ? parsed.data : "manual_unverified";
}

function parseReadingStatus(raw: unknown): ReadingStatus {
  const parsed = readingStatusSchema.safeParse(raw);
  return parsed.success ? parsed.data : "unread";
}

function dedupeValidUuids(ids: string[]): string[] {
  return Array.from(
    new Set(ids.filter((id) => uuidSchema.safeParse(id).success)),
  );
}

function extractAuthorNames(rawAuthors: unknown, rawAuthorsText: unknown): string[] {
  if (Array.isArray(rawAuthors) && rawAuthors.length > 0) {
    const names: string[] = [];
    for (const item of rawAuthors) {
      if (typeof item === "string") {
        const trimmed = item.trim();
        if (trimmed.length > 0) {
          names.push(trimmed);
        }
      } else if (item !== null && typeof item === "object") {
        const name = (item as { name?: unknown }).name;
        if (typeof name === "string") {
          const trimmed = name.trim();
          if (trimmed.length > 0) {
            names.push(trimmed);
          }
        }
      }
    }
    if (names.length > 0) {
      return names;
    }
  }

  if (typeof rawAuthorsText === "string" && rawAuthorsText.trim().length > 0) {
    return rawAuthorsText
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
  }

  return [];
}

function formatAuthorsSummary(rawAuthors: unknown, rawAuthorsText: unknown): string {
  const names = extractAuthorNames(rawAuthors, rawAuthorsText);
  if (names.length === 0) {
    return "";
  }
  if (names.length <= 3) {
    return names.join(", ");
  }
  return `${names.slice(0, 3).join(", ")} et al.`;
}

function extractStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === "string");
}

function mapPaperListRow(
  row: Record<string, unknown>,
  projectInfo: { title: string; groupId: string },
  groupName: string,
  myReadingStatus: ReadingStatus,
  threadCount: number,
): PaperListItemDTO {
  const rawPaper = Array.isArray(row.papers) ? row.papers[0] : row.papers;
  const paper = asRecord(rawPaper);

  return {
    projectPaperId: String(row.id),
    paperId: String(row.paper_id ?? paper.id),
    projectId: String(row.project_id),
    projectTitle: projectInfo.title,
    groupId: projectInfo.groupId,
    groupName,
    title: String(paper.title ?? ""),
    authorsSummary: formatAuthorsSummary(paper.authors, paper.authors_text),
    year: typeof paper.year === "number" ? paper.year : null,
    venue: typeof paper.venue === "string" ? paper.venue : null,
    doi: typeof paper.doi === "string" ? paper.doi : null,
    arxivId: typeof paper.arxiv_id === "string" ? paper.arxiv_id : null,
    canonicalUrl:
      typeof paper.canonical_url === "string" ? paper.canonical_url : null,
    visibilityScope: parseVisibilityScope(paper.visibility_scope),
    metadataSource: parseMetadataSource(paper.metadata_source),
    verificationState: parseVerificationState(paper.metadata_verification_state),
    localTags: extractStringArray(row.local_tags),
    localSummaryNote:
      typeof row.local_summary_note === "string"
        ? row.local_summary_note
        : null,
    myReadingStatus,
    threadCount,
    addedAt: String(row.created_at),
  };
}

export async function getMyReadingStatus(
  projectPaperId: string,
  userId: string,
  client?: PapersDbClient,
): Promise<ReadingStatus> {
  const validProjectPaperId = assertValidUuidOrNotFound(projectPaperId, "Paper");
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);

  const { data, error } = await db
    .from("reading_progress")
    .select("status")
    .eq("project_paper_id", validProjectPaperId)
    .eq("user_id", validUserId)
    .maybeSingle();

  if (error) {
    throw internalError("Failed to load reading progress");
  }

  return parseReadingStatus(data?.status);
}

export async function getMyReadingStatusesForProjectPapers(
  projectPaperIds: string[],
  userId: string,
  client?: PapersDbClient,
): Promise<Map<string, ReadingStatus>> {
  const validUserId = assertValidUserId(userId);
  const uniqueIds = dedupeValidUuids(projectPaperIds);
  const statusMap = new Map<string, ReadingStatus>();

  if (uniqueIds.length === 0) {
    return statusMap;
  }

  const db = await resolveUserClient(client);
  const { data, error } = await db
    .from("reading_progress")
    .select("project_paper_id, status")
    .eq("user_id", validUserId)
    .in("project_paper_id", uniqueIds);

  if (error) {
    throw internalError("Failed to load reading progress");
  }

  for (const rawRow of data ?? []) {
    const rec = asRecord(rawRow);
    if (typeof rec.project_paper_id === "string") {
      statusMap.set(rec.project_paper_id, parseReadingStatus(rec.status));
    }
  }

  return statusMap;
}

async function getThreadCountsForProjectPapers(
  projectPaperIds: string[],
  db: PapersDbClient,
): Promise<Map<string, number>> {
  const uniqueIds = dedupeValidUuids(projectPaperIds);
  const countMap = new Map<string, number>();

  if (uniqueIds.length === 0) {
    return countMap;
  }

  const { data, error } = await db
    .from("discussion_threads")
    .select("project_paper_id")
    .in("project_paper_id", uniqueIds);

  if (error) {
    throw internalError("Failed to load discussion thread counts");
  }

  for (const rawRow of data ?? []) {
    const rec = asRecord(rawRow);
    if (typeof rec.project_paper_id === "string") {
      countMap.set(
        rec.project_paper_id,
        (countMap.get(rec.project_paper_id) ?? 0) + 1,
      );
    }
  }

  return countMap;
}

type ReadingStatusFilterClause =
  | { mode: "include"; ids: string[] }
  | { mode: "exclude"; ids: string[] };

async function resolveReadingStatusFilter(
  db: PapersDbClient,
  userId: string,
  readingStatus: ReadingStatus,
): Promise<ReadingStatusFilterClause> {
  if (readingStatus === "unread") {
    const { data, error } = await db
      .from("reading_progress")
      .select("project_paper_id")
      .eq("user_id", userId)
      .in("status", ["reading", "read", "reviewed"]);

    if (error) {
      throw internalError("Failed to filter by reading status");
    }

    const excludeIds = dedupeValidUuids(
      (data ?? [])
        .map((row) => asRecord(row).project_paper_id)
        .filter((id): id is string => typeof id === "string"),
    );

    return { mode: "exclude", ids: excludeIds };
  }

  const { data, error } = await db
    .from("reading_progress")
    .select("project_paper_id")
    .eq("user_id", userId)
    .eq("status", readingStatus);

  if (error) {
    throw internalError("Failed to filter by reading status");
  }

  const includeIds = dedupeValidUuids(
    (data ?? [])
      .map((row) => asRecord(row).project_paper_id)
      .filter((id): id is string => typeof id === "string"),
  );

  return { mode: "include", ids: includeIds };
}

export async function listProjectPapers(
  projectId: string,
  userId: string,
  expectedGroupId?: string,
  query: ListProjectPapersQuery | Record<string, unknown> = {},
  client?: PapersDbClient,
): Promise<PageResult<PaperListItemDTO>> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsedQuery = listProjectPapersQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw validationError(
      "Invalid paper query parameters",
      formatZodErrors(parsedQuery.error),
    );
  }

  const { cursor, limit, q, verification, readingStatus } = parsedQuery.data;
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const readingStatusFilter = readingStatus
    ? await resolveReadingStatusFilter(db, validUserId, readingStatus)
    : null;

  if (
    readingStatusFilter?.mode === "include" &&
    readingStatusFilter.ids.length === 0
  ) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
    };
  }

  let paperQuery = db
    .from("project_papers")
    .select(PROJECT_PAPER_LIST_SELECT)
    .eq("project_id", validProjectId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (readingStatusFilter?.mode === "include") {
    paperQuery = paperQuery.in("id", readingStatusFilter.ids);
  } else if (
    readingStatusFilter?.mode === "exclude" &&
    readingStatusFilter.ids.length > 0
  ) {
    paperQuery = paperQuery.not(
      "id",
      "in",
      `(${readingStatusFilter.ids.join(",")})`,
    );
  }

  if (verification) {
    paperQuery = paperQuery.eq(
      "papers.metadata_verification_state",
      verification,
    );
  }
  if (q) {
    paperQuery = paperQuery.or(buildPaperSearchOrFilter(q), {
      referencedTable: "papers",
    });
  }
  if (decodedCursor) {
    paperQuery = paperQuery.or(buildKeysetFilter("created_at", decodedCursor));
  }

  const [projectRes, groupRes, papersRes] = await Promise.all([
    db
      .from("projects")
      .select("id, title, group_id")
      .eq("id", validProjectId)
      .eq("group_id", access.groupId)
      .maybeSingle(),
    db.from("groups").select("id, name").eq("id", access.groupId).maybeSingle(),
    paperQuery,
  ]);

  if (projectRes.error || groupRes.error || papersRes.error) {
    throw internalError("Failed to list project papers");
  }
  if (!projectRes.data) {
    throw notFoundError("Project not found");
  }

  const projectTitle =
    typeof projectRes.data.title === "string" ? projectRes.data.title : "";
  const groupName =
    typeof groupRes.data?.name === "string"
      ? groupRes.data.name
      : "Research Group";

  const rawList = (papersRes.data ?? []).map((r) => asRecord(r));
  const page = buildPageResult(rawList, limit, (item) => ({
    sortVal: String(item.created_at),
    id: String(item.id),
  }));

  const pageProjectPaperIds = page.items.map((item) => String(item.id));
  const [statusMap, threadCountMap] = await Promise.all([
    getMyReadingStatusesForProjectPapers(pageProjectPaperIds, validUserId, db),
    getThreadCountsForProjectPapers(pageProjectPaperIds, db),
  ]);

  return {
    items: page.items.map((row) => {
      const ppId = String(row.id);
      return mapPaperListRow(
        row,
        { title: projectTitle, groupId: access.groupId },
        groupName,
        statusMap.get(ppId) ?? "unread",
        threadCountMap.get(ppId) ?? 0,
      );
    }),
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

export async function listAccessiblePapers(
  userId: string,
  query: ListAccessiblePapersQuery | Record<string, unknown> = {},
  client?: PapersDbClient,
): Promise<PageResult<PaperListItemDTO>> {
  const validUserId = assertValidUserId(userId);
  const parsedQuery = listAccessiblePapersQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw validationError(
      "Invalid paper query parameters",
      formatZodErrors(parsedQuery.error),
    );
  }

  const { cursor, limit, q, verification, readingStatus, projectId } =
    parsedQuery.data;
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  const { data: memberships, error: memError } = await db
    .from("group_members")
    .select("group_id")
    .eq("user_id", validUserId);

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
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
    };
  }

  let projectsQuery = db
    .from("projects")
    .select("id, group_id, title")
    .in("group_id", activeGroupIds);

  if (projectId) {
    projectsQuery = projectsQuery.eq("id", projectId);
  }

  const { data: projectsData, error: projError } = await projectsQuery;
  if (projError) {
    throw internalError("Failed to resolve accessible projects");
  }

  const projectMap = new Map<string, { title: string; groupId: string }>();
  const matchedGroupIds = new Set<string>();
  for (const rawProj of projectsData ?? []) {
    const rec = asRecord(rawProj);
    if (
      typeof rec.id === "string" &&
      typeof rec.group_id === "string" &&
      typeof rec.title === "string"
    ) {
      projectMap.set(rec.id, { title: rec.title, groupId: rec.group_id });
      matchedGroupIds.add(rec.group_id);
    }
  }

  const accessibleProjectIds = Array.from(projectMap.keys());
  if (accessibleProjectIds.length === 0) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
    };
  }

  const readingStatusFilter = readingStatus
    ? await resolveReadingStatusFilter(db, validUserId, readingStatus)
    : null;

  if (
    readingStatusFilter?.mode === "include" &&
    readingStatusFilter.ids.length === 0
  ) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
    };
  }

  let paperQuery = db
    .from("project_papers")
    .select(PROJECT_PAPER_LIST_SELECT)
    .in("project_id", accessibleProjectIds)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (readingStatusFilter?.mode === "include") {
    paperQuery = paperQuery.in("id", readingStatusFilter.ids);
  } else if (
    readingStatusFilter?.mode === "exclude" &&
    readingStatusFilter.ids.length > 0
  ) {
    paperQuery = paperQuery.not(
      "id",
      "in",
      `(${readingStatusFilter.ids.join(",")})`,
    );
  }

  if (verification) {
    paperQuery = paperQuery.eq(
      "papers.metadata_verification_state",
      verification,
    );
  }
  if (q) {
    paperQuery = paperQuery.or(buildPaperSearchOrFilter(q), {
      referencedTable: "papers",
    });
  }
  if (decodedCursor) {
    paperQuery = paperQuery.or(buildKeysetFilter("created_at", decodedCursor));
  }

  const [groupsRes, papersRes] = await Promise.all([
    db
      .from("groups")
      .select("id, name")
      .in("id", Array.from(matchedGroupIds)),
    paperQuery,
  ]);

  if (groupsRes.error || papersRes.error) {
    throw internalError("Failed to list accessible papers");
  }

  const groupNameMap = new Map<string, string>();
  for (const rawGroup of groupsRes.data ?? []) {
    const rec = asRecord(rawGroup);
    if (typeof rec.id === "string" && typeof rec.name === "string") {
      groupNameMap.set(rec.id, rec.name);
    }
  }

  const rawList = (papersRes.data ?? []).map((r) => asRecord(r));
  const page = buildPageResult(rawList, limit, (item) => ({
    sortVal: String(item.created_at),
    id: String(item.id),
  }));

  const pageProjectPaperIds = page.items.map((item) => String(item.id));
  const [statusMap, threadCountMap] = await Promise.all([
    getMyReadingStatusesForProjectPapers(pageProjectPaperIds, validUserId, db),
    getThreadCountsForProjectPapers(pageProjectPaperIds, db),
  ]);

  return {
    items: page.items.map((row) => {
      const ppId = String(row.id);
      const pid = String(row.project_id);
      const projectInfo = projectMap.get(pid) ?? {
        title: "",
        groupId: "",
      };
      const groupName =
        groupNameMap.get(projectInfo.groupId) ?? "Research Group";
      return mapPaperListRow(
        row,
        projectInfo,
        groupName,
        statusMap.get(ppId) ?? "unread",
        threadCountMap.get(ppId) ?? 0,
      );
    }),
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

export async function listUserWritableProjects(
  userId: string,
  client?: PapersDbClient,
): Promise<WritableProjectOption[]> {
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);

  const { data: memberships, error: memError } = await db
    .from("group_members")
    .select("group_id")
    .eq("user_id", validUserId);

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
    return [];
  }

  const [projectsRes, groupsRes] = await Promise.all([
    db
      .from("projects")
      .select("id, group_id, title")
      .in("group_id", activeGroupIds)
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false }),
    db.from("groups").select("id, name").in("id", activeGroupIds),
  ]);

  if (projectsRes.error || groupsRes.error) {
    throw internalError("Failed to list writable projects");
  }

  const groupNameMap = new Map<string, string>();
  for (const rawGroup of groupsRes.data ?? []) {
    const rec = asRecord(rawGroup);
    if (typeof rec.id === "string" && typeof rec.name === "string") {
      groupNameMap.set(rec.id, rec.name);
    }
  }

  return (projectsRes.data ?? []).map((rawProj): WritableProjectOption => {
    const rec = asRecord(rawProj);
    const gid = String(rec.group_id);
    return {
      id: String(rec.id),
      groupId: gid,
      groupName: groupNameMap.get(gid) ?? "Research Group",
      title: String(rec.title),
    };
  });
}

export async function getProjectLinkedPaperKeys(
  projectId: string,
  userId: string,
  expectedGroupId?: string,
  client?: PapersDbClient,
): Promise<ProjectLinkedPaperKeys> {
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

  const { data: linkedRows, error } = await db
    .from("project_papers")
    .select(PROJECT_LINKED_PAPER_KEYS_SELECT)
    .eq("project_id", validProjectId)
    .limit(500);

  if (error) {
    throw internalError("Failed to inspect existing project papers");
  }

  const keys: ProjectLinkedPaperKeys = {
    paperIds: new Set<string>(),
    dois: new Set<string>(),
    arxivIds: new Set<string>(),
    titles: new Set<string>(),
  };

  for (const rawRow of linkedRows ?? []) {
    const row = asRecord(rawRow);
    const rawPaper = Array.isArray(row.papers) ? row.papers[0] : row.papers;
    const paper = asRecord(rawPaper);

    const linkedPaperId =
      typeof row.paper_id === "string"
        ? row.paper_id
        : typeof paper.id === "string"
          ? paper.id
          : null;
    if (linkedPaperId) {
      keys.paperIds.add(linkedPaperId);
    }

    const doi = normalizeDoiForMatch(
      typeof paper.doi === "string" ? paper.doi : null,
    );
    if (doi) {
      keys.dois.add(doi);
    }

    const arxivId = normalizeArxivForMatch(
      typeof paper.arxiv_id === "string" ? paper.arxiv_id : null,
    );
    if (arxivId) {
      keys.arxivIds.add(arxivId);
    }

    const title = normalizeTitleForMatch(
      typeof paper.title === "string" ? paper.title : null,
    );
    if (title) {
      keys.titles.add(title);
    }
  }

  return keys;
}

export async function addPaperToProject(
  projectId: string,
  userId: string,
  expectedGroupId: string | undefined,
  input: AddPaperInput,
  client?: PapersDbClient,
  adminClient?: PapersDbClient,
): Promise<AddPaperResult> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsed = addPaperInputSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Invalid paper details",
      formatZodErrors(parsed.error),
    );
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const existingProjectKeys = await getProjectLinkedPaperKeys(
    validProjectId,
    validUserId,
    access.groupId,
    db,
  );

  let paperId: string;
  let paperTitle: string;

  if (parsed.data.mode === "canonical") {
    const { data: existingPaper, error: paperError } = await db
      .from("papers")
      .select("id, title, doi, arxiv_id, visibility_scope, owner_group_id")
      .eq("id", parsed.data.paperId)
      .maybeSingle();

    if (paperError) {
      throw internalError("Failed to look up paper");
    }

    const isVisibleToGroup =
      existingPaper !== null &&
      (existingPaper.visibility_scope === "public_cached" ||
        (existingPaper.visibility_scope === "group_private" &&
          existingPaper.owner_group_id === access.groupId));

    if (!isVisibleToGroup || !existingPaper) {
      throw notFoundError("Paper not found");
    }

    paperId = String(existingPaper.id);
    paperTitle = String(existingPaper.title);

    if (
      matchesProjectPaperKeys(
        {
          paperId,
          doi: typeof existingPaper.doi === "string" ? existingPaper.doi : null,
          arxivId:
            typeof existingPaper.arxiv_id === "string"
              ? existingPaper.arxiv_id
              : null,
          title: paperTitle,
        },
        existingProjectKeys,
      )
    ) {
      throw conflictError("This paper is already in the project");
    }
  } else {
    if (
      matchesProjectPaperKeys(
        {
          doi: parsed.data.doi,
          arxivId: parsed.data.arxivId,
          title: parsed.data.title,
        },
        existingProjectKeys,
      )
    ) {
      throw conflictError("This paper is already in the project");
    }

    const authors = parsed.data.authors;
    const authorsText = authors.join(", ");

    const { data: createdPaper, error: createPaperError } = await db
      .from("papers")
      .insert({
        visibility_scope: "group_private",
        owner_group_id: access.groupId,
        doi: parsed.data.doi,
        arxiv_id: parsed.data.arxivId,
        canonical_url: parsed.data.canonicalUrl,
        title: parsed.data.title,
        authors,
        authors_text: authorsText,
        abstract: parsed.data.abstract,
        year: parsed.data.year,
        venue: parsed.data.venue,
        keywords: parsed.data.keywords,
        metadata_source: "manual",
        provider_record_id: null,
        metadata_verification_state: "manual_unverified",
        external_fetched_at: null,
      })
      .select("id, title")
      .single();

    if (createPaperError || !createdPaper) {
      throw internalError("Failed to create paper record");
    }

    paperId = String(createdPaper.id);
    paperTitle = String(createdPaper.title);
  }

  const { data: projectPaper, error: linkError } = await db
    .from("project_papers")
    .insert({
      project_id: validProjectId,
      paper_id: paperId,
      added_by_user_id: validUserId,
      local_summary_note: parsed.data.localSummaryNote,
      local_tags: parsed.data.localTags,
    })
    .select("id, project_id, paper_id")
    .single();

  if (linkError) {
    if (getPgErrorCode(linkError) === "23505") {
      throw conflictError("This paper is already in the project");
    }
    throw internalError("Failed to add paper to project");
  }
  if (!projectPaper) {
    throw internalError("Failed to add paper to project");
  }

  const { data: activityEvent, error: activityError } = await serviceClient
    .from("activity_events")
    .insert({
      group_id: access.groupId,
      project_id: validProjectId,
      actor_user_id: validUserId,
      event_type: "paper_added",
      entity_type: "project_paper",
      entity_id: String(projectPaper.id),
      metadata: {
        title: paperTitle,
      },
    })
    .select("id")
    .maybeSingle();

  if (activityError) {
    logger.warn("Failed to record paper_added activity", {
      groupId: access.groupId,
      projectId: validProjectId,
      projectPaperId: String(projectPaper.id),
    });
  } else if (activityEvent && typeof activityEvent.id === "string") {
    await createNotificationsForEvent({
      groupId: access.groupId,
      activityEventId: activityEvent.id,
      actorUserId: validUserId,
      adminClient: serviceClient as unknown as NotificationsDbClient,
    });
  }

  return {
    projectPaperId: String(projectPaper.id),
    paperId,
    projectId: validProjectId,
    groupId: access.groupId,
    title: paperTitle,
  };
}

export async function removePaperFromProject(
  projectId: string,
  projectPaperId: string,
  userId: string,
  expectedGroupId?: string,
  client?: PapersDbClient,
): Promise<RemovePaperResult> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validProjectPaperId = assertValidUuidOrNotFound(projectPaperId, "Paper");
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

  const { data: deleted, error: deleteError } = await db
    .from("project_papers")
    .delete()
    .eq("id", validProjectPaperId)
    .eq("project_id", validProjectId)
    .select("id")
    .maybeSingle();

  if (deleteError) {
    throw internalError("Failed to remove paper from project");
  }
  if (!deleted) {
    throw notFoundError("Paper not found in project");
  }

  return {
    removed: true,
    projectPaperId: String(deleted.id),
    projectId: validProjectId,
    groupId: access.groupId,
  };
}

export async function updateProjectPaperNote(
  projectId: string,
  projectPaperId: string,
  userId: string,
  expectedGroupId: string | undefined,
  input: UpdateProjectPaperInput,
  client?: PapersDbClient,
): Promise<UpdateProjectPaperResult> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validProjectPaperId = assertValidUuidOrNotFound(projectPaperId, "Paper");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsed = updateProjectPaperSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Invalid paper note details",
      formatZodErrors(parsed.error),
    );
  }

  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { data: updated, error: updateError } = await db
    .from("project_papers")
    .update({
      local_summary_note: parsed.data.localSummaryNote,
      local_tags: parsed.data.localTags,
    })
    .eq("id", validProjectPaperId)
    .eq("project_id", validProjectId)
    .select("id, project_id, paper_id, local_summary_note, local_tags, updated_at")
    .maybeSingle();

  if (updateError) {
    throw internalError("Failed to update project paper note");
  }
  if (!updated) {
    throw notFoundError("Paper not found in project");
  }

  return {
    projectPaperId: String(updated.id),
    projectId: String(updated.project_id),
    groupId: access.groupId,
    paperId: String(updated.paper_id),
    localSummaryNote:
      typeof updated.local_summary_note === "string"
        ? updated.local_summary_note
        : null,
    localTags: extractStringArray(updated.local_tags),
    updatedAt: String(updated.updated_at),
  };
}

export async function upsertReadingStatus(
  projectId: string,
  projectPaperId: string,
  userId: string,
  expectedGroupId: string | undefined,
  input: UpdateReadingStatusInput | Record<string, unknown>,
  client?: PapersDbClient,
): Promise<UpdateReadingStatusResult> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validProjectPaperId = assertValidUuidOrNotFound(projectPaperId, "Paper");
  const validExpectedGroupId =
    expectedGroupId !== undefined
      ? assertValidUuidOrNotFound(expectedGroupId, "Project")
      : undefined;
  const validUserId = assertValidUserId(userId);

  const parsed = updateReadingStatusSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Invalid reading status",
      formatZodErrors(parsed.error),
    );
  }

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

  const nextStatus = parsed.data.status;

  // RLS grants UPDATE (status) ONLY on reading_progress; avoid PostgREST .upsert()
  // which attempts to update PK/FK columns and fails with 42501.
  const { data: updated, error: updateError } = await db
    .from("reading_progress")
    .update({ status: nextStatus })
    .eq("project_paper_id", validProjectPaperId)
    .eq("user_id", validUserId)
    .select("project_paper_id, status, updated_at")
    .maybeSingle();

  if (updateError) {
    throw internalError("Failed to update reading progress");
  }

  if (updated) {
    return {
      projectPaperId: String(updated.project_paper_id),
      projectId: validProjectId,
      groupId: access.groupId,
      status: parseReadingStatus(updated.status),
      updatedAt: String(updated.updated_at),
    };
  }

  const { data: inserted, error: insertError } = await db
    .from("reading_progress")
    .insert({
      project_paper_id: validProjectPaperId,
      user_id: validUserId,
      status: nextStatus,
    })
    .select("project_paper_id, status, updated_at")
    .single();

  if (!insertError && inserted) {
    return {
      projectPaperId: String(inserted.project_paper_id),
      projectId: validProjectId,
      groupId: access.groupId,
      status: parseReadingStatus(inserted.status),
      updatedAt: String(inserted.updated_at),
    };
  }

  if (getPgErrorCode(insertError) === "23505") {
    const { data: retried, error: retryError } = await db
      .from("reading_progress")
      .update({ status: nextStatus })
      .eq("project_paper_id", validProjectPaperId)
      .eq("user_id", validUserId)
      .select("project_paper_id, status, updated_at")
      .single();

    if (retryError || !retried) {
      throw internalError("Failed to update reading progress");
    }

    return {
      projectPaperId: String(retried.project_paper_id),
      projectId: validProjectId,
      groupId: access.groupId,
      status: parseReadingStatus(retried.status),
      updatedAt: String(retried.updated_at),
    };
  }

  throw internalError("Failed to save reading progress");
}

export async function getProjectPaperDetail(
  projectId: string,
  projectPaperId: string,
  userId: string,
  expectedGroupId?: string,
  client?: PapersDbClient,
): Promise<ProjectPaperDetailDTO> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validProjectPaperId = assertValidUuidOrNotFound(projectPaperId, "Paper");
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

  const [projectRes, groupRes, ppRes, myReadingStatus, threadsRes] =
    await Promise.all([
      db
        .from("projects")
        .select("id, title, group_id")
        .eq("id", validProjectId)
        .eq("group_id", access.groupId)
        .maybeSingle(),
      db.from("groups").select("id, name").eq("id", access.groupId).maybeSingle(),
      db
        .from("project_papers")
        .select(PROJECT_PAPER_DETAIL_SELECT)
        .eq("id", validProjectPaperId)
        .eq("project_id", validProjectId)
        .maybeSingle(),
      getMyReadingStatus(validProjectPaperId, validUserId, db),
      db
        .from("discussion_threads")
        .select("id")
        .eq("project_paper_id", validProjectPaperId)
        .eq("project_id", validProjectId),
    ]);

  if (projectRes.error || groupRes.error || ppRes.error || threadsRes.error) {
    throw internalError("Failed to load project paper details");
  }

  if (!projectRes.data || !ppRes.data) {
    throw notFoundError("Paper not found in project");
  }

  const pp = asRecord(ppRes.data);
  const rawPaper = Array.isArray(pp.papers) ? pp.papers[0] : pp.papers;
  const paper = asRecord(rawPaper);

  const projectTitle =
    typeof projectRes.data.title === "string" ? projectRes.data.title : "";
  const groupName =
    typeof groupRes.data?.name === "string"
      ? groupRes.data.name
      : "Research Group";

  return {
    projectPaperId: String(pp.id),
    paperId: String(pp.paper_id ?? paper.id),
    projectId: String(pp.project_id),
    projectTitle,
    groupId: access.groupId,
    groupName,
    myRole: access.role,
    title: String(paper.title ?? ""),
    authors: extractAuthorNames(paper.authors, paper.authors_text),
    authorsSummary: formatAuthorsSummary(paper.authors, paper.authors_text),
    abstract: typeof paper.abstract === "string" ? paper.abstract : null,
    year: typeof paper.year === "number" ? paper.year : null,
    venue: typeof paper.venue === "string" ? paper.venue : null,
    doi: typeof paper.doi === "string" ? paper.doi : null,
    arxivId: typeof paper.arxiv_id === "string" ? paper.arxiv_id : null,
    canonicalUrl:
      typeof paper.canonical_url === "string" ? paper.canonical_url : null,
    keywords: extractStringArray(paper.keywords),
    visibilityScope: parseVisibilityScope(paper.visibility_scope),
    metadataSource: parseMetadataSource(paper.metadata_source),
    verificationState: parseVerificationState(paper.metadata_verification_state),
    localSummaryNote:
      typeof pp.local_summary_note === "string" ? pp.local_summary_note : null,
    localTags: extractStringArray(pp.local_tags),
    myReadingStatus,
    threadCount: Array.isArray(threadsRes.data) ? threadsRes.data.length : 0,
    addedAt: String(pp.created_at),
  };
}
