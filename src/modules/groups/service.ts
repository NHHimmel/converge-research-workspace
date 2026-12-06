import "server-only";

import {
  canManageTargetRole,
  hasRequiredRole,
  requireGroupMember,
  type DbClientLike,
  type SessionContext,
} from "@/lib/authz/guards";
import {
  generateInvitationToken,
  hashInvitationToken,
} from "@/lib/authz/tokens";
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
import {
  enforceRateLimit,
  RATE_LIMIT_PRESETS,
  type RateLimitRpcExecutor,
} from "@/lib/rate-limit/postgres";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  formatZodErrors,
  groupRoleSchema,
  paginationQuerySchema,
  uuidSchema,
  type GroupRole,
  type PaginationQuery,
} from "@/lib/validation/primitives";
import {
  activityEventTypeSchema,
  createGroupSchema,
  createInviteSchema,
  invitationStatusSchema,
  inviteRoleSchema,
  removeMemberSchema,
  transferOwnershipSchema,
  updateGroupSchema,
  updateMemberRoleSchema,
  type CreateGroupInput,
  type CreateInviteInput,
  type RemoveMemberInput,
  type TransferOwnershipInput,
  type UpdateGroupInput,
  type UpdateMemberRoleInput,
} from "@/modules/groups/schemas";
import {
  createNotificationsForEvent,
  type NotificationsDbClient,
} from "@/modules/notifications/service";
import type {
  AuditLogItem,
  CreateInvitationResult,
  GroupActivityItem,
  GroupDetail,
  GroupListItem,
  InvitationAcceptanceResult,
  InvitationDeclineResult,
  InvitationPreview,
  PeerMemberProfile,
  PendingInvitationItem,
  UserPendingInviteItem,
} from "@/modules/groups/types";

export type GroupsDbClient = ReturnType<typeof createAdminSupabaseClient>;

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

function parsePaginationInput(
  query: Partial<PaginationQuery> | Record<string, unknown> = {},
): PaginationQuery {
  const parsed = paginationQuerySchema.safeParse(query);
  if (!parsed.success) {
    throw validationError("Invalid pagination parameters", formatZodErrors(parsed.error));
  }
  return parsed.data;
}

