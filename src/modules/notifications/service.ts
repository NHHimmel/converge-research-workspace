import "server-only";

import {
  buildPageResult,
  decodeCursor,
  type PageResult,
} from "@/lib/db/cursor";
import {
  internalError,
  notFoundError,
  validationError,
} from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  formatZodErrors,
  uuidSchema,
} from "@/lib/validation/primitives";
import { activityEventTypeSchema } from "@/modules/groups/schemas";
import { listPendingInvitesForVerifiedUser } from "@/modules/groups/service";
import type { ActivityEventType } from "@/modules/groups/types";
import {
  listNotificationsQuerySchema,
  type ListNotificationsQueryInput,
} from "@/modules/notifications/schemas";
import type {
  NotificationItemDTO,
  NotificationTrayData,
} from "@/modules/notifications/types";

export type NotificationsDbClient = ReturnType<typeof createAdminSupabaseClient>;

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function assertValidUserId(userId: string): string {
  const parsed = uuidSchema.safeParse(userId);
  if (!parsed.success) {
    throw validationError("Invalid user identifier");
  }
  return parsed.data;
}

function assertValidUuidOrNotFound(id: string, entityLabel: string): string {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) {
    throw notFoundError(`${entityLabel} not found`);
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
  client?: NotificationsDbClient,
): Promise<NotificationsDbClient> {
  if (client) {
    return client;
  }
  return (await createServerSupabaseClient()) as unknown as NotificationsDbClient;
}

function resolveServiceClient(
  adminClient?: NotificationsDbClient,
): NotificationsDbClient {
  if (adminClient) {
    return adminClient;
  }
  return createAdminSupabaseClient();
}

