"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/authz/guards";
import { AppError } from "@/lib/errors";
import { createRequestId, logger } from "@/lib/logging/logger";
import { formatZodErrors } from "@/lib/validation/primitives";
import {
  acceptInvitationById,
  declineInvitationById,
} from "@/modules/groups/service";
import type {
  InvitationAcceptanceResult,
  InvitationDeclineResult,
} from "@/modules/groups/types";
import {
  invitationIdSchema,
  markNotificationReadSchema,
} from "@/modules/notifications/schemas";
import {
  markAllNotificationsRead,
  markNotificationRead,
} from "@/modules/notifications/service";
import type { NotificationActionResult } from "@/modules/notifications/types";

function getFormString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" ? value : undefined;
}

function mapActionError(
  err: unknown,
  fallbackMessage: string,
): NotificationActionResult<never> {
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

export async function markNotificationReadAction(
  formData: FormData,
): Promise<NotificationActionResult<{ id: string; readAt: string }>> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "markNotificationReadAction",
  });

  const parsed = markNotificationReadSchema.safeParse({
    notificationId: getFormString(formData, "notificationId"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Invalid notification identifier.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const result = await markNotificationRead(
      session.userId,
      parsed.data.notificationId,
    );

    revalidatePath("/notifications");
    return {
      ok: true,
      data: result,
      message: "Notification marked as read.",
    };
  } catch (err) {
    log.error("markNotificationReadAction failed", {
      error: err,
      notificationId: parsed.data.notificationId,
    });
    return mapActionError(err, "Unable to update notification right now.");
  }
}

export async function markAllNotificationsReadAction(): Promise<
  NotificationActionResult<{ updatedCount: number }>
> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "markAllNotificationsReadAction",
  });

  try {
    const session = await requireSession();
    const result = await markAllNotificationsRead(session.userId);

    revalidatePath("/notifications");
    return {
      ok: true,
      data: result,
      message: "All notifications marked as read.",
    };
  } catch (err) {
    log.error("markAllNotificationsReadAction failed", { error: err });
    return mapActionError(err, "Unable to mark notifications as read right now.");
  }
}

export async function acceptInvitationFromTrayAction(
  formData: FormData,
): Promise<NotificationActionResult<InvitationAcceptanceResult>> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "acceptInvitationFromTrayAction",
  });

  const parsed = invitationIdSchema.safeParse({
    invitationId: getFormString(formData, "invitationId"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Invalid invitation identifier.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession({ requireVerifiedEmail: true });
    const accepted = await acceptInvitationById(parsed.data.invitationId, session);

    revalidatePath("/dashboard");
    revalidatePath("/groups");
    revalidatePath(`/groups/${accepted.groupId}`);
    revalidatePath("/notifications");

    return {
      ok: true,
      data: accepted,
      message: "Invitation accepted.",
    };
  } catch (err) {
    log.error("acceptInvitationFromTrayAction failed", {
      error: err,
      invitationId: parsed.data.invitationId,
    });
    return mapActionError(err, "Unable to accept invitation right now.");
  }
}

export async function declineInvitationFromTrayAction(
  formData: FormData,
): Promise<NotificationActionResult<InvitationDeclineResult>> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "declineInvitationFromTrayAction",
  });

  const parsed = invitationIdSchema.safeParse({
    invitationId: getFormString(formData, "invitationId"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Invalid invitation identifier.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession({ requireVerifiedEmail: true });
    const declined = await declineInvitationById(parsed.data.invitationId, session);

    revalidatePath("/dashboard");
    revalidatePath("/notifications");

    return {
      ok: true,
      data: declined,
      message: "Invitation declined.",
    };
  } catch (err) {
    log.error("declineInvitationFromTrayAction failed", {
      error: err,
      invitationId: parsed.data.invitationId,
    });
    return mapActionError(err, "Unable to decline invitation right now.");
  }
}