function parseIsoCursor(cursor: string | undefined): { sortVal: string; id: string } | null {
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

function buildKeysetFilter(column: string, cursor: { sortVal: string; id: string }): string {
  return `${column}.lt."${cursor.sortVal}",and(${column}.eq."${cursor.sortVal}",id.lt."${cursor.id}")`;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

async function resolveUserClient(client?: GroupsDbClient): Promise<GroupsDbClient> {
  if (client) {
    return client;
  }
  return (await createServerSupabaseClient()) as unknown as GroupsDbClient;
}

function resolveServiceClient(
  adminClient?: GroupsDbClient,
  fallbackClient?: GroupsDbClient,
): GroupsDbClient {
  if (adminClient) {
    return adminClient;
  }
  if (fallbackClient) {
    return fallbackClient;
  }
  return createAdminSupabaseClient();
}

async function writeAuditLog(
  serviceClient: GroupsDbClient,
  entry: {
    groupId: string | null;
    actorUserId: string | null;
    targetUserId?: string | null;
    action: string;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await serviceClient.from("audit_logs").insert({
    group_id: entry.groupId,
    actor_user_id: entry.actorUserId,
    target_user_id: entry.targetUserId ?? null,
    action: entry.action,
    details: entry.details ?? {},
  });

  if (error) {
    logger.warn("Failed to write audit_logs entry", {
      action: entry.action,
      groupId: entry.groupId,
    });
  }
}

async function fetchPeerDisplayNameMap(
  client: GroupsDbClient,
  groupId: string,
): Promise<Map<string, string>> {
  const { data, error } = await client.rpc("list_group_peer_profiles", {
    p_group_id: groupId,
  });

  const map = new Map<string, string>();
  if (error || !Array.isArray(data)) {
    return map;
  }

  for (const row of data) {
    const rec = asRecord(row);
    if (typeof rec.user_id === "string" && typeof rec.display_name === "string") {
      map.set(rec.user_id, rec.display_name);
    }
  }
  return map;
}

export async function listMyGroups(
  userId: string,
  query: Partial<PaginationQuery> | Record<string, unknown> = {},
  client?: GroupsDbClient,
): Promise<PageResult<GroupListItem>> {
  const validUserId = assertValidUserId(userId);
  const { cursor, limit } = parsePaginationInput(query);
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  let groupQuery = db
    .from("groups")
    .select(
      "id, name, description, created_at, updated_at, group_members!inner(role, user_id)",
    )
    .eq("group_members.user_id", validUserId)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (decodedCursor) {
    groupQuery = groupQuery.or(buildKeysetFilter("updated_at", decodedCursor));
  }

  const { data: rows, error } = await groupQuery;
  if (error) {
    throw internalError("Failed to list research groups");
  }

  const normalizedRows = (rows ?? []).map((row) => {
    const rec = asRecord(row);
    const membershipRaw = rec.group_members;
    const membershipObj = Array.isArray(membershipRaw)
      ? asRecord(membershipRaw[0])
      : asRecord(membershipRaw);
    const parsedRole = groupRoleSchema.safeParse(membershipObj.role);
    const role: GroupRole = parsedRole.success ? parsedRole.data : "member";

    return {
      id: String(rec.id),
      name: String(rec.name ?? ""),
      description: typeof rec.description === "string" ? rec.description : null,
      role,
      createdAt: String(rec.created_at),
      updatedAt: String(rec.updated_at),
    };
  });

  const page = buildPageResult(normalizedRows, limit, (item) => ({
    sortVal: item.updatedAt,
    id: item.id,
  }));

  if (page.items.length === 0) {
    return {
      items: [],
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  }

  const groupIds = page.items.map((g) => g.id);

  const [membersResult, projectsResult] = await Promise.all([
    db.from("group_members").select("group_id").in("group_id", groupIds),
    db.from("projects").select("group_id").in("group_id", groupIds),
  ]);

  if (membersResult.error || projectsResult.error) {
    throw internalError("Failed to load group summary counts");
  }

  const memberCounts = new Map<string, number>();
  for (const row of membersResult.data ?? []) {
    const gid = asRecord(row).group_id;
    if (typeof gid === "string") {
      memberCounts.set(gid, (memberCounts.get(gid) ?? 0) + 1);
    }
  }

  const projectCounts = new Map<string, number>();
  for (const row of projectsResult.data ?? []) {
    const gid = asRecord(row).group_id;
    if (typeof gid === "string") {
      projectCounts.set(gid, (projectCounts.get(gid) ?? 0) + 1);
    }
  }

  return {
    items: page.items.map((g) => ({
      ...g,
      memberCount: memberCounts.get(g.id) ?? 0,
      projectCount: projectCounts.get(g.id) ?? 0,
    })),
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

export async function getGroupWorkspace(
  groupId: string,
  userId: string,
  client?: GroupsDbClient,
): Promise<GroupDetail> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);

  const membership = await requireGroupMember(validGroupId, validUserId, {
    client: db as unknown as DbClientLike,
  });

  const { data: group, error } = await db
    .from("groups")
    .select("id, name, description, owner_id, created_at, updated_at")
    .eq("id", validGroupId)
    .maybeSingle();

  if (error) {
    throw internalError("Failed to load group workspace");
  }
  if (!group) {
    throw notFoundError("Group not found");
  }

  return {
    id: String(group.id),
    name: String(group.name),
    description: typeof group.description === "string" ? group.description : null,
    ownerId: String(group.owner_id),
    myRole: membership.role,
    createdAt: String(group.created_at),
    updatedAt: String(group.updated_at),
  };
}

export async function listGroupMembers(
  groupId: string,
  userId: string,
  client?: GroupsDbClient,
): Promise<PeerMemberProfile[]> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);

  await requireGroupMember(validGroupId, validUserId, {
    client: db as unknown as DbClientLike,
  });

  const { data, error } = await db.rpc("list_group_peer_profiles", {
    p_group_id: validGroupId,
  });

  if (error) {
    throw internalError("Failed to load group members");
  }

  const rows = Array.isArray(data) ? data : [];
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

export async function listGroupInvitations(
  groupId: string,
  userId: string,
  client?: GroupsDbClient,
): Promise<PendingInvitationItem[]> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);

  await requireGroupMember(validGroupId, validUserId, {
    minRole: "admin",
    client: db as unknown as DbClientLike,
  });

  const { data, error } = await db
    .from("group_invitations")
    .select(
      "id, group_id, invited_by_user_id, invited_email, role, status, expires_at, created_at",
    )
    .eq("group_id", validGroupId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    throw internalError("Failed to load group invitations");
  }

  return (data ?? []).map((row) => {
    const parsedRole = inviteRoleSchema.safeParse(row.role);
    const parsedStatus = invitationStatusSchema.safeParse(row.status);
    return {
      id: String(row.id),
      groupId: String(row.group_id),
      invitedByUserId: String(row.invited_by_user_id),
      invitedEmail: typeof row.invited_email === "string" ? row.invited_email : null,
      role: parsedRole.success ? parsedRole.data : "member",
      status: parsedStatus.success ? parsedStatus.data : "pending",
      expiresAt: String(row.expires_at),
      createdAt: String(row.created_at),
    };
  });
}

export async function listGroupActivity(
  groupId: string,
  userId: string,
  query: Partial<PaginationQuery> | Record<string, unknown> = {},
  client?: GroupsDbClient,
): Promise<PageResult<GroupActivityItem>> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validUserId = assertValidUserId(userId);
  const { cursor, limit } = parsePaginationInput(query);
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  await requireGroupMember(validGroupId, validUserId, {
    client: db as unknown as DbClientLike,
  });

  let activityQuery = db
    .from("activity_events")
    .select(
      "id, group_id, project_id, actor_user_id, event_type, entity_type, entity_id, metadata, created_at",
    )
    .eq("group_id", validGroupId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (decodedCursor) {
    activityQuery = activityQuery.or(buildKeysetFilter("created_at", decodedCursor));
  }

  const [{ data: rows, error }, actorNames] = await Promise.all([
    activityQuery,
    fetchPeerDisplayNameMap(db, validGroupId),
  ]);

  if (error) {
    throw internalError("Failed to load group activity");
  }

  const mapped = (rows ?? []).map((row): GroupActivityItem => {
    const parsedEventType = activityEventTypeSchema.safeParse(row.event_type);
    const actorUserId =
      typeof row.actor_user_id === "string" ? row.actor_user_id : null;
    const actorDisplayName = actorUserId
      ? actorNames.get(actorUserId) ?? "Former member"
      : "System";

    return {
      id: String(row.id),
      groupId: String(row.group_id),
      groupName: null,
      projectId: typeof row.project_id === "string" ? row.project_id : null,
      actorUserId,
      actorDisplayName,
      eventType: parsedEventType.success ? parsedEventType.data : "project_updated",
      entityType: String(row.entity_type),
      entityId: String(row.entity_id),
      metadata: asRecord(row.metadata),
      createdAt: String(row.created_at),
    };
  });

  return buildPageResult(mapped, limit, (item) => ({
    sortVal: item.createdAt,
    id: item.id,
  }));
}

export async function listRecentActivityForUser(
  userId: string,
  limit = 20,
  client?: GroupsDbClient,
): Promise<GroupActivityItem[]> {
  const validUserId = assertValidUserId(userId);
  const safeLimit = Number.isFinite(limit)
    ? Math.min(Math.max(1, Math.floor(limit)), 50)
    : 20;
  const db = await resolveUserClient(client);

  const { data: memberships, error: memError } = await db
    .from("group_members")
    .select("group_id")
    .eq("user_id", validUserId);

  if (memError) {
    throw internalError("Failed to resolve user group memberships");
  }

  const groupIds = Array.from(
    new Set(
      (memberships ?? [])
        .map((row) => asRecord(row).group_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  );

  if (groupIds.length === 0) {
    return [];
  }

  const { data: events, error: eventsError } = await db
    .from("activity_events")
    .select(
      "id, group_id, project_id, actor_user_id, event_type, entity_type, entity_id, metadata, created_at",
    )
    .in("group_id", groupIds)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(safeLimit);

  if (eventsError) {
    throw internalError("Failed to load recent activity");
  }

  const eventRows = events ?? [];
  if (eventRows.length === 0) {
    return [];
  }

  const activeEventGroupIds = Array.from(
    new Set(
      eventRows
        .map((row) => asRecord(row).group_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  );

  const [groupsResult, ...peerMaps] = await Promise.all([
    db.from("groups").select("id, name").in("id", activeEventGroupIds),
    ...activeEventGroupIds.map(async (gid) => ({
      groupId: gid,
      names: await fetchPeerDisplayNameMap(db, gid),
    })),
  ]);

  const groupNameMap = new Map<string, string>();
  for (const row of groupsResult.data ?? []) {
    const rec = asRecord(row);
    if (typeof rec.id === "string" && typeof rec.name === "string") {
      groupNameMap.set(rec.id, rec.name);
    }
  }

  const actorMapByGroup = new Map<string, Map<string, string>>();
  for (const entry of peerMaps) {
    actorMapByGroup.set(entry.groupId, entry.names);
  }

  return eventRows.map((row): GroupActivityItem => {
    const parsedEventType = activityEventTypeSchema.safeParse(row.event_type);
    const gid = String(row.group_id);
    const actorUserId =
      typeof row.actor_user_id === "string" ? row.actor_user_id : null;
    const groupActors = actorMapByGroup.get(gid);
    const actorDisplayName = actorUserId
      ? groupActors?.get(actorUserId) ?? "Former member"
      : "System";

    return {
      id: String(row.id),
      groupId: gid,
      groupName: groupNameMap.get(gid) ?? null,
      projectId: typeof row.project_id === "string" ? row.project_id : null,
      actorUserId,
      actorDisplayName,
      eventType: parsedEventType.success ? parsedEventType.data : "project_updated",
      entityType: String(row.entity_type),
      entityId: String(row.entity_id),
      metadata: asRecord(row.metadata),
      createdAt: String(row.created_at),
    };
  });
}

export async function listGroupAuditLogs(
  groupId: string,
  userId: string,
  query: Partial<PaginationQuery> | Record<string, unknown> = {},
  client?: GroupsDbClient,
): Promise<PageResult<AuditLogItem>> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validUserId = assertValidUserId(userId);
  const { cursor, limit } = parsePaginationInput(query);
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  await requireGroupMember(validGroupId, validUserId, {
    minRole: "admin",
    client: db as unknown as DbClientLike,
  });

  let auditQuery = db
    .from("audit_logs")
    .select(
      "id, group_id, actor_user_id, target_user_id, action, details, created_at",
    )
    .eq("group_id", validGroupId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (decodedCursor) {
    auditQuery = auditQuery.or(buildKeysetFilter("created_at", decodedCursor));
  }

  const [{ data: rows, error }, peerNames] = await Promise.all([
    auditQuery,
    fetchPeerDisplayNameMap(db, validGroupId),
  ]);

  if (error) {
    throw internalError("Failed to load group audit logs");
  }

  const mapped = (rows ?? []).map((row): AuditLogItem => {
    const actorUserId =
      typeof row.actor_user_id === "string" ? row.actor_user_id : null;
    const targetUserId =
      typeof row.target_user_id === "string" ? row.target_user_id : null;

    return {
      id: String(row.id),
      groupId: typeof row.group_id === "string" ? row.group_id : null,
      actorUserId,
      actorDisplayName: actorUserId ? peerNames.get(actorUserId) ?? null : null,
      targetUserId,
      targetDisplayName: targetUserId ? peerNames.get(targetUserId) ?? null : null,
      action: String(row.action),
      details: asRecord(row.details),
      createdAt: String(row.created_at),
    };
  });

  return buildPageResult(mapped, limit, (item) => ({
    sortVal: item.createdAt,
    id: item.id,
  }));
}

export async function listPendingInvitesForVerifiedUser(
  userId: string,
  email: string | null | undefined,
  emailVerifiedAt: string | null | undefined,
  adminClient?: GroupsDbClient,
): Promise<UserPendingInviteItem[]> {
  if (!emailVerifiedAt || !email || email.trim().length === 0) {
    return [];
  }

  const validUserId = assertValidUserId(userId);
  const normalizedEmail = email.trim().toLowerCase();
  const admin = resolveServiceClient(adminClient);
  const nowIso = new Date().toISOString();

  const { data: invites, error } = await admin
    .from("group_invitations")
    .select(
      "id, group_id, invited_by_user_id, invited_email, role, expires_at, created_at",
    )
    .eq("status", "pending")
    .gt("expires_at", nowIso)
    .ilike("invited_email", escapeLikePattern(normalizedEmail))
    .order("created_at", { ascending: false })
    .limit(25);

  if (error) {
    throw internalError("Failed to load pending invitations");
  }

  const matchedInvites = (invites ?? []).filter(
    (inv) =>
      typeof inv.invited_email === "string" &&
      inv.invited_email.trim().toLowerCase() === normalizedEmail,
  );

  if (matchedInvites.length === 0) {
    return [];
  }

  const { data: memberships, error: memError } = await admin
    .from("group_members")
    .select("group_id")
    .eq("user_id", validUserId);

  if (memError) {
    throw internalError("Failed to verify group memberships");
  }

  const activeGroupIds = new Set(
    (memberships ?? [])
      .map((row) => asRecord(row).group_id)
      .filter((id): id is string => typeof id === "string"),
  );

  const visibleInvites = matchedInvites.filter(
    (inv) => !activeGroupIds.has(String(inv.group_id)),
  );

  if (visibleInvites.length === 0) {
    return [];
  }

  const groupIds = Array.from(new Set(visibleInvites.map((i) => String(i.group_id))));
  const inviterIds = Array.from(
    new Set(visibleInvites.map((i) => String(i.invited_by_user_id))),
  );

  const [groupsRes, usersRes] = await Promise.all([
    admin.from("groups").select("id, name").in("id", groupIds),
    admin.from("users").select("id, display_name").in("id", inviterIds),
  ]);

  const groupNames = new Map<string, string>();
  for (const g of groupsRes.data ?? []) {
    const rec = asRecord(g);
    if (typeof rec.id === "string" && typeof rec.name === "string") {
      groupNameMapSet(groupNames, rec.id, rec.name);
    }
  }

  const inviterNames = new Map<string, string>();
  for (const u of usersRes.data ?? []) {
    const rec = asRecord(u);
    if (typeof rec.id === "string" && typeof rec.display_name === "string") {
      inviterNames.set(rec.id, rec.display_name);
    }
  }

  return visibleInvites.map((inv) => {
    const parsedRole = inviteRoleSchema.safeParse(inv.role);
    return {
      id: String(inv.id),
      groupId: String(inv.group_id),
      groupName: groupNames.get(String(inv.group_id)) ?? "Research Group",
      inviterDisplayName:
        inviterNames.get(String(inv.invited_by_user_id)) ?? "Group member",
      role: parsedRole.success ? parsedRole.data : "member",
      expiresAt: String(inv.expires_at),
      createdAt: String(inv.created_at),
    };
  });
}

function groupNameMapSet(map: Map<string, string>, id: string, name: string): void {
  map.set(id, name);
}

export async function previewInvitationByToken(
  rawToken: string,
  adminClient?: GroupsDbClient,
): Promise<InvitationPreview> {
  const tokenHash = hashInvitationToken(rawToken);
  const admin = resolveServiceClient(adminClient);

  const { data: invite, error } = await admin
    .from("group_invitations")
    .select(
      "id, group_id, invited_by_user_id, invited_email, role, status, expires_at",
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    throw internalError("Failed to look up invitation");
  }
  if (!invite) {
    throw notFoundError("Invitation not found");
  }

  const [groupRes, inviterRes] = await Promise.all([
    admin.from("groups").select("name").eq("id", String(invite.group_id)).maybeSingle(),
    admin
      .from("users")
      .select("display_name")
      .eq("id", String(invite.invited_by_user_id))
      .maybeSingle(),
  ]);

  const parsedRole = inviteRoleSchema.safeParse(invite.role);
  const parsedStatus = invitationStatusSchema.safeParse(invite.status);
  const status = parsedStatus.success ? parsedStatus.data : "expired";
  const expiresAt = String(invite.expires_at);
  const expiresMs = Date.parse(expiresAt);
  const isExpired =
    status === "expired" || !Number.isFinite(expiresMs) || expiresMs <= Date.now();

  return {
    id: String(invite.id),
    groupName:
      typeof groupRes.data?.name === "string" ? groupRes.data.name : "Research Group",
    inviterDisplayName:
      typeof inviterRes.data?.display_name === "string"
        ? inviterRes.data.display_name
        : "Group admin",
    role: parsedRole.success ? parsedRole.data : "member",
    expiresAt,
    isEmailBound: invite.invited_email !== null && invite.invited_email !== undefined,
    status,
    isExpired,
  };
}

export async function createGroup(
  userId: string,
  input: CreateGroupInput,
  client?: GroupsDbClient,
  adminClient?: GroupsDbClient,
): Promise<GroupDetail> {
  const validUserId = assertValidUserId(userId);
  const parsed = createGroupSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError("Invalid group details", formatZodErrors(parsed.error));
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);
  const groupId = globalThis.crypto.randomUUID();

  const { error: groupInsertError } = await db.from("groups").insert({
    id: groupId,
    name: parsed.data.name,
    description: parsed.data.description ?? null,
    owner_id: validUserId,
  });

  if (groupInsertError) {
    throw internalError("Failed to create group");
  }

  const { error: memberInsertError } = await db.from("group_members").insert({
    group_id: groupId,
    user_id: validUserId,
    role: "owner",
  });

  if (memberInsertError) {
    await serviceClient.from("groups").delete().eq("id", groupId);
    throw internalError("Failed to initialize group ownership");
  }

  const { data: created, error: selectError } = await db
    .from("groups")
    .select("id, name, description, owner_id, created_at, updated_at")
    .eq("id", groupId)
    .maybeSingle();

  if (selectError || !created) {
    throw internalError("Failed to load created group");
  }

  await writeAuditLog(serviceClient, {
    groupId,
    actorUserId: validUserId,
    action: "group_created",
    details: { name: parsed.data.name },
  });

  return {
    id: String(created.id),
    name: String(created.name),
    description: typeof created.description === "string" ? created.description : null,
    ownerId: String(created.owner_id),
    myRole: "owner",
    createdAt: String(created.created_at),
    updatedAt: String(created.updated_at),
  };
}

export async function updateGroup(
  groupId: string,
  userId: string,
  input: UpdateGroupInput,
  client?: GroupsDbClient,
  adminClient?: GroupsDbClient,
): Promise<GroupDetail> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validUserId = assertValidUserId(userId);
  const parsed = updateGroupSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError("Invalid group details", formatZodErrors(parsed.error));
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);
  const membership = await requireGroupMember(validGroupId, validUserId, {
    minRole: "admin",
    client: db as unknown as DbClientLike,
  });

  const updatePayload: { name: string; description?: string | null } = {
    name: parsed.data.name,
  };
  if (parsed.data.description !== undefined) {
    updatePayload.description = parsed.data.description;
  }

  const { data: updated, error } = await db
    .from("groups")
    .update(updatePayload)
    .eq("id", validGroupId)
    .select("id, name, description, owner_id, created_at, updated_at")
    .maybeSingle();

  if (error) {
    throw internalError("Failed to update group");
  }
  if (!updated) {
    throw notFoundError("Group not found");
  }

  await writeAuditLog(serviceClient, {
    groupId: validGroupId,
    actorUserId: validUserId,
    action: "group_updated",
    details: { name: String(updated.name) },
  });

  return {
    id: String(updated.id),
    name: String(updated.name),
    description: typeof updated.description === "string" ? updated.description : null,
    ownerId: String(updated.owner_id),
    myRole: membership.role,
    createdAt: String(updated.created_at),
    updatedAt: String(updated.updated_at),
  };
}

export async function deleteGroup(
  groupId: string,
  userId: string,
  client?: GroupsDbClient,
  adminClient?: GroupsDbClient,
): Promise<{ deleted: true; groupId: string }> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  await requireGroupMember(validGroupId, validUserId, {
    minRole: "owner",
    client: db as unknown as DbClientLike,
  });

  const { data: deleted, error } = await db
    .from("groups")
    .delete()
    .eq("id", validGroupId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw internalError("Failed to delete group");
  }
  if (!deleted) {
    throw notFoundError("Group not found");
  }

  await writeAuditLog(serviceClient, {
    groupId: null,
    actorUserId: validUserId,
    action: "group_deleted",
    details: { deleted_group_id: validGroupId },
  });

  return { deleted: true, groupId: validGroupId };
}

export async function createGroupInvitation(
  groupId: string,
  userId: string,
  input: CreateInviteInput,
  client?: GroupsDbClient,
  adminClient?: GroupsDbClient,
): Promise<CreateInvitationResult> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validUserId = assertValidUserId(userId);
  const parsed = createInviteSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Invalid invitation parameters",
      formatZodErrors(parsed.error),
    );
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  await requireGroupMember(validGroupId, validUserId, {
    minRole: "admin",
    client: db as unknown as DbClientLike,
  });

  const { token: rawToken, tokenHash } = generateInvitationToken();
  const expiresAt = new Date(
    Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  const { data: inserted, error } = await db
    .from("group_invitations")
    .insert({
      group_id: validGroupId,
      invited_by_user_id: validUserId,
      invited_email: parsed.data.invitedEmail ?? null,
      role: parsed.data.role,
      token_hash: tokenHash,
      status: "pending",
      expires_at: expiresAt,
    })
    .select(
      "id, group_id, invited_by_user_id, invited_email, role, status, expires_at, created_at",
    )
    .single();

  if (error || !inserted) {
    throw internalError("Failed to create group invitation");
  }

  await writeAuditLog(serviceClient, {
    groupId: validGroupId,
    actorUserId: validUserId,
    action: "invite_created",
    details: {
      invitation_id: String(inserted.id),
      role: String(inserted.role),
      is_email_bound: inserted.invited_email !== null,
    },
  });

  const parsedRole = inviteRoleSchema.safeParse(inserted.role);
  const parsedStatus = invitationStatusSchema.safeParse(inserted.status);

  return {
    invitation: {
      id: String(inserted.id),
      groupId: String(inserted.group_id),
      invitedByUserId: String(inserted.invited_by_user_id),
      invitedEmail:
        typeof inserted.invited_email === "string" ? inserted.invited_email : null,
      role: parsedRole.success ? parsedRole.data : "member",
      status: parsedStatus.success ? parsedStatus.data : "pending",
      expiresAt: String(inserted.expires_at),
      createdAt: String(inserted.created_at),
    },
    rawToken,
  };
}

