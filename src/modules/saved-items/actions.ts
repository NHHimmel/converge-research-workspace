"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/authz/guards";
import type { PageResult } from "@/lib/db/cursor";
import { AppError } from "@/lib/errors";
import { createRequestId, logger } from "@/lib/logging/logger";
import { formatZodErrors, uuidSchema } from "@/lib/validation/primitives";
import {
  createCategorySchema,
  removeSavedItemSchema,
  saveItemSchema,
  updateSavedItemSchema,
  type CreateCategoryInput,
  type RemoveSavedItemInput,
  type SaveItemInput,
  type UpdateSavedItemInput,
} from "@/modules/saved-items/schemas";
import {
  createCategory,
  listMySavedItems,
  listProjectSavedItems,
  removeSavedItem,
  saveItem,
  updateSavedItem,
} from "@/modules/saved-items/service";
import type {
  RemoveSavedItemResult,
  SavedCategoryDTO,
  SavedItemActionResult,
  SavedItemDTO,
} from "@/modules/saved-items/types";

function getFormString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" ? value : undefined;
}

function mapActionError(
  err: unknown,
  fallbackMessage: string,
): SavedItemActionResult<never> {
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

function revalidateSavedItemPaths(opts: {
  groupId?: string | null;
  projectId?: string | null;
  projectPaperId?: string | null;
}): void {
  revalidatePath("/saved");
  revalidatePath("/dashboard");

  const validGroupId =
    opts.groupId && uuidSchema.safeParse(opts.groupId).success
      ? opts.groupId
      : null;
  const validProjectId =
    opts.projectId && uuidSchema.safeParse(opts.projectId).success
      ? opts.projectId
      : null;
  const validProjectPaperId =
    opts.projectPaperId && uuidSchema.safeParse(opts.projectPaperId).success
      ? opts.projectPaperId
      : null;

  if (validGroupId && validProjectId) {
    revalidatePath(`/groups/${validGroupId}/projects/${validProjectId}`);
    revalidatePath(
      `/groups/${validGroupId}/projects/${validProjectId}/discussions`,
    );
    if (validProjectPaperId) {
      revalidatePath(
        `/groups/${validGroupId}/projects/${validProjectId}/papers/${validProjectPaperId}`,
      );
    } else {
      revalidatePath(
        `/groups/${validGroupId}/projects/${validProjectId}/papers`,
        "layout",
      );
    }
  } else {
    revalidatePath("/groups/[groupId]/projects/[projectId]", "page");
    revalidatePath(
      "/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]",
      "page",
    );
  }
}

export interface CreateCategoryActionInput extends CreateCategoryInput {
  groupId?: string;
  projectId?: string;
  projectPaperId?: string;
}

export async function createCategoryAction(
  input: CreateCategoryActionInput,
): Promise<SavedItemActionResult<SavedCategoryDTO>>;
export async function createCategoryAction(
  formData: FormData,
): Promise<SavedItemActionResult<SavedCategoryDTO>>;
export async function createCategoryAction(
  _prevState: SavedItemActionResult<SavedCategoryDTO> | null,
  formData: FormData,
): Promise<SavedItemActionResult<SavedCategoryDTO>>;
export async function createCategoryAction(
  inputOrPrevState:
    | CreateCategoryActionInput
    | FormData
    | SavedItemActionResult<SavedCategoryDTO>
    | null,
  maybeFormData?: FormData,
): Promise<SavedItemActionResult<SavedCategoryDTO>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "createCategoryAction" });

  let rawName: unknown;
  let groupId: string | undefined;
  let projectId: string | undefined;
  let projectPaperId: string | undefined;

  if (maybeFormData instanceof FormData) {
    rawName = getFormString(maybeFormData, "name");
    groupId = getFormString(maybeFormData, "groupId");
    projectId = getFormString(maybeFormData, "projectId");
    projectPaperId = getFormString(maybeFormData, "projectPaperId");
  } else if (inputOrPrevState instanceof FormData) {
    rawName = getFormString(inputOrPrevState, "name");
    groupId = getFormString(inputOrPrevState, "groupId");
    projectId = getFormString(inputOrPrevState, "projectId");
    projectPaperId = getFormString(inputOrPrevState, "projectPaperId");
  } else if (
    inputOrPrevState &&
    typeof inputOrPrevState === "object" &&
    "name" in inputOrPrevState
  ) {
    rawName = inputOrPrevState.name;
    groupId = inputOrPrevState.groupId;
    projectId = inputOrPrevState.projectId;
    projectPaperId = inputOrPrevState.projectPaperId;
  }

  const parsed = createCategorySchema.safeParse({ name: rawName });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please enter a valid category name.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const created = await createCategory(session.userId, parsed.data);

    revalidateSavedItemPaths({ groupId, projectId, projectPaperId });

    return {
      ok: true,
      data: created,
      message: "Category created.",
    };
  } catch (err) {
    log.error("createCategoryAction failed", { error: err });
    return mapActionError(err, "Unable to create category right now.");
  }
}

