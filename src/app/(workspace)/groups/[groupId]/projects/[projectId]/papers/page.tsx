import Link from "next/link";
import { redirect } from "next/navigation";
import {
  EmptyState,
  ErrorState,
  PermissionDeniedState,
} from "@/components/layout/states";
import { buttonClasses } from "@/components/ui/button";
import { ConfirmActionForm } from "@/components/ui/confirm-action-form";
import { Input, Select } from "@/components/ui/field";
import { FilterForm } from "@/components/ui/filter-form";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";
import { AppError } from "@/lib/errors";
import {
  readingStatusSchema,
  verificationStateSchema,
  type ReadingStatus,
  type VerificationState,
} from "@/lib/validation/primitives";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { removeProjectPaperAction } from "@/modules/papers/actions";
import { listProjectPapers } from "@/modules/papers/service";
import { getProjectOverview } from "@/modules/projects/service";
import { ProjectHeaderNav } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/_components/project-header-nav";
import { AddPaperPanel } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/_components/add-paper-panel";
import { PaperRowCard } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/_components/paper-ui";

export const dynamic = "force-dynamic";

interface ProjectPapersPageProps {
  params: Promise<{ groupId: string; projectId: string }>;
  searchParams: Promise<{
    q?: string;
    verification?: string;
    readingStatus?: string;
    cursor?: string;
  }>;
}