export async function revokeGroupInvitation(
  groupId: string,
  invitationId: string,
  userId: string,
  client?: GroupsDbClient,
  adminClient?: GroupsDbClient,
): Promise<{ revoked: true; invitationId: string }> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validInvitationId = assertValidUuidOrNotFound(invitationId, "Invitation");
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  await requireGroupMember(validGroupId, validUserId, {
    minRole: "admin",
    client: db as unknown as DbClientLike,
  });

  const nowIso = new Date().toISOString();
  const { data: revoked, error } = await db
    .from("group_invitations")
    .update({ status: "revoked", revoked_at: nowIso })
    .eq("id", validInvitationId)
    .eq("group_id", validGroupId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (error) {
    throw internalError("Failed to revoke invitation");
  }

  if (!revoked) {
    const { data: existing, error: existingErr } = await db
      .from("group_invitations")
      .select("id, status")
      .eq("id", validInvitationId)
      .eq("group_id", validGroupId)
      .maybeSingle();

    if (existingErr) {
      throw internalError("Failed to check invitation status");
    }
    if (!existing) {
      throw notFoundError("Invitation not found");
    }
    throw conflictError("Invitation is no longer pending");
  }

  await writeAuditLog(serviceClient, {
    groupId: validGroupId,
    actorUserId: validUserId,
    action: "invite_revoked",
    details: { invitation_id: validInvitationId },
  });

  return { revoked: true, invitationId: validInvitationId };
}