async function fetchActiveGroupIds(
  db: NotificationsDbClient,
  userId: string,
): Promise<string[]> {
  const { data: memberships, error } = await db
    .from("group_members")
    .select("group_id")
    .eq("user_id", userId);

  if (error) {
    throw internalError("Failed to resolve user group memberships");
  }

  return Array.from(
    new Set(
      (memberships ?? [])
        .map((row) => asRecord(row).group_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  );
}

async function fetchPeerDisplayNameMap(
  db: NotificationsDbClient,
  groupId: string,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const { data, error } = await db.rpc("list_group_peer_profiles", {
      p_group_id: groupId,
    });
    if (error || !Array.isArray(data)) {
      return map;
    }
    for (const row of data) {
      const rec = asRecord(row);
      if (typeof rec.user_id === "string" && typeof rec.display_name === "string") {
        map.set(rec.user_id, rec.display_name);
      }
    }
  } catch {
    return map;
  }
  return map;
}

function buildNotificationPresentation(input: {
  groupId: string;
  groupName: string;
  projectId: string | null;
  eventType: ActivityEventType;
  entityId: string;
  actorDisplayName: string;
  metadata: Record<string, unknown>;
}): { title: string; targetHref: string } {
  const {
    groupId,
    groupName,
    projectId,
    eventType,
    entityId,
    actorDisplayName,
    metadata,
  } = input;

  const metaTitle =
    typeof metadata.title === "string" && metadata.title.trim().length > 0
      ? metadata.title.trim()
      : null;

  switch (eventType) {
    case "member_joined":
      return {
        title: `${actorDisplayName} joined ${groupName}`,
        targetHref: `/groups/${groupId}?tab=members`,
      };

    case "project_updated": {
      const verb = metadata.verb === "created" ? "created" : "updated";
      return {
        title: metaTitle
          ? `${actorDisplayName} ${verb} project "${metaTitle}"`
          : `${actorDisplayName} ${verb} a project`,
        targetHref: projectId
          ? `/groups/${groupId}/projects/${projectId}`
          : `/groups/${groupId}`,
      };
    }

    case "paper_added":
      return {
        title: metaTitle
          ? `${actorDisplayName} added paper "${metaTitle}"`
          : `${actorDisplayName} added a paper`,
        targetHref: projectId
          ? `/groups/${groupId}/projects/${projectId}/papers/${entityId}`
          : `/groups/${groupId}`,
      };

    case "thread_created": {
      const projectPaperId =
        typeof metadata.project_paper_id === "string"
          ? metadata.project_paper_id
          : "";
      const targetHref =
        projectId && projectPaperId
          ? `/groups/${groupId}/projects/${projectId}/papers/${projectPaperId}?thread=${entityId}`
          : projectId
            ? `/groups/${groupId}/projects/${projectId}`
            : `/groups/${groupId}`;

      return {
        title: metaTitle
          ? `${actorDisplayName} started thread "${metaTitle}"`
          : `${actorDisplayName} started a discussion thread`,
        targetHref,
      };
    }

    case "contribution_posted": {
      const projectPaperId =
        typeof metadata.project_paper_id === "string"
          ? metadata.project_paper_id
          : "";
      const threadId =
        typeof metadata.thread_id === "string" ? metadata.thread_id : "";
      const threadTitle =
        typeof metadata.thread_title === "string" &&
        metadata.thread_title.trim().length > 0
          ? metadata.thread_title.trim()
          : null;

      let targetHref = `/groups/${groupId}`;
      if (projectId && projectPaperId && threadId) {
        targetHref = `/groups/${groupId}/projects/${projectId}/papers/${projectPaperId}?thread=${threadId}#contribution-${entityId}`;
      } else if (projectId && projectPaperId) {
        targetHref = `/groups/${groupId}/projects/${projectId}/papers/${projectPaperId}#contribution-${entityId}`;
      } else if (projectId) {
        targetHref = `/groups/${groupId}/projects/${projectId}`;
      }

      return {
        title: threadTitle
          ? `${actorDisplayName} posted in "${threadTitle}"`
          : `${actorDisplayName} posted a contribution`,
        targetHref,
      };
    }
  }
}

export interface CreateNotificationsForEventInput {
  groupId: string;
  activityEventId: string;
  actorUserId: string | null | undefined;
  recipientUserIds?: string[];
  adminClient?: NotificationsDbClient;
}

export async function createNotificationsForEvent(
  input: CreateNotificationsForEventInput,
): Promise<number> {
  const validGroupId = uuidSchema.safeParse(input.groupId);
  const validActivityEventId = uuidSchema.safeParse(input.activityEventId);
  if (!validGroupId.success || !validActivityEventId.success) {
    logger.warn("Skipping notification fan-out due to invalid identifiers", {
      groupId: input.groupId,
      activityEventId: input.activityEventId,
    });
    return 0;
  }

  try {
    const serviceClient = resolveServiceClient(input.adminClient);

    const { data: members, error: membersError } = await serviceClient
      .from("group_members")
      .select("user_id")
      .eq("group_id", validGroupId.data);

    if (membersError) {
      logger.warn("Failed to load group_members for notification fan-out", {
        groupId: validGroupId.data,
        activityEventId: validActivityEventId.data,
      });
      return 0;
    }

    const activeMemberIds = new Set(
      (members ?? [])
        .map((row) => asRecord(row).user_id)
        .filter(
          (id): id is string =>
            typeof id === "string" && uuidSchema.safeParse(id).success,
        ),
    );

    if (activeMemberIds.size === 0) {
      return 0;
    }

    let recipientSet: Set<string>;
    if (input.recipientUserIds !== undefined) {
      const requestedIds = new Set(
        input.recipientUserIds.filter(
          (id): id is string =>
            typeof id === "string" && uuidSchema.safeParse(id).success,
        ),
      );
      recipientSet = new Set(
        Array.from(activeMemberIds).filter((id) => requestedIds.has(id)),
      );
    } else {
      recipientSet = activeMemberIds;
    }

    if (input.actorUserId) {
      recipientSet.delete(input.actorUserId);
    }

    if (recipientSet.size === 0) {
      return 0;
    }

    const rows = Array.from(recipientSet).map((recipientUserId) => ({
      user_id: recipientUserId,
      group_id: validGroupId.data,
      activity_event_id: validActivityEventId.data,
    }));

    const { error: insertError } = await serviceClient
      .from("notifications")
      .insert(rows);

    if (insertError) {
      logger.warn("Failed to insert notifications for activity event", {
        groupId: validGroupId.data,
        activityEventId: validActivityEventId.data,
        recipientCount: rows.length,
      });
      return 0;
    }

    return rows.length;
  } catch (err) {
    logger.warn("Unexpected error during notification fan-out", {
      groupId: validGroupId.data,
      activityEventId: validActivityEventId.data,
      error: err,
    });
    return 0;
  }
}

export async function countUnreadNotifications(
  userId: string,
  client?: NotificationsDbClient,
): Promise<number> {
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);

  const activeGroupIds = await fetchActiveGroupIds(db, validUserId);
  if (activeGroupIds.length === 0) {
    return 0;
  }

  const { count, error } = await db
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", validUserId)
    .in("group_id", activeGroupIds)
    .is("read_at", null);

  if (error) {
    throw internalError("Failed to count unread notifications");
  }

  return count ?? 0;
}