export async function saveItemAction(
  input: SaveItemInput,
): Promise<SavedItemActionResult<SavedItemDTO>>;
export async function saveItemAction(
  formData: FormData,
): Promise<SavedItemActionResult<SavedItemDTO>>;
export async function saveItemAction(
  _prevState: SavedItemActionResult<SavedItemDTO> | null,
  formData: FormData,
): Promise<SavedItemActionResult<SavedItemDTO>>;
export async function saveItemAction(
  inputOrPrevState:
    | SaveItemInput
    | FormData
    | SavedItemActionResult<SavedItemDTO>
    | null,
  maybeFormData?: FormData,
): Promise<SavedItemActionResult<SavedItemDTO>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "saveItemAction" });

  let rawPayload: Record<string, unknown> = {};

  if (maybeFormData instanceof FormData) {
    rawPayload = {
      groupId: getFormString(maybeFormData, "groupId"),
      projectId: getFormString(maybeFormData, "projectId"),
      sourceContributionId:
        getFormString(maybeFormData, "sourceContributionId") ??
        getFormString(maybeFormData, "contributionId"),
      categoryId: getFormString(maybeFormData, "categoryId"),
      title: getFormString(maybeFormData, "title"),
      summary: getFormString(maybeFormData, "summary"),
    };
  } else if (inputOrPrevState instanceof FormData) {
    rawPayload = {
      groupId: getFormString(inputOrPrevState, "groupId"),
      projectId: getFormString(inputOrPrevState, "projectId"),
      sourceContributionId:
        getFormString(inputOrPrevState, "sourceContributionId") ??
        getFormString(inputOrPrevState, "contributionId"),
      categoryId: getFormString(inputOrPrevState, "categoryId"),
      title: getFormString(inputOrPrevState, "title"),
      summary: getFormString(inputOrPrevState, "summary"),
    };
  } else if (
    inputOrPrevState &&
    typeof inputOrPrevState === "object" &&
    "sourceContributionId" in inputOrPrevState
  ) {
    rawPayload = { ...inputOrPrevState };
  }

  const parsed = saveItemSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the saved item details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const saved = await saveItem(session.userId, parsed.data);

    revalidateSavedItemPaths({
      groupId: saved.groupId,
      projectId: saved.projectId,
      projectPaperId: saved.projectPaperId || null,
    });

    return {
      ok: true,
      data: saved,
      message: "Saved to your private notes.",
    };
  } catch (err) {
    log.error("saveItemAction failed", {
      error: err,
      projectId: parsed.data.projectId,
      sourceContributionId: parsed.data.sourceContributionId,
    });
    return mapActionError(err, "Unable to save this item right now.");
  }
}

export async function updateSavedItemAction(
  input: UpdateSavedItemInput,
): Promise<SavedItemActionResult<SavedItemDTO>>;
export async function updateSavedItemAction(
  formData: FormData,
): Promise<SavedItemActionResult<SavedItemDTO>>;
export async function updateSavedItemAction(
  _prevState: SavedItemActionResult<SavedItemDTO> | null,
  formData: FormData,
): Promise<SavedItemActionResult<SavedItemDTO>>;
export async function updateSavedItemAction(
  inputOrPrevState:
    | UpdateSavedItemInput
    | FormData
    | SavedItemActionResult<SavedItemDTO>
    | null,
  maybeFormData?: FormData,
): Promise<SavedItemActionResult<SavedItemDTO>> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "updateSavedItemAction",
  });

  let rawPayload: Record<string, unknown> = {};

  if (maybeFormData instanceof FormData) {
    rawPayload = {
      savedItemId: getFormString(maybeFormData, "savedItemId"),
      categoryId: getFormString(maybeFormData, "categoryId"),
      title: getFormString(maybeFormData, "title"),
      summary: getFormString(maybeFormData, "summary"),
    };
  } else if (inputOrPrevState instanceof FormData) {
    rawPayload = {
      savedItemId: getFormString(inputOrPrevState, "savedItemId"),
      categoryId: getFormString(inputOrPrevState, "categoryId"),
      title: getFormString(inputOrPrevState, "title"),
      summary: getFormString(inputOrPrevState, "summary"),
    };
  } else if (
    inputOrPrevState &&
    typeof inputOrPrevState === "object" &&
    "savedItemId" in inputOrPrevState
  ) {
    rawPayload = { ...inputOrPrevState };
  }

  const parsed = updateSavedItemSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the saved item details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const updated = await updateSavedItem(session.userId, parsed.data);

    revalidateSavedItemPaths({
      groupId: updated.groupId,
      projectId: updated.projectId,
      projectPaperId: updated.projectPaperId || null,
    });

    return {
      ok: true,
      data: updated,
      message: "Saved item updated.",
    };
  } catch (err) {
    log.error("updateSavedItemAction failed", {
      error: err,
      savedItemId: parsed.data.savedItemId,
    });
    return mapActionError(err, "Unable to update saved item right now.");
  }
}