interface InvitationRecordRow {
  id: string;
  group_id: string;
  invited_email: string | null;
  role: string;
  status: string;
  expires_at: string;
}

function assertVerifiedEmailSession(session: SessionContext): string {
  assertValidUserId(session.userId);
  if (!session.emailVerifiedAt) {
    throw forbiddenError(
      "A verified email address is required to respond to group invitations",
    );
  }
  return (session.email ?? "").trim().toLowerCase();
}

function assertInvitationEmailBinding(
  invite: InvitationRecordRow,
  sessionEmailLower: string,
): void {
  if (invite.invited_email !== null) {
    const invitedLower = invite.invited_email.trim().toLowerCase();
    if (!sessionEmailLower || sessionEmailLower !== invitedLower) {
      throw forbiddenError("This invitation was issued for a different email address");
    }
  }
}

function assertInvitationClaimable(invite: InvitationRecordRow): void {
  if (invite.status === "revoked") {
    throw conflictError("This invitation has been revoked");
  }
  if (invite.status === "accepted") {
    throw conflictError("This invitation has already been accepted");
  }
  if (invite.status === "declined") {
    throw conflictError("This invitation has already been declined");
  }
  const expiresMs = Date.parse(invite.expires_at);
  if (
    invite.status === "expired" ||
    !Number.isFinite(expiresMs) ||
    expiresMs <= Date.now()
  ) {
    throw conflictError("This invitation has expired");
  }
  if (invite.status !== "pending") {
    throw conflictError("This invitation is no longer valid");
  }
}

