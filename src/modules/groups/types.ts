import type { ErrorCode } from "@/lib/errors";
import type { GroupRole } from "@/lib/validation/primitives";

export type InviteRole = "admin" | "member";

export type InvitationStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "revoked"
  | "expired";

export type ActivityEventType =
  | "member_joined"
  | "paper_added"
  | "thread_created"
  | "contribution_posted"
  | "project_updated";

export interface GroupListItem {
  id: string;
  name: string;
  description: string | null;
  role: GroupRole;
  memberCount: number;
  projectCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface GroupDetail {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  myRole: GroupRole;
  createdAt: string;
  updatedAt: string;
}

/**
 * Privacy-safe peer profile returned by `list_group_peer_profiles`.
 * Intentionally omits `email` and `email_verified_at` (V-14 / PRIV-02).
 */
export interface PeerMemberProfile {
  userId: string;
  role: GroupRole;
  joinedAt: string;
  displayName: string;
  avatarUrl: string | null;
  shortBio: string | null;
  institution: string | null;
  academicLevel: string | null;
  researchInterests: string[];
}

export interface PendingInvitationItem {
  id: string;
  groupId: string;
  invitedByUserId: string;
  invitedEmail: string | null;
  role: InviteRole;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
}

export interface CreateInvitationResult {
  invitation: PendingInvitationItem;
  rawToken: string;
}

export interface InvitationPreview {
  id: string;
  groupName: string;
  inviterDisplayName: string;
  role: InviteRole;
  expiresAt: string;
  isEmailBound: boolean;
  status: InvitationStatus;
  isExpired: boolean;
}

export interface UserPendingInviteItem {
  id: string;
  groupId: string;
  groupName: string;
  inviterDisplayName: string;
  role: InviteRole;
  expiresAt: string;
  createdAt: string;
}

export interface InvitationAcceptanceResult {
  groupId: string;
  invitationId: string;
  role: InviteRole;
}

export interface InvitationDeclineResult {
  groupId: string;
  invitationId: string;
}

export interface GroupActivityItem {
  id: string;
  groupId: string;
  groupName: string | null;
  projectId: string | null;
  actorUserId: string | null;
  actorDisplayName: string;
  eventType: ActivityEventType;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AuditLogItem {
  id: string;
  groupId: string | null;
  actorUserId: string | null;
  actorDisplayName: string | null;
  targetUserId: string | null;
  targetDisplayName: string | null;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export type GroupActionResult<T = void> =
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
