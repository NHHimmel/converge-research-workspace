import "server-only";

import {
  hasRequiredRole,
  requireGroupMember,
  requireProjectAccess,
  type DbClientLike,
} from "@/lib/authz/guards";
import {
  buildPageResult,
  decodeCursor,
  type PageResult,
} from "@/lib/db/cursor";
import {
  forbiddenError,
  internalError,
  notFoundError,
  validationError,
} from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  formatZodErrors,
  groupRoleSchema,
  projectStatusSchema,
  uuidSchema,
  type ProjectStatus,
} from "@/lib/validation/primitives";
import { activityEventTypeSchema } from "@/modules/groups/schemas";
import type {
  GroupActivityItem,
  PeerMemberProfile,
} from "@/modules/groups/types";
import {
  createNotificationsForEvent,
  type NotificationsDbClient,
} from "@/modules/notifications/service";
import {
  createProjectSchema,
  listGroupProjectsQuerySchema,
  listMyProjectsQuerySchema,
  updateProjectSchema,
  type CreateProjectInput,
  type ListGroupProjectsQuery,
  type ListMyProjectsQuery,
  type UpdateProjectInput,
} from "@/modules/projects/schemas";
import type {
  ProjectDetail,
  ProjectListItem,
  ProjectOverview,
} from "@/modules/projects/types";

export type ProjectsDbClient = ReturnType<typeof createAdminSupabaseClient>;

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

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