async function acceptMatchedInvitation(
  invite: InvitationRecordRow,
  session: SessionContext,
  admin: GroupsDbClient,
): Promise<InvitationAcceptanceResult> {
  assertInvitationClaimable(invite);

  const nowIso = new Date().toISOString();
  const { data: claimed, error: claimError } = await admin
    .from("group_invitations")
    .update({
      status: "accepted",
      accepted_by_user_id: session.userId,
      accepted_at: nowIso,
    })
    .eq("id", invite.id)
    .eq("status", "pending")
    .gt("expires_at", nowIso)
    .select("id, group_id, role")
    .maybeSingle();

  if (claimError) {
    throw internalError("Failed to accept invitation");
  }
  if (!claimed) {
    throw conflictError("Invitation is no longer valid or has already been used");
  }

  const parsedRole = inviteRoleSchema.safeParse(claimed.role);
  const role = parsedRole.success ? parsedRole.data : "member";
  const groupId = String(claimed.group_id);

  const { error: memberError } = await admin.from("group_members").upsert(
    {
      group_id: groupId,
      user_id: session.userId,
      role,
    },
    { onConflict: "group_id,user_id", ignoreDuplicates: true },
  );

  if (memberError) {
    throw internalError("Failed to add user to group");
  }

  const { data: activityEvent, error: activityError } = await admin
    .from("activity_events")
    .insert({
      group_id: groupId,
      project_id: null,
      actor_user_id: session.userId,
      event_type: "member_joined",
      entity_type: "group_member",
      entity_id: session.userId,
      metadata: { role },
    })
    .select("id")
    .maybeSingle();

  if (activityError) {
    logger.warn("Failed to record member_joined activity event", {
      groupId,
      userId: session.userId,
    });
  } else if (activityEvent && typeof activityEvent.id === "string") {
    await createNotificationsForEvent({
      groupId,
      activityEventId: activityEvent.id,
      actorUserId: session.userId,
      adminClient: admin as unknown as NotificationsDbClient,
    });
  }

  await writeAuditLog(admin, {
    groupId,
    actorUserId: session.userId,
    targetUserId: session.userId,
    action: "invite_accepted",
    details: { invitation_id: String(claimed.id), role },
  });

  return {
    groupId,
    invitationId: String(claimed.id),
    role,
  };
}

