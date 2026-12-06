import type { ErrorCode } from "@/lib/errors";
import type {
  ActivityEventType,
  UserPendingInviteItem,
} from "@/modules/groups/types";

export interface NotificationItemDTO {
  id: string;
  groupId: string;
  groupName: string;
  projectId: string | null;
  activityEventId: string;
  eventType: ActivityEventType;
  entityType: string;
  entityId: string;
  actorUserId: string | null;
  actorDisplayName: string;
  title: string;
  targetHref: string;
  metadata: Record<string, unknown>;
  readAt: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationTrayData {
  unreadNotificationCount: number;
  pendingInvitationsCount: number;
  totalBadgeCount: number;
  notifications: NotificationItemDTO[];
  pendingInvitations: UserPendingInviteItem[];
}

export type NotificationActionResult<T = void> =
  | {
      ok: true;
      data?: T;
      message?: string;
    }
  | {
      ok: false;
      error: string;
      fieldErrors?: Record<string, string[]>;
      code?: ErrorCode;
    };
