"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/authz/guards";
import { AppError } from "@/lib/errors";
import { createRequestId, logger } from "@/lib/logging/logger";
import { formatZodErrors } from "@/lib/validation/primitives";
import {
  addPaperInputSchema,
  updateProjectPaperSchema,
  updateReadingStatusSchema,
} from "@/modules/papers/schemas";
import {
  addPaperToProject,
  removePaperFromProject,
  updateProjectPaperNote,
  upsertReadingStatus,
} from "@/modules/papers/service";
import type {
  AddPaperResult,
  PaperActionResult,
  UpdateReadingStatusResult,
} from "@/modules/papers/types";

function getFormString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" ? value : undefined;
}

function getFormListOrString(
  formData: FormData,
  key: string,
): string | string[] | undefined {
  const values = formData
    .getAll(key)
    .filter((entry): entry is string => typeof entry === "string");
  if (values.length === 0) {
    return undefined;
  }
  if (values.length === 1) {
    return values[0];
  }
  return values;
}

function mapActionError(
  err: unknown,
  fallbackMessage: string,
): PaperActionResult<never> {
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

function revalidatePaperPaths(
  groupId: string,
  projectId: string,
  projectPaperId?: string,
): void {
  revalidatePath(`/groups/${groupId}/projects/${projectId}/papers`);
  if (projectPaperId) {
    revalidatePath(
      `/groups/${groupId}/projects/${projectId}/papers/${projectPaperId}`,
    );
  }
  revalidatePath(`/groups/${groupId}/projects/${projectId}`);
  revalidatePath("/papers");
  revalidatePath("/dashboard");
}

export async function addProjectPaperAction(
  _prevState: PaperActionResult<AddPaperResult> | null,
  formData: FormData,
): Promise<PaperActionResult<AddPaperResult>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "addProjectPaperAction" });

  const groupId = getFormString(formData, "groupId");
  const projectId = getFormString(formData, "projectId") ?? "";
  const mode = getFormString(formData, "mode") ?? "manual";

  const rawPayload =
    mode === "canonical"
      ? {
          mode: "canonical" as const,
          paperId: getFormString(formData, "paperId"),
          localSummaryNote: getFormString(formData, "localSummaryNote"),
          localTags: getFormListOrString(formData, "localTags"),
        }
      : {
          mode: mode === "manual" ? ("manual" as const) : mode,
          title: getFormString(formData, "title"),
          authors: getFormListOrString(formData, "authors"),
          year: getFormString(formData, "year"),
          venue: getFormString(formData, "venue"),
          abstract: getFormString(formData, "abstract"),
          canonicalUrl: getFormString(formData, "canonicalUrl"),
          doi: getFormString(formData, "doi"),
          arxivId: getFormString(formData, "arxivId"),
          keywords: getFormListOrString(formData, "keywords"),
          localSummaryNote: getFormString(formData, "localSummaryNote"),
          localTags: getFormListOrString(formData, "localTags"),
        };

  const parsed = addPaperInputSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the paper details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const added = await addPaperToProject(
      projectId,
      session.userId,
      groupId,
      parsed.data,
    );

    revalidatePaperPaths(added.groupId, added.projectId);

    return {
      ok: true,
      data: added,
      message: "Paper added to project.",
    };
  } catch (err) {
    log.error("addProjectPaperAction failed", {
      error: err,
      groupId,
      projectId,
    });
    return mapActionError(err, "Unable to add paper right now.");
  }
}

export async function removeProjectPaperAction(
  formData: FormData,
): Promise<PaperActionResult> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "removeProjectPaperAction",
  });

  const groupId = getFormString(formData, "groupId");
  const projectId = getFormString(formData, "projectId") ?? "";
  const projectPaperId = getFormString(formData, "projectPaperId") ?? "";

  try {
    const session = await requireSession();
    const removed = await removePaperFromProject(
      projectId,
      projectPaperId,
      session.userId,
      groupId,
    );

    revalidatePaperPaths(removed.groupId, removed.projectId);

    return {
      ok: true,
      message: "Paper removed from project.",
    };
  } catch (err) {
    log.error("removeProjectPaperAction failed", {
      error: err,
      groupId,
      projectId,
      projectPaperId,
    });
    return mapActionError(err, "Unable to remove paper right now.");
  }
}

export async function updateProjectPaperNoteAction(
  _prevState: PaperActionResult | null,
  formData: FormData,
): Promise<PaperActionResult> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "updateProjectPaperNoteAction",
  });

  const groupId = getFormString(formData, "groupId");
  const projectId = getFormString(formData, "projectId") ?? "";
  const projectPaperId = getFormString(formData, "projectPaperId") ?? "";

  const parsed = updateProjectPaperSchema.safeParse({
    localSummaryNote: getFormString(formData, "localSummaryNote"),
    localTags: getFormListOrString(formData, "localTags"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the paper note details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const updated = await updateProjectPaperNote(
      projectId,
      projectPaperId,
      session.userId,
      groupId,
      parsed.data,
    );

    revalidatePaperPaths(
      updated.groupId,
      updated.projectId,
      updated.projectPaperId,
    );

    return {
      ok: true,
      message: "Paper notes updated.",
    };
  } catch (err) {
    log.error("updateProjectPaperNoteAction failed", {
      error: err,
      groupId,
      projectId,
      projectPaperId,
    });
    return mapActionError(err, "Unable to update paper notes right now.");
  }
}

export async function updateReadingStatusAction(
  _prevState: PaperActionResult<UpdateReadingStatusResult> | null,
  formData: FormData,
): Promise<PaperActionResult<UpdateReadingStatusResult>> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "updateReadingStatusAction",
  });

  const groupId = getFormString(formData, "groupId");
  const projectId = getFormString(formData, "projectId") ?? "";
  const projectPaperId = getFormString(formData, "projectPaperId") ?? "";

  const parsed = updateReadingStatusSchema.safeParse({
    status: getFormString(formData, "status"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please select a valid reading status.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const updated = await upsertReadingStatus(
      projectId,
      projectPaperId,
      session.userId,
      groupId,
      parsed.data,
    );

    revalidatePaperPaths(
      updated.groupId,
      updated.projectId,
      updated.projectPaperId,
    );

    return {
      ok: true,
      data: updated,
      message: "Reading status updated.",
    };
  } catch (err) {
    log.error("updateReadingStatusAction failed", {
      error: err,
      groupId,
      projectId,
      projectPaperId,
    });
    return mapActionError(err, "Unable to update reading status right now.");
  }
}