async function declineMatchedInvitation(
  invite: InvitationRecordRow,
  session: SessionContext,
  admin: GroupsDbClient,
): Promise<InvitationDeclineResult> {
  assertInvitationClaimable(invite);

  const nowIso = new Date().toISOString();
  const { data: declined, error: declineError } = await admin
    .from("group_invitations")
    .update({ status: "declined" })
    .eq("id", invite.id)
    .eq("status", "pending")
    .gt("expires_at", nowIso)
    .select("id, group_id")
    .maybeSingle();

  if (declineError) {
    throw internalError("Failed to decline invitation");
  }
  if (!declined) {
    throw conflictError("Invitation is no longer valid or has already been processed");
  }

  const groupId = String(declined.group_id);

  await writeAuditLog(admin, {
    groupId,
    actorUserId: session.userId,
    targetUserId: session.userId,
    action: "invite_declined",
    details: { invitation_id: String(declined.id) },
  });

  return {
    groupId,
    invitationId: String(declined.id),
  };
}

export async function acceptInvitationByToken(
  rawToken: string,
  session: SessionContext,
  adminClient?: GroupsDbClient,
  rateLimitExecutor?: RateLimitRpcExecutor,
): Promise<InvitationAcceptanceResult> {
  const sessionEmailLower = assertVerifiedEmailSession(session);
  await enforceRateLimit(
    `invite:accept:${session.userId}`,
    RATE_LIMIT_PRESETS.inviteAccept,
    rateLimitExecutor,
  );

  const tokenHash = hashInvitationToken(rawToken);
  const admin = resolveServiceClient(adminClient);

  const { data: invite, error } = await admin
    .from("group_invitations")
    .select("id, group_id, invited_email, role, status, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    throw internalError("Failed to look up invitation");
  }
  if (!invite) {
    throw notFoundError("Invitation not found");
  }

  const normalizedInvite: InvitationRecordRow = {
    id: String(invite.id),
    group_id: String(invite.group_id),
    invited_email:
      typeof invite.invited_email === "string" ? invite.invited_email : null,
    role: String(invite.role),
    status: String(invite.status),
    expires_at: String(invite.expires_at),
  };

  assertInvitationEmailBinding(normalizedInvite, sessionEmailLower);
  return acceptMatchedInvitation(normalizedInvite, session, admin);
}

export async function declineInvitationByToken(
  rawToken: string,
  session: SessionContext,
  adminClient?: GroupsDbClient,
  rateLimitExecutor?: RateLimitRpcExecutor,
): Promise<InvitationDeclineResult> {
  const sessionEmailLower = assertVerifiedEmailSession(session);
  await enforceRateLimit(
    `invite:decline:${session.userId}`,
    RATE_LIMIT_PRESETS.inviteAccept,
    rateLimitExecutor,
  );

  const tokenHash = hashInvitationToken(rawToken);
  const admin = resolveServiceClient(adminClient);

  const { data: invite, error } = await admin
    .from("group_invitations")
    .select("id, group_id, invited_email, role, status, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    throw internalError("Failed to look up invitation");
  }
  if (!invite) {
    throw notFoundError("Invitation not found");
  }

  const normalizedInvite: InvitationRecordRow = {
    id: String(invite.id),
    group_id: String(invite.group_id),
    invited_email:
      typeof invite.invited_email === "string" ? invite.invited_email : null,
    role: String(invite.role),
    status: String(invite.status),
    expires_at: String(invite.expires_at),
  };

  assertInvitationEmailBinding(normalizedInvite, sessionEmailLower);
  return declineMatchedInvitation(normalizedInvite, session, admin);
}