export async function removeSavedItemAction(
  input: RemoveSavedItemInput,
): Promise<SavedItemActionResult<RemoveSavedItemResult>>;
export async function removeSavedItemAction(
  formData: FormData,
): Promise<SavedItemActionResult<RemoveSavedItemResult>>;
export async function removeSavedItemAction(
  _prevState: SavedItemActionResult<RemoveSavedItemResult> | null,
  formData: FormData,
): Promise<SavedItemActionResult<RemoveSavedItemResult>>;
export async function removeSavedItemAction(
  inputOrPrevState:
    | RemoveSavedItemInput
    | FormData
    | SavedItemActionResult<RemoveSavedItemResult>
    | null,
  maybeFormData?: FormData,
): Promise<SavedItemActionResult<RemoveSavedItemResult>> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "removeSavedItemAction",
  });

  let rawSavedItemId: unknown;

  if (maybeFormData instanceof FormData) {
    rawSavedItemId = getFormString(maybeFormData, "savedItemId");
  } else if (inputOrPrevState instanceof FormData) {
    rawSavedItemId = getFormString(inputOrPrevState, "savedItemId");
  } else if (
    inputOrPrevState &&
    typeof inputOrPrevState === "object" &&
    "savedItemId" in inputOrPrevState
  ) {
    rawSavedItemId = inputOrPrevState.savedItemId;
  }

  const parsed = removeSavedItemSchema.safeParse({
    savedItemId: rawSavedItemId,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Invalid saved item identifier.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const removed = await removeSavedItem(
      session.userId,
      parsed.data.savedItemId,
    );

    revalidateSavedItemPaths({
      groupId: removed.groupId,
      projectId: removed.projectId,
      projectPaperId: removed.projectPaperId,
    });

    return {
      ok: true,
      data: removed,
      message: "Saved item removed.",
    };
  } catch (err) {
    log.error("removeSavedItemAction failed", {
      error: err,
      savedItemId: parsed.data.savedItemId,
    });
    return mapActionError(err, "Unable to remove saved item right now.");
  }
}

export async function loadMoreProjectSavedItemsAction(input: {
  groupId?: string;
  projectId: string;
  cursor: string;
  categoryId?: string;
  limit?: number;
}): Promise<SavedItemActionResult<PageResult<SavedItemDTO>>> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "loadMoreProjectSavedItemsAction",
  });

  try {
    const session = await requireSession();
    const page = await listProjectSavedItems(
      input.projectId,
      session.userId,
      input.groupId,
      {
        cursor: input.cursor,
        limit: input.limit ?? 5,
        ...(input.categoryId ? { categoryId: input.categoryId } : {}),
      },
    );

    return {
      ok: true,
      data: page,
    };
  } catch (err) {
    log.error("loadMoreProjectSavedItemsAction failed", {
      error: err,
      projectId: input.projectId,
    });
    return mapActionError(err, "Unable to load more saved items right now.");
  }
}

export async function loadMoreMySavedItemsAction(input: {
  cursor: string;
  categoryId?: string;
  projectId?: string;
  limit?: number;
}): Promise<SavedItemActionResult<PageResult<SavedItemDTO>>> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "loadMoreMySavedItemsAction",
  });

  try {
    const session = await requireSession();
    const page = await listMySavedItems(session.userId, {
      cursor: input.cursor,
      limit: input.limit ?? 20,
      ...(input.categoryId ? { categoryId: input.categoryId } : {}),
      ...(input.projectId ? { projectId: input.projectId } : {}),
    });

    return {
      ok: true,
      data: page,
    };
  } catch (err) {
    log.error("loadMoreMySavedItemsAction failed", { error: err });
    return mapActionError(err, "Unable to load more saved items right now.");
  }
}