export async function listNotifications(
  userId: string,
  query: ListNotificationsQueryInput | Record<string, unknown> = {},
  client?: NotificationsDbClient,
): Promise<PageResult<NotificationItemDTO>> {
  const validUserId = assertValidUserId(userId);
  const parsedQuery = listNotificationsQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw validationError(
      "Invalid notification query parameters",
      formatZodErrors(parsedQuery.error),
    );
  }

  const { cursor, limit, unreadOnly } = parsedQuery.data;
  const decodedCursor = parseIsoCursor(cursor);
  const db = await resolveUserClient(client);

  const activeGroupIds = await fetchActiveGroupIds(db, validUserId);
  if (activeGroupIds.length === 0) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
    };
  }

  let notifQuery = db
    .from("notifications")
    .select("id, user_id, group_id, activity_event_id, read_at, created_at")
    .eq("user_id", validUserId)
    .in("group_id", activeGroupIds)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (unreadOnly) {
    notifQuery = notifQuery.is("read_at", null);
  }
  if (decodedCursor) {
    notifQuery = notifQuery.or(buildKeysetFilter("created_at", decodedCursor));
  }

  const { data: notifRows, error: notifError } = await notifQuery;
  if (notifError) {
    throw internalError("Failed to load notifications");
  }

  const rawRows = (notifRows ?? []).map((row) => asRecord(row));
  const page = buildPageResult(rawRows, limit, (item) => ({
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

  const activityEventIds = Array.from(
    new Set(
      page.items
        .map((row) => row.activity_event_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  );
  const pageGroupIds = Array.from(
    new Set(
      page.items
        .map((row) => row.group_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  );

  const [eventsResult, groupsResult, ...peerMaps] = await Promise.all([
    activityEventIds.length > 0
      ? db
          .from("activity_events")
          .select(
            "id, group_id, project_id, actor_user_id, event_type, entity_type, entity_id, metadata, created_at",
          )
          .in("id", activityEventIds)
      : Promise.resolve({ data: [], error: null }),
    db.from("groups").select("id, name").in("id", pageGroupIds),
    ...pageGroupIds.map(async (gid) => ({
      groupId: gid,
      names: await fetchPeerDisplayNameMap(db, gid),
    })),
  ]);

  if (eventsResult.error || groupsResult.error) {
    throw internalError("Failed to hydrate notifications");
  }

  const eventMap = new Map<string, Record<string, unknown>>();
  for (const raw of eventsResult.data ?? []) {
    const rec = asRecord(raw);
    if (typeof rec.id === "string") {
      eventMap.set(rec.id, rec);
    }
  }

  const groupNameMap = new Map<string, string>();
  for (const raw of groupsResult.data ?? []) {
    const rec = asRecord(raw);
    if (typeof rec.id === "string" && typeof rec.name === "string") {
      groupNameMap.set(rec.id, rec.name);
    }
  }

  const actorMapByGroup = new Map<string, Map<string, string>>();
  for (const entry of peerMaps) {
    actorMapByGroup.set(entry.groupId, entry.names);
  }

  const items: NotificationItemDTO[] = page.items.map((row) => {
    const id = String(row.id);
    const groupId = String(row.group_id);
    const activityEventId = String(row.activity_event_id);
    const groupName = groupNameMap.get(groupId) ?? "Research Group";

    const event = eventMap.get(activityEventId) ?? {};
    const parsedEventType = activityEventTypeSchema.safeParse(event.event_type);
    const eventType: ActivityEventType = parsedEventType.success
      ? parsedEventType.data
      : "project_updated";
    const projectId =
      typeof event.project_id === "string" ? event.project_id : null;
    const entityType =
      typeof event.entity_type === "string" ? event.entity_type : "project";
    const entityId =
      typeof event.entity_id === "string" ? event.entity_id : id;
    const actorUserId =
      typeof event.actor_user_id === "string" ? event.actor_user_id : null;
    const metadata = asRecord(event.metadata);

    const groupActors = actorMapByGroup.get(groupId);
    const actorDisplayName = actorUserId
      ? groupActors?.get(actorUserId) ?? "Former member"
      : "System";

    const { title, targetHref } = buildNotificationPresentation({
      groupId,
      groupName,
      projectId,
      eventType,
      entityId,
      actorDisplayName,
      metadata,
    });

    const readAt = typeof row.read_at === "string" ? row.read_at : null;

    return {
      id,
      groupId,
      groupName,
      projectId,
      activityEventId,
      eventType,
      entityType,
      entityId,
      actorUserId,
      actorDisplayName,
      title,
      targetHref,
      metadata,
      readAt,
      isRead: readAt !== null,
      createdAt: String(row.created_at),
    };
  });

  return {
    items,
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

export async function markNotificationRead(
  userId: string,
  notificationId: string,
  client?: NotificationsDbClient,
): Promise<{ id: string; readAt: string }> {
  const validUserId = assertValidUserId(userId);
  const validNotificationId = assertValidUuidOrNotFound(
    notificationId,
    "Notification",
  );
  const db = await resolveUserClient(client);

  const activeGroupIds = await fetchActiveGroupIds(db, validUserId);
  if (activeGroupIds.length === 0) {
    throw notFoundError("Notification not found");
  }

  const nowIso = new Date().toISOString();

  // RLS & column-level grant: ONLY { read_at } may be updated on public.notifications.
  const { data: updated, error } = await db
    .from("notifications")
    .update({ read_at: nowIso })
    .eq("id", validNotificationId)
    .eq("user_id", validUserId)
    .in("group_id", activeGroupIds)
    .select("id, read_at")
    .maybeSingle();

  if (error) {
    throw internalError("Failed to mark notification as read");
  }
  if (!updated) {
    throw notFoundError("Notification not found");
  }

  return {
    id: String(updated.id),
    readAt: typeof updated.read_at === "string" ? updated.read_at : nowIso,
  };
}

export async function markAllNotificationsRead(
  userId: string,
  client?: NotificationsDbClient,
): Promise<{ updatedCount: number }> {
  const validUserId = assertValidUserId(userId);
  const db = await resolveUserClient(client);

  const activeGroupIds = await fetchActiveGroupIds(db, validUserId);
  if (activeGroupIds.length === 0) {
    return { updatedCount: 0 };
  }

  const nowIso = new Date().toISOString();

  // RLS & column-level grant: ONLY { read_at } may be updated on public.notifications.
  const { data, error } = await db
    .from("notifications")
    .update({ read_at: nowIso })
    .eq("user_id", validUserId)
    .in("group_id", activeGroupIds)
    .is("read_at", null)
    .select("id");

  if (error) {
    throw internalError("Failed to mark notifications as read");
  }

  return {
    updatedCount: Array.isArray(data) ? data.length : 0,
  };
}

export async function getNotificationTraySummary(
  userId: string,
  email: string | null | undefined,
  emailVerifiedAt: string | null | undefined,
  client?: NotificationsDbClient,
  adminClient?: NotificationsDbClient,
): Promise<NotificationTrayData> {
  const [unreadNotificationCount, page, pendingInvitations] = await Promise.all([
    countUnreadNotifications(userId, client),
    listNotifications(userId, { limit: 10 }, client),
    listPendingInvitesForVerifiedUser(userId, email, emailVerifiedAt, adminClient),
  ]);

  const pendingInvitationsCount = pendingInvitations.length;

  return {
    unreadNotificationCount,
    pendingInvitationsCount,
    totalBadgeCount: unreadNotificationCount + pendingInvitationsCount,
    notifications: page.items,
    pendingInvitations,
  };
}