function asRecord(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

async function resolveUserClient(
  client?: ProjectsDbClient,
): Promise<ProjectsDbClient> {
  if (client) {
    return client;
  }
  return (await createServerSupabaseClient()) as unknown as ProjectsDbClient;
}

function resolveServiceClient(
  adminClient?: ProjectsDbClient,
  fallbackClient?: ProjectsDbClient,
): ProjectsDbClient {
  if (adminClient) {
    return adminClient;
  }
  if (fallbackClient) {
    return fallbackClient;
  }
  return createAdminSupabaseClient();
}

function parseProjectStatus(raw: unknown): ProjectStatus {
  const parsed = projectStatusSchema.safeParse(raw);
  return parsed.success ? parsed.data : "exploring";
}

async function hydrateProjectListCounts(
  db: ProjectsDbClient,
  rows: Record<string, unknown>[],
  groupNameMap: Map<string, string> | null,
): Promise<ProjectListItem[]> {
  if (rows.length === 0) {
    return [];
  }

  const projectIds = rows.map((row) => String(row.id));

  const [papersRes, threadsRes] = await Promise.all([
    db.from("project_papers").select("project_id").in("project_id", projectIds),
    db
      .from("discussion_threads")
      .select("project_id")
      .in("project_id", projectIds),
  ]);

  if (papersRes.error || threadsRes.error) {
    throw internalError("Failed to load project summary counts");
  }

  const paperCounts = new Map<string, number>();
  for (const row of papersRes.data ?? []) {
    const pid = asRecord(row).project_id;
    if (typeof pid === "string") {
      paperCounts.set(pid, (paperCounts.get(pid) ?? 0) + 1);
    }
  }

  const threadCounts = new Map<string, number>();
  for (const row of threadsRes.data ?? []) {
    const pid = asRecord(row).project_id;
    if (typeof pid === "string") {
      threadCounts.set(pid, (threadCounts.get(pid) ?? 0) + 1);
    }
  }

  return rows.map((row): ProjectListItem => {
    const id = String(row.id);
    const gid = String(row.group_id);
    return {
      id,
      groupId: gid,
      groupName: groupNameMap ? groupNameMap.get(gid) ?? null : null,
      createdByUserId: String(row.created_by_user_id),
      title: String(row.title),
      description: typeof row.description === "string" ? row.description : null,
      status: parseProjectStatus(row.status),
      paperCount: paperCounts.get(id) ?? 0,
      threadCount: threadCounts.get(id) ?? 0,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  });
}

function mapPeerProfiles(rawData: unknown): PeerMemberProfile[] {
  const rows = Array.isArray(rawData) ? rawData : [];
  return rows.map((raw) => {
    const row = asRecord(raw);
    const parsedRole = groupRoleSchema.safeParse(row.role);
    const interests = Array.isArray(row.research_interests)
      ? row.research_interests.filter((item): item is string => typeof item === "string")
      : [];

    return {
      userId: String(row.user_id),
      role: parsedRole.success ? parsedRole.data : "member",
      joinedAt: String(row.joined_at),
      displayName: String(row.display_name ?? ""),
      avatarUrl: typeof row.avatar_url === "string" ? row.avatar_url : null,
      shortBio: typeof row.short_bio === "string" ? row.short_bio : null,
      institution: typeof row.institution === "string" ? row.institution : null,
      academicLevel:
        typeof row.academic_level === "string" ? row.academic_level : null,
      researchInterests: interests,
    };
  });
}

export async function listGroupProjects(
  groupId: string,
  userId: string,
  query: ListGroupProjectsQuery | Record<string, unknown> = {},
  client?: ProjectsDbClient,
): Promise<PageResult<ProjectListItem>> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validUserId = assertValidUserId(userId);
  const parsedQuery = listGroupProjectsQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw validationError(
      "Invalid project query parameters",
      formatZodErrors(parsedQuery.error),
    );
  }

  const { cursor, limit, status } = parsedQuery.data;
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  await requireGroupMember(validGroupId, validUserId, {
    client: db as unknown as DbClientLike,
  });

  let projectQuery = db
    .from("projects")
    .select(
      "id, group_id, created_by_user_id, title, description, status, created_at, updated_at",
    )
    .eq("group_id", validGroupId)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (status) {
    projectQuery = projectQuery.eq("status", status);
  }
  if (decodedCursor) {
    projectQuery = projectQuery.or(buildKeysetFilter("updated_at", decodedCursor));
  }

  const { data: rows, error } = await projectQuery;
  if (error) {
    throw internalError("Failed to list group projects");
  }

  const rawList = (rows ?? []).map((r) => asRecord(r));
  const page = buildPageResult(rawList, limit, (item) => ({
    sortVal: String(item.updated_at),
    id: String(item.id),
  }));

  const items = await hydrateProjectListCounts(db, page.items, null);
  return {
    items,
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

export async function listMyProjects(
  userId: string,
  query: ListMyProjectsQuery | Record<string, unknown> = {},
  client?: ProjectsDbClient,
): Promise<PageResult<ProjectListItem>> {
  const validUserId = assertValidUserId(userId);
  const parsedQuery = listMyProjectsQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw validationError(
      "Invalid project query parameters",
      formatZodErrors(parsedQuery.error),
    );
  }

  const { cursor, limit, groupId, status } = parsedQuery.data;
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

  const targetGroupIds = groupId
    ? activeGroupIds.filter((id) => id === groupId)
    : activeGroupIds;

  if (targetGroupIds.length === 0) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
    };
  }

  let projectQuery = db
    .from("projects")
    .select(
      "id, group_id, created_by_user_id, title, description, status, created_at, updated_at",
    )
    .in("group_id", targetGroupIds)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (status) {
    projectQuery = projectQuery.eq("status", status);
  }
  if (decodedCursor) {
    projectQuery = projectQuery.or(buildKeysetFilter("updated_at", decodedCursor));
  }

  const { data: rows, error } = await projectQuery;
  if (error) {
    throw internalError("Failed to list user projects");
  }

  const rawList = (rows ?? []).map((r) => asRecord(r));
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

  const pageGroupIds = Array.from(
    new Set(page.items.map((row) => String(row.group_id))),
  );
  const { data: groupsData, error: groupsErr } = await db
    .from("groups")
    .select("id, name")
    .in("id", pageGroupIds);

  if (groupsErr) {
    throw internalError("Failed to load group names");
  }

  const groupNameMap = new Map<string, string>();
  for (const row of groupsData ?? []) {
    const rec = asRecord(row);
    if (typeof rec.id === "string" && typeof rec.name === "string") {
      groupNameMap.set(rec.id, rec.name);
    }
  }

  const items = await hydrateProjectListCounts(db, page.items, groupNameMap);
  return {
    items,
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

export async function getProjectOverview(
  projectId: string,
  userId: string,
  expectedGroupId: string,
  client?: ProjectsDbClient,
): Promise<ProjectOverview> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validExpectedGroupId = assertValidUuidOrNotFound(
    expectedGroupId,
    "Project",
  );
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const [
    projectRes,
    groupRes,
    activityRes,
    peersRes,
    paperCountRes,
    threadCountRes,
  ] = await Promise.all([
    db
      .from("projects")
      .select(
        "id, group_id, created_by_user_id, title, description, research_objectives, status, created_at, updated_at",
      )
      .eq("id", validProjectId)
      .eq("group_id", access.groupId)
      .maybeSingle(),
    db.from("groups").select("id, name").eq("id", access.groupId).maybeSingle(),
    db
      .from("activity_events")
      .select(
        "id, group_id, project_id, actor_user_id, event_type, entity_type, entity_id, metadata, created_at",
      )
      .eq("project_id", validProjectId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(20),
    db.rpc("list_group_peer_profiles", { p_group_id: access.groupId }),
    db
      .from("project_papers")
      .select("id", { count: "exact", head: true })
      .eq("project_id", validProjectId),
    db
      .from("discussion_threads")
      .select("id", { count: "exact", head: true })
      .eq("project_id", validProjectId),
  ]);

  if (projectRes.error) {
    throw internalError("Failed to load project");
  }
  if (!projectRes.data) {
    throw notFoundError("Project not found");
  }

  const peerProfiles = peersRes.error ? [] : mapPeerProfiles(peersRes.data);
  const actorNameMap = new Map<string, string>();
  for (const member of peerProfiles) {
    actorNameMap.set(member.userId, member.displayName);
  }

  const groupName =
    typeof groupRes.data?.name === "string"
      ? groupRes.data.name
      : "Research Group";

  const recentActivity: GroupActivityItem[] = (activityRes.data ?? []).map(
    (row) => {
      const parsedEventType = activityEventTypeSchema.safeParse(row.event_type);
      const actorUserId =
        typeof row.actor_user_id === "string" ? row.actor_user_id : null;
      return {
        id: String(row.id),
        groupId: String(row.group_id),
        groupName,
        projectId: typeof row.project_id === "string" ? row.project_id : null,
        actorUserId,
        actorDisplayName: actorUserId
          ? actorNameMap.get(actorUserId) ?? "Former member"
          : "System",
        eventType: parsedEventType.success
          ? parsedEventType.data
          : "project_updated",
        entityType: String(row.entity_type),
        entityId: String(row.entity_id),
        metadata: asRecord(row.metadata),
        createdAt: String(row.created_at),
      };
    },
  );

  return {
    project: {
      id: String(projectRes.data.id),
      groupId: String(projectRes.data.group_id),
      groupName,
      createdByUserId: String(projectRes.data.created_by_user_id),
      title: String(projectRes.data.title),
      description:
        typeof projectRes.data.description === "string"
          ? projectRes.data.description
          : null,
      researchObjectives:
        typeof projectRes.data.research_objectives === "string"
          ? projectRes.data.research_objectives
          : null,
      status: parseProjectStatus(projectRes.data.status),
      createdAt: String(projectRes.data.created_at),
      updatedAt: String(projectRes.data.updated_at),
    },
    myRole: access.role,
    paperCount: paperCountRes.count ?? 0,
    threadCount: threadCountRes.count ?? 0,
    recentActivity,
    membersPreview: peerProfiles.slice(0, 12),
  };
}

export async function createProject(
  groupId: string,
  userId: string,
  input: CreateProjectInput,
  client?: ProjectsDbClient,
  adminClient?: ProjectsDbClient,
): Promise<ProjectDetail> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validUserId = assertValidUserId(userId);
  const parsed = createProjectSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError("Invalid project details", formatZodErrors(parsed.error));
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  await requireGroupMember(validGroupId, validUserId, {
    client: db as unknown as DbClientLike,
  });

  const { data: created, error } = await db
    .from("projects")
    .insert({
      group_id: validGroupId,
      created_by_user_id: validUserId,
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      research_objectives: parsed.data.researchObjectives ?? null,
      status: parsed.data.status,
    })
    .select(
      "id, group_id, created_by_user_id, title, description, research_objectives, status, created_at, updated_at",
    )
    .single();

  if (error || !created) {
    throw internalError("Failed to create project");
  }

  const { data: activityEvent, error: activityError } = await serviceClient
    .from("activity_events")
    .insert({
      group_id: validGroupId,
      project_id: String(created.id),
      actor_user_id: validUserId,
      event_type: "project_updated",
      entity_type: "project",
      entity_id: String(created.id),
      metadata: {
        verb: "created",
        title: String(created.title),
      },
    })
    .select("id")
    .maybeSingle();

  if (activityError) {
    logger.warn("Failed to record project creation activity", {
      groupId: validGroupId,
      projectId: String(created.id),
    });
  } else if (activityEvent && typeof activityEvent.id === "string") {
    await createNotificationsForEvent({
      groupId: validGroupId,
      activityEventId: activityEvent.id,
      actorUserId: validUserId,
      adminClient: serviceClient as unknown as NotificationsDbClient,
    });
  }

  const { data: groupRow } = await db
    .from("groups")
    .select("name")
    .eq("id", validGroupId)
    .maybeSingle();

  return {
    id: String(created.id),
    groupId: String(created.group_id),
    groupName:
      typeof groupRow?.name === "string" ? groupRow.name : "Research Group",
    createdByUserId: String(created.created_by_user_id),
    title: String(created.title),
    description:
      typeof created.description === "string" ? created.description : null,
    researchObjectives:
      typeof created.research_objectives === "string"
        ? created.research_objectives
        : null,
    status: parseProjectStatus(created.status),
    createdAt: String(created.created_at),
    updatedAt: String(created.updated_at),
  };
}

