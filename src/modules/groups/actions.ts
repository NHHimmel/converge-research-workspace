"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/authz/guards";
import { AppError } from "@/lib/errors";
import { createRequestId, logger } from "@/lib/logging/logger";
import { formatZodErrors } from "@/lib/validation/primitives";
import {
  createGroupSchema,
  createInviteSchema,
  removeMemberSchema,
  transferOwnershipSchema,
  updateGroupSchema,
  updateMemberRoleSchema,
} from "@/modules/groups/schemas";
import {
  acceptInvitationById,
  createGroup,
  createGroupInvitation,
  declineInvitationById,
  deleteGroup,
  leaveGroup,
  removeOrLeaveGroupMember,
  revokeGroupInvitation,
  transferGroupOwnership,
  updateGroup,
  updateMemberRole,
} from "@/modules/groups/service";
import type {
  CreateInvitationResult,
  GroupActionResult,
  GroupDetail,
} from "@/modules/groups/types";

function getFormString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" ? value : undefined;
}

function mapActionError(
  err: unknown,
  fallbackMessage: string,
): GroupActionResult<never> {
  if (err instanceof AppError) {
    const fieldErrors =
      err.details && typeof err.details === "object"
        ? (err.details as Record<string, string[]>)
        : undefined;
    return {
      ok: false,
      error: err.code === "INTERNAL_ERROR" ? fallbackMessage : err.message,
      ...(fieldErrors ? { fieldErrors } : {}),
      code: err.code,
    };
  }
  return {
    ok: false,
    error: fallbackMessage,
    code: "INTERNAL_ERROR",
  };
}

export async function createGroupAction(
  _prevState: GroupActionResult<GroupDetail> | null,
  formData: FormData,
): Promise<GroupActionResult<GroupDetail>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "createGroupAction" });

  const parsed = createGroupSchema.safeParse({
    name: getFormString(formData, "name"),
    description: getFormString(formData, "description"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the group details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  let createdGroupId: string | null = null;

  try {
    const session = await requireSession();
    const created = await createGroup(session.userId, parsed.data);
    createdGroupId = created.id;

    revalidatePath("/groups");
    revalidatePath("/dashboard");
  } catch (err) {
    log.error("createGroupAction failed", { error: err });
    return mapActionError(err, "Unable to create group right now.");
  }

  redirect(`/groups/${createdGroupId}`);
}

export async function updateGroupAction(
  _prevState: GroupActionResult<GroupDetail> | null,
  formData: FormData,
): Promise<GroupActionResult<GroupDetail>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "updateGroupAction" });

  const groupId = getFormString(formData, "groupId") ?? "";
  const parsed = updateGroupSchema.safeParse({
    name: getFormString(formData, "name"),
    description: getFormString(formData, "description"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the group details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const updated = await updateGroup(groupId, session.userId, parsed.data);

    revalidatePath(`/groups/${updated.id}`);
    revalidatePath("/groups");
    revalidatePath("/dashboard");

    return {
      ok: true,
      data: updated,
      message: "Group details updated.",
    };
  } catch (err) {
    log.error("updateGroupAction failed", { error: err, groupId });
    return mapActionError(err, "Unable to update group right now.");
  }
}

export async function deleteGroupAction(
  formData: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "deleteGroupAction" });
  const groupId = getFormString(formData, "groupId") ?? "";

  try {
    const session = await requireSession();
    await deleteGroup(groupId, session.userId);

    revalidatePath("/groups");
    revalidatePath("/projects");
    revalidatePath("/dashboard");
  } catch (err) {
    log.error("deleteGroupAction failed", { error: err, groupId });
    return mapActionError(err, "Unable to delete group right now.");
  }

  redirect("/groups");
}

export async function createInviteAction(
  _prevState: GroupActionResult<CreateInvitationResult> | null,
  formData: FormData,
): Promise<GroupActionResult<CreateInvitationResult>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "createInviteAction" });

  const groupId = getFormString(formData, "groupId") ?? "";
  const parsed = createInviteSchema.safeParse({
    invitedEmail: getFormString(formData, "invitedEmail"),
    role: getFormString(formData, "role") ?? "member",
    expiresInDays: getFormString(formData, "expiresInDays") ?? "7",
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the invitation details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const result = await createGroupInvitation(
      groupId,
      session.userId,
      parsed.data,
    );

    revalidatePath(`/groups/${groupId}`);

    return {
      ok: true,
      data: result,
      message: "Invitation created.",
    };
  } catch (err) {
    log.error("createInviteAction failed", { error: err, groupId });
    return mapActionError(err, "Unable to create invitation right now.");
  }
}