export async function acceptInvitationById(
  invitationId: string,
  session: SessionContext,
  adminClient?: GroupsDbClient,
  rateLimitExecutor?: RateLimitRpcExecutor,
): Promise<InvitationAcceptanceResult> {
  const validInviteId = assertValidUuidOrNotFound(invitationId, "Invitation");
  const sessionEmailLower = assertVerifiedEmailSession(session);
  if (!sessionEmailLower) {
    throw forbiddenError("A verified email address is required");
  }

  await enforceRateLimit(
    `invite:accept:${session.userId}`,
    RATE_LIMIT_PRESETS.inviteAccept,
    rateLimitExecutor,
  );

  const admin = resolveServiceClient(adminClient);
  const { data: invite, error } = await admin
    .from("group_invitations")
    .select("id, group_id, invited_email, role, status, expires_at")
    .eq("id", validInviteId)
    .maybeSingle();

  if (error) {
    throw internalError("Failed to look up invitation");
  }
  if (!invite || typeof invite.invited_email !== "string") {
    throw notFoundError("Invitation not found");
  }

  const normalizedInvite: InvitationRecordRow = {
    id: String(invite.id),
    group_id: String(invite.group_id),
    invited_email: invite.invited_email,
    role: String(invite.role),
    status: String(invite.status),
    expires_at: String(invite.expires_at),
  };

  assertInvitationEmailBinding(normalizedInvite, sessionEmailLower);
  return acceptMatchedInvitation(normalizedInvite, session, admin);
}

export async function declineInvitationById(
  invitationId: string,
  session: SessionContext,
  adminClient?: GroupsDbClient,
  rateLimitExecutor?: RateLimitRpcExecutor,
): Promise<InvitationDeclineResult> {
  const validInviteId = assertValidUuidOrNotFound(invitationId, "Invitation");
  const sessionEmailLower = assertVerifiedEmailSession(session);
  if (!sessionEmailLower) {
    throw forbiddenError("A verified email address is required");
  }

  await enforceRateLimit(
    `invite:decline:${session.userId}`,
    RATE_LIMIT_PRESETS.inviteAccept,
    rateLimitExecutor,
  );

  const admin = resolveServiceClient(adminClient);
  const { data: invite, error } = await admin
    .from("group_invitations")
    .select("id, group_id, invited_email, role, status, expires_at")
    .eq("id", validInviteId)
    .maybeSingle();

  if (error) {
    throw internalError("Failed to look up invitation");
  }
  if (!invite || typeof invite.invited_email !== "string") {
    throw notFoundError("Invitation not found");
  }

  const normalizedInvite: InvitationRecordRow = {
    id: String(invite.id),
    group_id: String(invite.group_id),
    invited_email: invite.invited_email,
    role: String(invite.role),
    status: String(invite.status),
    expires_at: String(invite.expires_at),
  };

  assertInvitationEmailBinding(normalizedInvite, sessionEmailLower);
  return declineMatchedInvitation(normalizedInvite, session, admin);
}

export async function updateMemberRole(
  groupId: string,
  actorUserId: string,
  input: UpdateMemberRoleInput,
  client?: GroupsDbClient,
  adminClient?: GroupsDbClient,
): Promise<{ groupId: string; userId: string; role: "admin" | "member" }> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validActorId = assertValidUserId(actorUserId);
  const parsed = updateMemberRoleSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError("Invalid role update request", formatZodErrors(parsed.error));
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  await requireGroupMember(validGroupId, validActorId, {
    minRole: "owner",
    client: db as unknown as DbClientLike,
  });

  const { data: targetRow, error: targetErr } = await db
    .from("group_members")
    .select("user_id, role")
    .eq("group_id", validGroupId)
    .eq("user_id", parsed.data.targetUserId)
    .maybeSingle();

  if (targetErr) {
    throw internalError("Failed to look up target member");
  }
  if (!targetRow) {
    throw notFoundError("Group member not found");
  }

  const parsedTargetRole = groupRoleSchema.safeParse(targetRow.role);
  if (!parsedTargetRole.success) {
    throw internalError("Invalid target member role");
  }

  if (
    parsedTargetRole.data === "owner" ||
    parsed.data.targetUserId === validActorId ||
    !canManageTargetRole("owner", parsedTargetRole.data)
  ) {
    throw forbiddenError(
      "Cannot modify the group owner's role; transfer ownership first",
    );
  }

  const { data: updated, error: updateErr } = await db
    .from("group_members")
    .update({ role: parsed.data.role })
    .eq("group_id", validGroupId)
    .eq("user_id", parsed.data.targetUserId)
    .neq("role", "owner")
    .select("user_id, role")
    .maybeSingle();

  if (updateErr) {
    throw internalError("Failed to update member role");
  }
  if (!updated) {
    throw notFoundError("Group member not found");
  }

  await writeAuditLog(serviceClient, {
    groupId: validGroupId,
    actorUserId: validActorId,
    targetUserId: parsed.data.targetUserId,
    action: "member_role_updated",
    details: {
      previous_role: parsedTargetRole.data,
      new_role: parsed.data.role,
    },
  });

  return {
    groupId: validGroupId,
    userId: parsed.data.targetUserId,
    role: parsed.data.role,
  };
}