export async function updateProject(
  projectId: string,
  userId: string,
  expectedGroupId: string,
  input: UpdateProjectInput,
  client?: ProjectsDbClient,
  adminClient?: ProjectsDbClient,
): Promise<ProjectDetail> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validExpectedGroupId = assertValidUuidOrNotFound(
    expectedGroupId,
    "Project",
  );
  const validUserId = assertValidUserId(userId);
  const parsed = updateProjectSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError("Invalid project details", formatZodErrors(parsed.error));
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const updatePayload: {
    title: string;
    status: ProjectStatus;
    description?: string | null;
    research_objectives?: string | null;
  } = {
    title: parsed.data.title,
    status: parsed.data.status,
  };
  if (parsed.data.description !== undefined) {
    updatePayload.description = parsed.data.description;
  }
  if (parsed.data.researchObjectives !== undefined) {
    updatePayload.research_objectives = parsed.data.researchObjectives;
  }

  const { data: updated, error } = await db
    .from("projects")
    .update(updatePayload)
    .eq("id", validProjectId)
    .eq("group_id", access.groupId)
    .select(
      "id, group_id, created_by_user_id, title, description, research_objectives, status, created_at, updated_at",
    )
    .maybeSingle();

  if (error) {
    throw internalError("Failed to update project");
  }
  if (!updated) {
    throw notFoundError("Project not found");
  }

  const { error: activityError } = await serviceClient
    .from("activity_events")
    .insert({
      group_id: access.groupId,
      project_id: validProjectId,
      actor_user_id: validUserId,
      event_type: "project_updated",
      entity_type: "project",
      entity_id: validProjectId,
      metadata: {
        verb: "updated",
        title: String(updated.title),
      },
    });

  if (activityError) {
    logger.warn("Failed to record project update activity", {
      groupId: access.groupId,
      projectId: validProjectId,
    });
  }

  const { data: groupRow } = await db
    .from("groups")
    .select("name")
    .eq("id", access.groupId)
    .maybeSingle();

  return {
    id: String(updated.id),
    groupId: String(updated.group_id),
    groupName:
      typeof groupRow?.name === "string" ? groupRow.name : "Research Group",
    createdByUserId: String(updated.created_by_user_id),
    title: String(updated.title),
    description:
      typeof updated.description === "string" ? updated.description : null,
    researchObjectives:
      typeof updated.research_objectives === "string"
        ? updated.research_objectives
        : null,
    status: parseProjectStatus(updated.status),
    createdAt: String(updated.created_at),
    updatedAt: String(updated.updated_at),
  };
}

