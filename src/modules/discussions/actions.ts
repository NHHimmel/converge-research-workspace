"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/authz/guards";
import { AppError } from "@/lib/errors";
import { createRequestId, logger } from "@/lib/logging/logger";
import type { PageResult } from "@/lib/db/cursor";
import {
  formatZodErrors,
  type ContributionType,
  type EpistemicRole,
} from "@/lib/validation/primitives";
import {
  createThreadSchema,
  editContributionSchema,
  postContributionSchema,
  promoteContributionSchema,
  softDeleteContributionSchema,
  updateThreadSchema,
  updateThreadTitleSchema,
} from "@/modules/discussions/schemas";
import {
  createThread,
  deletePromotedCandidate,
  editContribution,
  listThreadContributions,
  postContribution,
  promoteContribution,
  softDeleteContribution,
  updateThread,
} from "@/modules/discussions/service";
import type {
  ContributionItemDTO,
  DeletePromotedCandidateResult,
  DiscussionActionResult,
  PromotedCandidateDTO,
  RootContributionDTO,
  ThreadListItemDTO,
} from "@/modules/discussions/types";

function getFormString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" ? value : undefined;
}

function mapActionError(
  err: unknown,
  fallbackMessage: string,
): DiscussionActionResult<never> {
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

function revalidateDiscussionPaths(
  groupId: string,
  projectId: string,
  projectPaperId?: string,
): void {
  if (projectPaperId) {
    revalidatePath(
      `/groups/${groupId}/projects/${projectId}/papers/${projectPaperId}`,
    );
  } else {
    revalidatePath(`/groups/${groupId}/projects/${projectId}/papers`, "layout");
  }
  revalidatePath(`/groups/${groupId}/projects/${projectId}/discussions`);
  revalidatePath(`/groups/${groupId}/projects/${projectId}`);
  revalidatePath("/dashboard");
}

function extractFormData<T>(
  prevStateOrFormData: DiscussionActionResult<T> | FormData | null,
  maybeFormData?: FormData,
): FormData {
  if (prevStateOrFormData instanceof FormData) {
    return prevStateOrFormData;
  }
  if (maybeFormData instanceof FormData) {
    return maybeFormData;
  }
  return new FormData();
}

export async function createThreadAction(
  _prevState: DiscussionActionResult<ThreadListItemDTO> | null,
  formData: FormData,
): Promise<DiscussionActionResult<ThreadListItemDTO>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "createThreadAction" });

  const groupId = getFormString(formData, "groupId") ?? "";
  const projectId = getFormString(formData, "projectId") ?? "";
  const projectPaperId = getFormString(formData, "projectPaperId") ?? "";

  const parsed = createThreadSchema.safeParse({
    title: getFormString(formData, "title"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the discussion thread title.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const created = await createThread(
      projectId,
      projectPaperId,
      session.userId,
      groupId,
      parsed.data,
    );

    revalidateDiscussionPaths(groupId, created.projectId, created.projectPaperId);

    return {
      ok: true,
      data: created,
      message: "Discussion thread created.",
    };
  } catch (err) {
    log.error("createThreadAction failed", {
      error: err,
      groupId,
      projectId,
      projectPaperId,
    });
    return mapActionError(err, "Unable to create discussion thread right now.");
  }
}

export async function updateThreadAction(
  _prevState: DiscussionActionResult<ThreadListItemDTO> | null,
  formData: FormData,
): Promise<DiscussionActionResult<ThreadListItemDTO>> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "updateThreadAction",
  });

  const groupId = getFormString(formData, "groupId") ?? "";
  const projectId = getFormString(formData, "projectId") ?? "";
  const threadId = getFormString(formData, "threadId") ?? "";

  const parsed = updateThreadTitleSchema.safeParse({
    title: getFormString(formData, "title"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the discussion thread title.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const updated = await updateThread(
      projectId,
      threadId,
      session.userId,
      groupId,
      { title: parsed.data.title },
    );

    revalidateDiscussionPaths(groupId, updated.projectId, updated.projectPaperId);

    return {
      ok: true,
      data: updated,
      message: "Discussion thread updated.",
    };
  } catch (err) {
    log.error("updateThreadAction failed", {
      error: err,
      groupId,
      projectId,
      threadId,
    });
    return mapActionError(err, "Unable to update discussion thread right now.");
  }
}

export async function toggleThreadResolvedAction(
  formData: FormData,
): Promise<DiscussionActionResult<ThreadListItemDTO>>;
export async function toggleThreadResolvedAction(
  _prevState: DiscussionActionResult<ThreadListItemDTO> | null,
  formData: FormData,
): Promise<DiscussionActionResult<ThreadListItemDTO>>;
export async function toggleThreadResolvedAction(
  prevStateOrFormData: DiscussionActionResult<ThreadListItemDTO> | FormData | null,
  maybeFormData?: FormData,
): Promise<DiscussionActionResult<ThreadListItemDTO>> {
  const formData = extractFormData(prevStateOrFormData, maybeFormData);
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "toggleThreadResolvedAction",
  });

  const groupId = getFormString(formData, "groupId") ?? "";
  const projectId = getFormString(formData, "projectId") ?? "";
  const threadId = getFormString(formData, "threadId") ?? "";
  const rawIsResolved = getFormString(formData, "isResolved");
  const isResolved =
    rawIsResolved === "true"
      ? true
      : rawIsResolved === "false"
        ? false
        : rawIsResolved;

  const parsed = updateThreadSchema.safeParse({
    title: getFormString(formData, "title"),
    isResolved,
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Invalid thread update details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const updated = await updateThread(
      projectId,
      threadId,
      session.userId,
      groupId,
      parsed.data,
    );

    revalidateDiscussionPaths(groupId, updated.projectId, updated.projectPaperId);

    return {
      ok: true,
      data: updated,
      message: updated.isResolved
        ? "Thread marked as resolved."
        : "Thread reopened.",
    };
  } catch (err) {
    log.error("toggleThreadResolvedAction failed", {
      error: err,
      groupId,
      projectId,
      threadId,
    });
    return mapActionError(err, "Unable to update thread status right now.");
  }
}

