"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/authz/guards";
import { AppError } from "@/lib/errors";
import { createRequestId, logger } from "@/lib/logging/logger";
import { formatZodErrors } from "@/lib/validation/primitives";
import {
  createProjectSchema,
  updateProjectSchema,
} from "@/modules/projects/schemas";
import {
  createProject,
  deleteProject,
  updateProject,
} from "@/modules/projects/service";
import type {
  ProjectActionResult,
  ProjectDetail,
} from "@/modules/projects/types";

function getFormString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" ? value : undefined;
}

function mapActionError(
  err: unknown,
  fallbackMessage: string,
): ProjectActionResult<never> {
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

export async function createProjectAction(
  _prevState: ProjectActionResult<ProjectDetail> | null,
  formData: FormData,
): Promise<ProjectActionResult<ProjectDetail>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "createProjectAction" });

  const groupId = getFormString(formData, "groupId") ?? "";
  const parsed = createProjectSchema.safeParse({
    title: getFormString(formData, "title"),
    description: getFormString(formData, "description"),
    researchObjectives: getFormString(formData, "researchObjectives"),
    status: getFormString(formData, "status") ?? "exploring",
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the project details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  let createdProjectId: string | null = null;
  let destinationGroupId = groupId;

  try {
    const session = await requireSession();
    const created = await createProject(groupId, session.userId, parsed.data);
    createdProjectId = created.id;
    destinationGroupId = created.groupId;

    revalidatePath(`/groups/${destinationGroupId}`);
    revalidatePath("/projects");
    revalidatePath("/dashboard");
  } catch (err) {
    log.error("createProjectAction failed", { error: err, groupId });
    return mapActionError(err, "Unable to create project right now.");
  }

  redirect(`/groups/${destinationGroupId}/projects/${createdProjectId}`);
}

export async function updateProjectAction(
  _prevState: ProjectActionResult<ProjectDetail> | null,
  formData: FormData,
): Promise<ProjectActionResult<ProjectDetail>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "updateProjectAction" });

  const groupId = getFormString(formData, "groupId") ?? "";
  const projectId = getFormString(formData, "projectId") ?? "";

  const parsed = updateProjectSchema.safeParse({
    title: getFormString(formData, "title"),
    description: getFormString(formData, "description"),
    researchObjectives: getFormString(formData, "researchObjectives"),
    status: getFormString(formData, "status"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the project details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const session = await requireSession();
    const updated = await updateProject(
      projectId,
      session.userId,
      groupId,
      parsed.data,
    );

    revalidatePath(`/groups/${updated.groupId}/projects/${updated.id}`);
    revalidatePath(`/groups/${updated.groupId}/projects/${updated.id}/settings`);
    revalidatePath(`/groups/${updated.groupId}`);
    revalidatePath("/projects");
    revalidatePath("/dashboard");

    return {
      ok: true,
      data: updated,
      message: "Project updated.",
    };
  } catch (err) {
    log.error("updateProjectAction failed", {
      error: err,
      groupId,
      projectId,
    });
    return mapActionError(err, "Unable to update project right now.");
  }
}

export async function deleteProjectAction(
  formData: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "deleteProjectAction" });

  const groupId = getFormString(formData, "groupId") ?? "";
  const projectId = getFormString(formData, "projectId") ?? "";
  let redirectGroupId = groupId;

  try {
    const session = await requireSession();
    const res = await deleteProject(projectId, session.userId, groupId);
    redirectGroupId = res.groupId;

    revalidatePath(`/groups/${redirectGroupId}`);
    revalidatePath("/projects");
    revalidatePath("/dashboard");
  } catch (err) {
    log.error("deleteProjectAction failed", {
      error: err,
      groupId,
      projectId,
    });
    return mapActionError(err, "Unable to delete project right now.");
  }

  redirect(`/groups/${redirectGroupId}?tab=projects`);
}
