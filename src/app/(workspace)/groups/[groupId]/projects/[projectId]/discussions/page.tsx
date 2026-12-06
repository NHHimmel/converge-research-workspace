import Link from "next/link";
import { redirect } from "next/navigation";
import { AvatarInitials } from "@/components/layout/avatar-initials";
import {
  EmptyState,
  ErrorState,
  PermissionDeniedState,
} from "@/components/layout/states";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { FilterForm } from "@/components/ui/filter-form";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";
import { AppError } from "@/lib/errors";
import {
  contributionTypeSchema,
  uuidSchema,
  type ContributionType,
} from "@/lib/validation/primitives";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { listProjectThreads } from "@/modules/discussions/service";
import { listProjectPapers } from "@/modules/papers/service";
import { getProjectOverview } from "@/modules/projects/service";
import { ProjectHeaderNav } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/_components/project-header-nav";
import {
  CONTRIBUTION_TYPE_OPTIONS,
  ThreadStatusBadge,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/discussion-badges";
import { LazyInlineMarkdownMath } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/lazy-markdown-content";

export const dynamic = "force-dynamic";

interface ProjectDiscussionsPageProps {
  params: Promise<{ groupId: string; projectId: string }>;
  searchParams: Promise<{
    paper?: string;
    type?: string;
    cursor?: string;
  }>;
}

function buildQueryHref(
  basePath: string,
  params: {
    paper?: string;
    type?: ContributionType;
    cursor?: string;
  },
): string {
  const search = new URLSearchParams();
  if (params.paper) {
    search.set("paper", params.paper);
  }
  if (params.type) {
    search.set("type", params.type);
  }
  if (params.cursor) {
    search.set("cursor", params.cursor);
  }
  const qs = search.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default async function ProjectDiscussionsPage({
  params,
  searchParams,
}: ProjectDiscussionsPageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin");
  }

  const { groupId, projectId } = await params;
  const { paper: rawPaper, type: rawType, cursor } = await searchParams;

  const parsedPaper = uuidSchema.safeParse(rawPaper);
  const paperFilter = parsedPaper.success ? parsedPaper.data : undefined;

  const parsedType = contributionTypeSchema.safeParse(rawType);
  const typeFilter = parsedType.success ? parsedType.data : undefined;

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

  const [papersRes, threadsRes] = await Promise.allSettled([
    listProjectPapers(projectId, session.userId, groupId, { limit: 50 }),
    listProjectThreads(projectId, session.userId, groupId, {
      ...(paperFilter ? { paper: paperFilter } : {}),
      ...(typeFilter ? { type: typeFilter } : {}),
      ...(cursor ? { cursor } : {}),
      limit: 20,
    }),
  ]);

  if (
    threadsRes.status === "rejected" &&
    threadsRes.reason instanceof AppError &&
    (threadsRes.reason.code === "NOT_FOUND" ||
      threadsRes.reason.code === "FORBIDDEN")
  ) {
    return <PermissionDeniedState backHref="/dashboard" />;
  }

  const { project } = overview;
  const projectBasePath = `/groups/${project.groupId}/projects/${project.id}`;
  const basePath = `${projectBasePath}/discussions`;
  const hasFilters = Boolean(paperFilter || typeFilter);

  const paperOptions =
    papersRes.status === "fulfilled" ? papersRes.value.items : [];
  const threadsPage =
    threadsRes.status === "fulfilled" ? threadsRes.value : null;

  return (
    <div className="space-y-6">
      <ProjectHeaderNav project={project} activeTab="discussions" />

      <FilterForm
        action={basePath}
        submitLabel="Apply"
        pendingLabel="Filtering..."
        resetHref={basePath}
        hasFilters={hasFilters}
        className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-2xs sm:flex-row sm:items-end"
      >
        <div className="flex-1">
          <label
            htmlFor="project-discussions-paper"
            className="mb-1 block text-xs font-medium text-ink-secondary"
          >
            Paper
          </label>
          <Select
            id="project-discussions-paper"
            name="paper"
            defaultValue={paperFilter ?? ""}
          >
            <option value="">All project papers</option>
            {paperOptions.map((paper) => (
              <option key={paper.projectPaperId} value={paper.projectPaperId}>
                {paper.title}
                {paper.year ? ` (${paper.year})` : ""}
              </option>
            ))}
          </Select>
        </div>

        <div className="sm:w-56">
          <label
            htmlFor="project-discussions-type"
            className="mb-1 block text-xs font-medium text-ink-secondary"
          >
            Type
          </label>
          <Select
            id="project-discussions-type"
            name="type"
            defaultValue={typeFilter ?? ""}
          >
            <option value="">All types</option>
            {CONTRIBUTION_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
      </FilterForm>

      {!threadsPage ? (
        <ErrorState
          title="Unable to load project discussions"
          description="Something went wrong while retrieving discussion threads. Please refresh and try again."
        />
      ) : threadsPage.items.length === 0 ? (
        <EmptyState
          title={
            hasFilters
              ? "No discussion threads match your filters"
              : "No discussion threads in this project yet"
          }
          description={
            hasFilters
              ? "Try clearing the paper or contribution type filter."
              : "Open any paper in this project to start the first structured discussion thread."
          }
          action={
            hasFilters ? (
              <Link
                href={basePath}
                className={buttonClasses({ variant: "secondary", size: "md" })}
              >
                Clear filters
              </Link>
            ) : (
              <Link
                href={`${projectBasePath}/papers`}
                className={buttonClasses({ variant: "primary", size: "md" })}
              >
                Browse project papers
              </Link>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="space-y-3">
            {threadsPage.items.map((thread) => (
              <Card
                key={thread.id}
                className="transition-all duration-150 hover:border-crimson-border hover:shadow-sm"
              >
                <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`${projectBasePath}/papers/${thread.projectPaperId}?thread=${thread.id}`}
                        className="text-sm font-semibold text-ink transition-colors hover:text-crimson hover:underline"
                      >
                        <LazyInlineMarkdownMath content={thread.title} />
                      </Link>
                      <ThreadStatusBadge isResolved={thread.isResolved} />
                    </div>
                    <p className="text-xs text-muted">
                      Paper:{" "}
                      <Link
                        href={`${projectBasePath}/papers/${thread.projectPaperId}`}
                        className="font-serif font-medium text-ink hover:text-crimson hover:underline"
                      >
                        {thread.paperTitle || "Untitled paper"}
                        {thread.paperYear ? ` (${thread.paperYear})` : ""}
                      </Link>
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <AvatarInitials
                          displayName={thread.createdBy.displayName}
                          avatarUrl={thread.createdBy.avatarUrl}
                          size="sm"
                          className="h-5 w-5 text-[10px]"
                        />
                        <span>Started by {thread.createdBy.displayName}</span>
                      </span>
                      <span aria-hidden="true">&middot;</span>
                      <span className="tabular-nums">
                        Updated {formatDate(thread.updatedAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-xs font-medium text-muted tabular-nums">
                      {thread.contributionCount}{" "}
                      {thread.contributionCount === 1 ? "note" : "notes"}
                    </span>
                    <Link
                      href={`${projectBasePath}/papers/${thread.projectPaperId}?thread=${thread.id}`}
                      className={buttonClasses({ variant: "secondary", size: "sm" })}
                    >
                      <span>Open</span>
                      <ChevronRightIcon className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {cursor || threadsPage.hasMore ? (
            <div className="flex items-center justify-between border-t border-border pt-4">
              {cursor ? (
                <Link
                  href={buildQueryHref(basePath, {
                    paper: paperFilter,
                    type: typeFilter,
                  })}
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <ChevronLeftIcon className="h-3.5 w-3.5" />
                  <span>First page</span>
                </Link>
              ) : (
                <span />
              )}
              {threadsPage.hasMore && threadsPage.nextCursor ? (
                <Link
                  href={buildQueryHref(basePath, {
                    paper: paperFilter,
                    type: typeFilter,
                    cursor: threadsPage.nextCursor,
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