export async function deleteProject(
  projectId: string,
  userId: string,
  expectedGroupId: string,
  client?: ProjectsDbClient,
  adminClient?: ProjectsDbClient,
): Promise<{ deleted: true; projectId: string; groupId: string }> {
  const validProjectId = assertValidUuidOrNotFound(projectId, "Project");
  const validExpectedGroupId = assertValidUuidOrNotFound(
    expectedGroupId,
    "Project",
  );
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  const access = await requireProjectAccess(validProjectId, validUserId, {
    expectedGroupId: validExpectedGroupId,
    client: db as unknown as DbClientLike,
  });

  const { data: project, error: fetchError } = await db
    .from("projects")
    .select("id, group_id, created_by_user_id, title")
    .eq("id", validProjectId)
    .eq("group_id", access.groupId)
    .maybeSingle();

  if (fetchError) {
    throw internalError("Failed to look up project");
  }
  if (!project) {
    throw notFoundError("Project not found");
  }

  if (!hasRequiredRole(access.role, "admin")) {
    if (String(project.created_by_user_id) !== validUserId) {
      throw forbiddenError(
        "Only the project creator or a group admin can delete this project",
      );
    }

    const [papersRes, threadsRes] = await Promise.all([
      db
        .from("project_papers")
        .select("id", { count: "exact", head: true })
        .eq("project_id", validProjectId),
      db
        .from("discussion_threads")
        .select("id", { count: "exact", head: true })
        .eq("project_id", validProjectId),
    ]);

    if (papersRes.error || threadsRes.error) {
      throw internalError("Failed to verify project emptiness");
    }

    if ((papersRes.count ?? 0) > 0 || (threadsRes.count ?? 0) > 0) {
      throw forbiddenError(
        "Members can only delete empty projects with no papers or discussion threads",
      );
    }
  }

  const { data: deleted, error: deleteError } = await db
    .from("projects")
    .delete()
    .eq("id", validProjectId)
    .eq("group_id", access.groupId)
    .select("id")
    .maybeSingle();

  if (deleteError) {
    throw internalError("Failed to delete project");
  }
  if (!deleted) {
    throw notFoundError("Project not found");
  }

  const { error: auditError } = await serviceClient.from("audit_logs").insert({
    group_id: access.groupId,
    actor_user_id: validUserId,
    target_user_id: null,
    action: "project_deleted",
    details: {
      project_id: validProjectId,
      title: String(project.title),
    },
  });

  if (auditError) {
    logger.warn("Failed to write audit_logs for project deletion", {
      groupId: access.groupId,
      projectId: validProjectId,
    });
  }

  return {
    deleted: true,
    projectId: validProjectId,
    groupId: access.groupId,
  };
}
