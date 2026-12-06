import "server-only";

import {
  forbiddenError,
  internalError,
  notFoundError,
  unauthenticatedError,
} from "@/lib/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { groupRoleSchema, type GroupRole } from "@/lib/validation/primitives";

export const ROLE_RANK: Record<GroupRole, number> = {
  member: 1,
  admin: 2,
  owner: 3,
} as const;

export function hasRequiredRole(actual: GroupRole, min: GroupRole): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[min];
}

/**
 * Enforces strict group hierarchy:
 * - Owner can manage Admin and Member (not self/Owner without ownership transfer)
 * - Admin can manage Member only (cannot demote/remove Admin or Owner)
 * - Member cannot manage any role
 */
export function canManageTargetRole(actor: GroupRole, target: GroupRole): boolean {
  return ROLE_RANK[actor] > ROLE_RANK[target];
}

/**
 * Allows resource moderation if the actor owns the resource or holds at least Admin role.
 */
export function canModerateResource(
  actorRole: GroupRole,
  actorId: string,
  resourceOwnerId: string,
): boolean {
  return actorId === resourceOwnerId || hasRequiredRole(actorRole, "admin");
}

export interface AuthUserLike {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
}

export interface QueryResultLike<T> {
  data: T | null;
  error: unknown;
}

export interface FilterChainLike {
  eq(column: string, value: string): FilterChainLike;
  maybeSingle(): PromiseLike<QueryResultLike<Record<string, unknown>>>;
}

export interface AuthAndDbClientLike {
  auth: {
    getUser(): Promise<{
      data: { user: AuthUserLike | null };
      error: unknown;
    }>;
  };
  from(table: string): {
    select(columns: string): FilterChainLike;
  };
}

export interface DbClientLike {
  from(table: string): {
    select(columns: string): FilterChainLike;
  };
}

export interface SessionContext {
  userId: string;
  email: string | null;
  emailVerifiedAt: string | null;
}

export interface RequireSessionOptions {
  requireVerifiedEmail?: boolean;
  client?: AuthAndDbClientLike;
}

export async function requireSession(
  opts?: RequireSessionOptions,
): Promise<SessionContext> {
  const client =
    opts?.client ??
    ((await createServerSupabaseClient()) as unknown as AuthAndDbClientLike);

  const { data, error } = await client.auth.getUser();
  if (error || !data.user || !data.user.id) {
    throw unauthenticatedError();
  }

  const user = data.user;
  let verifiedAt: string | null = user.email_confirmed_at ?? null;

  if (opts?.requireVerifiedEmail) {
    if (!verifiedAt) {
      const { data: profile, error: profileError } = await client
        .from("users")
        .select("email_verified_at")
        .eq("id", user.id)
        .maybeSingle();

      if (profileError) {
        throw internalError("Failed to verify email verification status");
      }

      const dbVerifiedAt = profile?.email_verified_at;
      if (typeof dbVerifiedAt === "string" && dbVerifiedAt.length > 0) {
        verifiedAt = dbVerifiedAt;
      }
    }

    if (!verifiedAt) {
      throw forbiddenError("Verified email address is required");
    }
  }

  return {
    userId: user.id,
    email: user.email ?? null,
    emailVerifiedAt: verifiedAt,
  };
}

export interface GroupMembershipContext {
  groupId: string;
  userId: string;
  role: GroupRole;
}

export interface RequireGroupMemberOptions {
  minRole?: GroupRole;
  client?: DbClientLike;
}

/**
 * Verifies live group membership from `group_members`.
 * Returns uniform 404 for non-members/removed members to prevent group ID enumeration,
 * and 403 when an active member lacks the required minimum role.
 */
export async function requireGroupMember(
  groupId: string,
  userId: string,
  opts?: RequireGroupMemberOptions,
): Promise<GroupMembershipContext> {
  const client =
    opts?.client ?? ((await createServerSupabaseClient()) as unknown as DbClientLike);

  const { data, error } = await client
    .from("group_members")
    .select("group_id, user_id, role")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw internalError("Failed to verify group membership");
  }

  if (!data) {
    throw notFoundError("Group not found");
  }

  const parsedRole = groupRoleSchema.safeParse(data.role);
  if (!parsedRole.success) {
    throw internalError("Invalid group membership role");
  }

  if (opts?.minRole && !hasRequiredRole(parsedRole.data, opts.minRole)) {
    throw forbiddenError("Insufficient group permissions");
  }

  return {
    groupId: typeof data.group_id === "string" ? data.group_id : groupId,
    userId: typeof data.user_id === "string" ? data.user_id : userId,
    role: parsedRole.data,
  };
}

export interface ProjectAccessContext {
  projectId: string;
  groupId: string;
  userId: string;
  role: GroupRole;
}

export interface RequireProjectAccessOptions {
  expectedGroupId?: string;
  minRole?: GroupRole;
  client?: DbClientLike;
}

/**
 * Resolves a project's parent group server-side and enforces live group membership.
 * Returns uniform 404 if missing, mismatched against `expectedGroupId`, or unauthorized.
 */
export async function requireProjectAccess(
  projectId: string,
  userId: string,
  opts?: RequireProjectAccessOptions,
): Promise<ProjectAccessContext> {
  const client =
    opts?.client ?? ((await createServerSupabaseClient()) as unknown as DbClientLike);

  const { data: project, error } = await client
    .from("projects")
    .select("id, group_id")
    .eq("id", projectId)
    .maybeSingle();

  if (error) {
    throw internalError("Failed to verify project access");
  }

  if (!project || typeof project.group_id !== "string") {
    throw notFoundError("Project not found");
  }

  if (opts?.expectedGroupId !== undefined && project.group_id !== opts.expectedGroupId) {
    throw notFoundError("Project not found");
  }

  const membership = await requireGroupMember(project.group_id, userId, {
    minRole: opts?.minRole,
    client,
  });

  return {
    projectId: typeof project.id === "string" ? project.id : projectId,
    groupId: membership.groupId,
    userId: membership.userId,
    role: membership.role,
  };
}