function buildQueryHref(
  basePath: string,
  params: {
    q?: string;
    verification?: VerificationState;
    readingStatus?: ReadingStatus;
    cursor?: string;
  },
): string {
  const search = new URLSearchParams();
  if (params.q) {
    search.set("q", params.q);
  }
  if (params.verification) {
    search.set("verification", params.verification);
  }
  if (params.readingStatus) {
    search.set("readingStatus", params.readingStatus);
  }
  if (params.cursor) {
    search.set("cursor", params.cursor);
  }
  const qs = search.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export default async function ProjectPapersPage({
  params,
  searchParams,
}: ProjectPapersPageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin");
  }

  const { groupId, projectId } = await params;
  const {
    q: rawQ,
    verification: rawVerification,
    readingStatus: rawReadingStatus,
    cursor,
  } = await searchParams;
  const qFilter = rawQ?.trim() ? rawQ.trim().slice(0, 200) : undefined;
  const parsedVerification = verificationStateSchema.safeParse(rawVerification);
  const verificationFilter = parsedVerification.success
    ? parsedVerification.data
    : undefined;
  const parsedReadingStatus = readingStatusSchema.safeParse(rawReadingStatus);
  const readingStatusFilter = parsedReadingStatus.success
    ? parsedReadingStatus.data
    : undefined;

  let overview: Awaited<ReturnType<typeof getProjectOverview>> | null = null;
  try {
    overview = await getProjectOverview(projectId, session.userId, groupId);
  } catch (err) {
    if (
      err instanceof AppError &&
      (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")
    ) {
      return <PermissionDeniedState backHref="/dashboard" />;
    }
    throw err;
  }

  let papersPage: Awaited<ReturnType<typeof listProjectPapers>> | null = null;
  let listError = false;
  try {
    papersPage = await listProjectPapers(projectId, session.userId, groupId, {
      ...(qFilter ? { q: qFilter } : {}),
      ...(verificationFilter ? { verification: verificationFilter } : {}),
      ...(readingStatusFilter ? { readingStatus: readingStatusFilter } : {}),
      ...(cursor ? { cursor } : {}),
      limit: 20,
    });
  } catch (err) {
    if (
      err instanceof AppError &&
      (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")
    ) {
      return <PermissionDeniedState backHref="/dashboard" />;
    }
    listError = true;
  }

  const { project } = overview;
  const basePath = `/groups/${project.groupId}/projects/${project.id}/papers`;
  const hasFilters = Boolean(
    qFilter || verificationFilter || readingStatusFilter,
  );

  return (
    <div className="space-y-6">
      <ProjectHeaderNav project={project} activeTab="papers" />

      <AddPaperPanel projectId={project.id} groupId={project.groupId} />

      <FilterForm
        action={basePath}
        submitLabel="Apply"
        pendingLabel="Filtering..."
        resetHref={basePath}
        hasFilters={hasFilters}
        className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-2xs lg:flex-row lg:items-end"
      >
        <div className="flex-1">
          <label
            htmlFor="project-papers-q"
            className="mb-1 block text-xs font-medium text-ink-secondary"
          >
            Search papers
          </label>
          <Input
            id="project-papers-q"
            name="q"
            type="search"
            defaultValue={qFilter ?? ""}
            placeholder="Title, author, DOI, or arXiv ID..."
          />
        </div>

        <div className="lg:w-44">
          <label
            htmlFor="project-papers-verification"
            className="mb-1 block text-xs font-medium text-ink-secondary"
          >
            Source status
          </label>
          <Select
            id="project-papers-verification"
            name="verification"
            defaultValue={verificationFilter ?? ""}
          >
            <option value="">All sources</option>
            <option value="provider_verified">Verified</option>
            <option value="partial_unverified">Partial</option>
            <option value="manual_unverified">Manual</option>
            <option value="stale">Outdated</option>
          </Select>
        </div>

        <div className="lg:w-40">
          <label
            htmlFor="project-papers-reading-status"
            className="mb-1 block text-xs font-medium text-ink-secondary"
          >
            Reading status
          </label>
          <Select
            id="project-papers-reading-status"
            name="readingStatus"
            defaultValue={readingStatusFilter ?? ""}
          >
            <option value="">All statuses</option>
            <option value="unread">Unread</option>
            <option value="reading">Reading</option>
            <option value="read">Read</option>
            <option value="reviewed">Reviewed</option>
          </Select>
        </div>
      </FilterForm>

      {listError || !papersPage ? (
        <ErrorState
          title="Unable to load project papers"
          description="Something went wrong while loading this project's papers. Please refresh and try again."
        />
      ) : papersPage.items.length === 0 ? (
        <EmptyState
          title={
            hasFilters
              ? "No papers match your filters"
              : "No papers linked to this project yet"
          }
          description={
            hasFilters
              ? "Try clearing your search query or verification filter."
              : "Resolve a DOI or arXiv ID above, or add a paper manually to start building this project's library."
          }
          action={
            hasFilters ? (
              <Link
                href={basePath}
                className={buttonClasses({ variant: "secondary", size: "md" })}
              >
                Clear filters
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="space-y-3">
            {papersPage.items.map((paper) => (
              <PaperRowCard
                key={paper.projectPaperId}
                paper={paper}
                actions={
                  <ConfirmActionForm
                    triggerLabel="Remove"
                    triggerVariant="danger"
                    triggerSize="sm"
                    title={`Remove "${paper.title}"?`}
                    description="Removes this paper and its project notes from this project."
                    confirmLabel="Remove paper"
                    confirmPendingLabel="Removing..."
                    action={removeProjectPaperAction}
                    hiddenFields={{
                      groupId: paper.groupId,
                      projectId: paper.projectId,
                      projectPaperId: paper.projectPaperId,
                    }}
                  />
                }
              />
            ))}
          </div>

          {cursor || papersPage.hasMore ? (
            <div className="flex items-center justify-between border-t border-border pt-4">
              {cursor ? (
                <Link
                  href={buildQueryHref(basePath, {
                    q: qFilter,
                    verification: verificationFilter,
                    readingStatus: readingStatusFilter,
                  })}
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <ChevronLeftIcon className="h-3.5 w-3.5" />
                  <span>Previous</span>
                </Link>
              ) : (
                <span />
              )}
              {papersPage.hasMore && papersPage.nextCursor ? (
                <Link
                  href={buildQueryHref(basePath, {
                    q: qFilter,
                    verification: verificationFilter,
                    readingStatus: readingStatusFilter,
                    cursor: papersPage.nextCursor,
                  })}
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <span>Next</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