export async function removeOrLeaveGroupMember(
  groupId: string,
  actorUserId: string,
  input: RemoveMemberInput,
  client?: GroupsDbClient,
  adminClient?: GroupsDbClient,
): Promise<{ removed: true; groupId: string; targetUserId: string }> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validActorId = assertValidUserId(actorUserId);
  const parsed = removeMemberSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError("Invalid member removal request", formatZodErrors(parsed.error));
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  const actor = await requireGroupMember(validGroupId, validActorId, {
    client: db as unknown as DbClientLike,
  });

  const isSelfLeave = parsed.data.targetUserId === validActorId;

  if (isSelfLeave) {
    if (actor.role === "owner") {
      throw forbiddenError(
        "Group owner cannot leave without transferring ownership first",
      );
    }
  } else {
    if (!hasRequiredRole(actor.role, "admin")) {
      throw forbiddenError("Insufficient group permissions");
    }

    const { data: targetRow, error: targetErr } = await db
      .from("group_members")
      .select("user_id, role")
      .eq("group_id", validGroupId)
      .eq("user_id", parsed.data.targetUserId)
      .maybeSingle();

    if (targetErr) {
      throw internalError("Failed to look up target member");
    }
    if (!targetRow) {
      throw notFoundError("Group member not found");
    }

    const parsedTargetRole = groupRoleSchema.safeParse(targetRow.role);
    if (!parsedTargetRole.success) {
      throw internalError("Invalid target member role");
    }

    if (!canManageTargetRole(actor.role, parsedTargetRole.data)) {
      throw forbiddenError("You do not have permission to remove this member");
    }
  }

  const { data: removed, error: rpcError } = await serviceClient.rpc(
    "remove_group_member_and_purge",
    {
      p_group_id: validGroupId,
      p_target_user_id: parsed.data.targetUserId,
      p_actor_user_id: validActorId,
      p_reason: parsed.data.reason ?? null,
    },
  );

  if (rpcError) {
    throw internalError("Failed to remove group member");
  }
  if (removed === false) {
    throw notFoundError("Group member not found");
  }

  return {
    removed: true,
    groupId: validGroupId,
    targetUserId: parsed.data.targetUserId,
  };
}

export async function leaveGroup(
  groupId: string,
  userId: string,
  client?: GroupsDbClient,
  adminClient?: GroupsDbClient,
): Promise<{ left: true; groupId: string; userId: string }> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  const actor = await requireGroupMember(validGroupId, validUserId, {
    client: db as unknown as DbClientLike,
  });

  if (actor.role === "owner") {
    const { data: otherOwners, error: ownersErr } = await db
      .from("group_members")
      .select("user_id")
      .eq("group_id", validGroupId)
      .eq("role", "owner")
      .neq("user_id", validUserId)
      .limit(1);

    if (ownersErr) {
      throw internalError("Failed to verify group ownership");
    }

    if (!otherOwners || otherOwners.length === 0) {
      throw forbiddenError(
        "The sole group owner cannot leave. Transfer ownership to another member or delete the group first.",
      );
    }
  }

  const { data: removed, error: rpcError } = await serviceClient.rpc(
    "remove_group_member_and_purge",
    {
      p_group_id: validGroupId,
      p_target_user_id: validUserId,
      p_actor_user_id: validUserId,
      p_reason: null,
    },
  );

  if (rpcError) {
    throw internalError("Failed to leave group");
  }
  if (removed === false) {
    throw notFoundError("Group member not found");
  }

  return {
    left: true,
    groupId: validGroupId,
    userId: validUserId,
  };
}

export async function transferGroupOwnership(
  groupId: string,
  actorUserId: string,
  input: TransferOwnershipInput,
  client?: GroupsDbClient,
  adminClient?: GroupsDbClient,
): Promise<{ groupId: string; previousOwnerId: string; newOwnerId: string }> {
  const validGroupId = assertValidUuidOrNotFound(groupId, "Group");
  const validActorId = assertValidUserId(actorUserId);
  const parsed = transferOwnershipSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      "Invalid ownership transfer request",
      formatZodErrors(parsed.error),
    );
  }

  if (parsed.data.newOwnerUserId === validActorId) {
    throw validationError("You are already the owner of this group");
  }

  const db = await resolveUserClient(client);
  const serviceClient = resolveServiceClient(adminClient, client);

  await requireGroupMember(validGroupId, validActorId, {
    minRole: "owner",
    client: db as unknown as DbClientLike,
  });

  const { data: targetMember, error: targetErr } = await db
    .from("group_members")
    .select("user_id, role")
    .eq("group_id", validGroupId)
    .eq("user_id", parsed.data.newOwnerUserId)
    .maybeSingle();

  if (targetErr) {
    throw internalError("Failed to verify new owner membership");
  }
  if (!targetMember) {
    throw notFoundError("Target user is not a member of this group");
  }

  const { data: updatedGroup, error: groupUpdateErr } = await serviceClient
    .from("groups")
    .update({ owner_id: parsed.data.newOwnerUserId })
    .eq("id", validGroupId)
    .eq("owner_id", validActorId)
    .select("id")
    .maybeSingle();

  if (groupUpdateErr) {
    throw internalError("Failed to update group owner");
  }
  if (!updatedGroup) {
    throw conflictError("Group ownership changed concurrently");
  }

  const { error: promoteErr } = await serviceClient
    .from("group_members")
    .update({ role: "owner" })
    .eq("group_id", validGroupId)
    .eq("user_id", parsed.data.newOwnerUserId);

  if (promoteErr) {
    throw internalError("Failed to promote new owner");
  }

  const { error: demoteErr } = await serviceClient
    .from("group_members")
    .update({ role: "admin" })
    .eq("group_id", validGroupId)
    .eq("user_id", validActorId);

  if (demoteErr) {
    throw internalError("Failed to update previous owner role");
  }

  await writeAuditLog(serviceClient, {
    groupId: validGroupId,
    actorUserId: validActorId,
    targetUserId: parsed.data.newOwnerUserId,
    action: "ownership_transferred",
    details: {
      previous_owner_id: validActorId,
      new_owner_id: parsed.data.newOwnerUserId,
    },
  });

  return {
    groupId: validGroupId,
    previousOwnerId: validActorId,
    newOwnerId: parsed.data.newOwnerUserId,
  };
}