export async function postContributionAction(
  formData: FormData,
): Promise<DiscussionActionResult<ContributionItemDTO>>;
export async function postContributionAction(
  _prevState: DiscussionActionResult<ContributionItemDTO> | null,
  formData: FormData,
): Promise<DiscussionActionResult<ContributionItemDTO>>;
export async function postContributionAction(
  prevStateOrFormData:
    | DiscussionActionResult<ContributionItemDTO>
    | FormData
    | null,
  maybeFormData?: FormData,
): Promise<DiscussionActionResult<ContributionItemDTO>> {
  const formData = extractFormData(prevStateOrFormData, maybeFormData);
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "postContributionAction" });

  const groupId = getFormString(formData, "groupId") ?? "";
  const projectId = getFormString(formData, "projectId") ?? "";
  const threadId = getFormString(formData, "threadId") ?? "";
  const projectPaperId = getFormString(formData, "projectPaperId");

  const parsed = postContributionSchema.safeParse({
    parentId: getFormString(formData, "parentId"),
    contributionType: getFormString(formData, "contributionType"),
    epistemicRole: getFormString(formData, "epistemicRole"),
    body: getFormString(formData, "body"),
    pageNumber: getFormString(formData, "pageNumber"),
    sectionLabel: getFormString(formData, "sectionLabel"),
    figureOrTableLabel: getFormString(formData, "figureOrTableLabel"),
    passageQuote: getFormString(formData, "passageQuote"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check your contribution details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const created = await postContribution(
      projectId,
      threadId,
      session.userId,
      groupId,
      parsed.data,
    );

    try {
      revalidateDiscussionPaths(groupId, projectId, projectPaperId);
    } catch (revalidateErr) {
      log.warn("revalidateDiscussionPaths failed after posting contribution", {
        error: revalidateErr,
        groupId,
        projectId,
        threadId,
      });
    }

    return {
      ok: true,
      data: created,
      message: created.parentId ? "Reply posted." : "Contribution posted.",
    };
  } catch (err) {
    log.error("postContributionAction failed", {
      error: err,
      groupId,
      projectId,
      threadId,
    });
    return mapActionError(err, "Unable to post contribution right now.");
  }
}

export async function editContributionAction(
  _prevState: DiscussionActionResult<ContributionItemDTO> | null,
  formData: FormData,
): Promise<DiscussionActionResult<ContributionItemDTO>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "editContributionAction" });

  const groupId = getFormString(formData, "groupId") ?? "";
  const projectId = getFormString(formData, "projectId") ?? "";
  const contributionId = getFormString(formData, "contributionId") ?? "";
  const projectPaperId = getFormString(formData, "projectPaperId");

  const parsed = editContributionSchema.safeParse({
    contributionType: getFormString(formData, "contributionType"),
    epistemicRole: getFormString(formData, "epistemicRole"),
    body: getFormString(formData, "body"),
    pageNumber: getFormString(formData, "pageNumber"),
    sectionLabel: getFormString(formData, "sectionLabel"),
    figureOrTableLabel: getFormString(formData, "figureOrTableLabel"),
    passageQuote: getFormString(formData, "passageQuote"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check your edited contribution.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const updated = await editContribution(
      projectId,
      contributionId,
      session.userId,
      groupId,
      parsed.data,
    );

    revalidateDiscussionPaths(groupId, projectId, projectPaperId);

    return {
      ok: true,
      data: updated,
      message: "Contribution updated.",
    };
  } catch (err) {
    log.error("editContributionAction failed", {
      error: err,
      groupId,
      projectId,
      contributionId,
    });
    return mapActionError(err, "Unable to update contribution right now.");
  }
}

export async function softDeleteContributionAction(
  formData: FormData,
): Promise<DiscussionActionResult<ContributionItemDTO>>;
export async function softDeleteContributionAction(
  _prevState: DiscussionActionResult<ContributionItemDTO> | null,
  formData: FormData,
): Promise<DiscussionActionResult<ContributionItemDTO>>;
export async function softDeleteContributionAction(
  prevStateOrFormData:
    | DiscussionActionResult<ContributionItemDTO>
    | FormData
    | null,
  maybeFormData?: FormData,
): Promise<DiscussionActionResult<ContributionItemDTO>> {
  const formData = extractFormData(prevStateOrFormData, maybeFormData);
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "softDeleteContributionAction",
  });

  const groupId = getFormString(formData, "groupId") ?? "";
  const projectId = getFormString(formData, "projectId") ?? "";
  const contributionId = getFormString(formData, "contributionId") ?? "";
  const projectPaperId = getFormString(formData, "projectPaperId");

  const parsed = softDeleteContributionSchema.safeParse({
    reason: getFormString(formData, "reason"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the deletion reason.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const deleted = await softDeleteContribution(
      projectId,
      contributionId,
      session.userId,
      groupId,
      parsed.data,
    );

    revalidateDiscussionPaths(groupId, projectId, projectPaperId);

    return {
      ok: true,
      data: deleted,
      message: "Contribution deleted.",
    };
  } catch (err) {
    log.error("softDeleteContributionAction failed", {
      error: err,
      groupId,
      projectId,
      contributionId,
    });
    return mapActionError(err, "Unable to delete contribution right now.");
  }
}

export async function promoteContributionAction(
  _prevState: DiscussionActionResult<PromotedCandidateDTO> | null,
  formData: FormData,
): Promise<DiscussionActionResult<PromotedCandidateDTO>> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "promoteContributionAction",
  });

  const groupId = getFormString(formData, "groupId") ?? "";
  const projectId = getFormString(formData, "projectId") ?? "";
  const contributionId = getFormString(formData, "contributionId") ?? "";

  const parsed = promoteContributionSchema.safeParse({
    candidateType: getFormString(formData, "candidateType"),
    title: getFormString(formData, "title"),
    summary: getFormString(formData, "summary"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the promoted candidate details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const promoted = await promoteContribution(
      projectId,
      contributionId,
      session.userId,
      groupId,
      parsed.data,
    );

    revalidateDiscussionPaths(
      groupId,
      promoted.projectId,
      promoted.projectPaperId,
    );

    return {
      ok: true,
      data: promoted,
      message: "Contribution promoted.",
    };
  } catch (err) {
    log.error("promoteContributionAction failed", {
      error: err,
      groupId,
      projectId,
      contributionId,
    });
    return mapActionError(err, "Unable to promote contribution right now.");
  }
}

export async function deletePromotedCandidateAction(
  formData: FormData,
): Promise<DiscussionActionResult<DeletePromotedCandidateResult>>;
export async function deletePromotedCandidateAction(
  _prevState: DiscussionActionResult<DeletePromotedCandidateResult> | null,
  formData: FormData,
): Promise<DiscussionActionResult<DeletePromotedCandidateResult>>;
export async function deletePromotedCandidateAction(
  prevStateOrFormData:
    | DiscussionActionResult<DeletePromotedCandidateResult>
    | FormData
    | null,
  maybeFormData?: FormData,
): Promise<DiscussionActionResult<DeletePromotedCandidateResult>> {
  const formData = extractFormData(prevStateOrFormData, maybeFormData);
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "deletePromotedCandidateAction",
  });

  const groupId = getFormString(formData, "groupId") ?? "";
  const projectId = getFormString(formData, "projectId") ?? "";
  const candidateId = getFormString(formData, "candidateId") ?? "";
  const projectPaperId = getFormString(formData, "projectPaperId");

  try {
    const session = await requireSession();
    const deleted = await deletePromotedCandidate(
      projectId,
      candidateId,
      session.userId,
      groupId,
    );

    revalidateDiscussionPaths(
      deleted.groupId,
      deleted.projectId,
      projectPaperId,
    );

    return {
      ok: true,
      data: deleted,
      message: "Promoted candidate removed.",
    };
  } catch (err) {
    log.error("deletePromotedCandidateAction failed", {
      error: err,
      groupId,
      projectId,
      candidateId,
    });
    return mapActionError(err, "Unable to remove promoted candidate right now.");
  }
}

export async function loadMoreContributionsAction(input: {
  groupId: string;
  projectId: string;
  threadId: string;
  cursor: string;
  type?: ContributionType;
  epistemic?: EpistemicRole;
}): Promise<DiscussionActionResult<PageResult<RootContributionDTO>>> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "loadMoreContributionsAction",
  });

  try {
    const session = await requireSession();
    const page = await listThreadContributions(
      input.projectId,
      input.threadId,
      session.userId,
      input.groupId,
      {
        cursor: input.cursor,
        limit: 25,
        ...(input.type ? { type: input.type } : {}),
        ...(input.epistemic ? { epistemic: input.epistemic } : {}),
      },
    );

    return {
      ok: true,
      data: page,
    };
  } catch (err) {
    log.error("loadMoreContributionsAction failed", {
      error: err,
      groupId: input.groupId,
      projectId: input.projectId,
      threadId: input.threadId,
    });
    return mapActionError(err, "Unable to load more notes right now.");
  }
}