export async function revokeInviteAction(
  formData: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "revokeInviteAction" });
  const groupId = getFormString(formData, "groupId") ?? "";
  const invitationId = getFormString(formData, "invitationId") ?? "";

  try {
    const session = await requireSession();
    await revokeGroupInvitation(groupId, invitationId, session.userId);

    revalidatePath(`/groups/${groupId}`);
    return { ok: true };
  } catch (err) {
    log.error("revokeInviteAction failed", {
      error: err,
      groupId,
      invitationId,
    });
    return mapActionError(err, "Unable to revoke invitation right now.");
  }
}

export async function updateMemberRoleAction(
  _prevState: GroupActionResult<{ userId: string; role: "admin" | "member" }> | null,
  formData: FormData,
): Promise<GroupActionResult<{ userId: string; role: "admin" | "member" }>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "updateMemberRoleAction" });

  const groupId = getFormString(formData, "groupId") ?? "";
  const parsed = updateMemberRoleSchema.safeParse({
    targetUserId: getFormString(formData, "targetUserId"),
    role: getFormString(formData, "role"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Invalid member role update.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const updated = await updateMemberRole(groupId, session.userId, parsed.data);

    revalidatePath(`/groups/${groupId}`);

    return {
      ok: true,
      data: { userId: updated.userId, role: updated.role },
      message: "Member role updated.",
    };
  } catch (err) {
    log.error("updateMemberRoleAction failed", { error: err, groupId });
    return mapActionError(err, "Unable to update member role right now.");
  }
}

export async function removeMemberAction(
  formData: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "removeMemberAction" });
  const groupId = getFormString(formData, "groupId") ?? "";
  const targetUserId = getFormString(formData, "targetUserId") ?? "";
  const reason = getFormString(formData, "reason");

  const parsed = removeMemberSchema.safeParse({
    targetUserId,
    reason,
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Invalid member removal input.",
    };
  }

  try {
    const session = await requireSession();
    await removeOrLeaveGroupMember(groupId, session.userId, parsed.data);

    revalidatePath(`/groups/${groupId}`);
    revalidatePath("/groups");
    revalidatePath("/dashboard");
    return { ok: true };
  } catch (err) {
    log.error("removeMemberAction failed", { error: err, groupId, targetUserId });
    return mapActionError(err, "Unable to remove member right now.");
  }
}

export async function leaveGroupAction(
  formData: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "leaveGroupAction" });
  const groupId = getFormString(formData, "groupId") ?? "";

  try {
    const session = await requireSession();
    await leaveGroup(groupId, session.userId);

    revalidatePath(`/groups/${groupId}`);
    revalidatePath("/groups");
    revalidatePath("/projects");
    revalidatePath("/papers");
    revalidatePath("/notifications");
    revalidatePath("/dashboard");
  } catch (err) {
    log.error("leaveGroupAction failed", { error: err, groupId });
    return mapActionError(err, "Unable to leave group right now.");
  }

  redirect("/groups");
}

export async function transferOwnershipAction(
  _prevState: GroupActionResult<{ newOwnerId: string }> | null,
  formData: FormData,
): Promise<GroupActionResult<{ newOwnerId: string }>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "transferOwnershipAction" });

  const groupId = getFormString(formData, "groupId") ?? "";
  const parsed = transferOwnershipSchema.safeParse({
    newOwnerUserId: getFormString(formData, "newOwnerUserId"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please select a valid group member.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const res = await transferGroupOwnership(groupId, session.userId, parsed.data);

    revalidatePath(`/groups/${groupId}`);
    revalidatePath("/groups");

    return {
      ok: true,
      data: { newOwnerId: res.newOwnerId },
      message: "Group ownership transferred.",
    };
  } catch (err) {
    log.error("transferOwnershipAction failed", { error: err, groupId });
    return mapActionError(err, "Unable to transfer group ownership right now.");
  }
}

export async function acceptPendingInviteAction(formData: FormData): Promise<void> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "acceptPendingInviteAction",
  });
  const invitationId = getFormString(formData, "invitationId") ?? "";

  let destinationGroupId: string | null = null;

  try {
    const session = await requireSession({ requireVerifiedEmail: true });
    const accepted = await acceptInvitationById(invitationId, session);
    destinationGroupId = accepted.groupId;

    revalidatePath("/dashboard");
    revalidatePath("/groups");
    revalidatePath(`/groups/${accepted.groupId}`);
  } catch (err) {
    log.error("acceptPendingInviteAction failed", { error: err, invitationId });
    throw err;
  }

  redirect(`/groups/${destinationGroupId}`);
}

export async function declinePendingInviteAction(formData: FormData): Promise<void> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "declinePendingInviteAction",
  });
  const invitationId = getFormString(formData, "invitationId") ?? "";

  try {
    const session = await requireSession({ requireVerifiedEmail: true });
    await declineInvitationById(invitationId, session);

    revalidatePath("/dashboard");
  } catch (err) {
    log.error("declinePendingInviteAction failed", { error: err, invitationId });
    throw err;
  }
}
