import Link from "next/link";
import { redirect } from "next/navigation";
import { ActivityEventText } from "@/components/layout/activity-text";
import { AvatarInitials } from "@/components/layout/avatar-initials";
import { ErrorState, PermissionDeniedState } from "@/components/layout/states";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChevronRightIcon } from "@/components/ui/icons";
import { AppError } from "@/lib/errors";
import type { GroupRole } from "@/lib/validation/primitives";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { listProjectThreads } from "@/modules/discussions/service";
import { listProjectPapers } from "@/modules/papers/service";
import {
  READING_STATUS_LABELS,
  READING_STATUS_VARIANTS,
} from "@/modules/papers/types";
import { getProjectOverview } from "@/modules/projects/service";
import { listProjectSavedItems } from "@/modules/saved-items/service";
import { ProjectHeaderNav } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/_components/project-header-nav";
import { ProjectSavedItemsList } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/_components/project-saved-items-card";
import { ThreadStatusBadge } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/discussion-badges";
import { LazyInlineMarkdownMath } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/lazy-markdown-content";

export const dynamic = "force-dynamic";

interface ProjectOverviewPageProps {
  params: Promise<{ groupId: string; projectId: string }>;
}

const ROLE_LABELS: Record<GroupRole, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

const ROLE_VARIANTS: Record<GroupRole, BadgeVariant> = {
  owner: "accent",
  admin: "success",
  member: "neutral",
};

function formatTimestamp(iso: string): string {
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

function isAuthzError(err: unknown): boolean {
  return (
    err instanceof AppError &&
    (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")
  );
}

export default async function ProjectOverviewPage({
  params,
}: ProjectOverviewPageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin");
  }

  const { groupId, projectId } = await params;

  const [overviewRes, papersRes, threadsRes, savedItemsRes] =
    await Promise.allSettled([
      getProjectOverview(projectId, session.userId, groupId),
      listProjectPapers(projectId, session.userId, groupId, { limit: 5 }),
      listProjectThreads(projectId, session.userId, groupId, { limit: 5 }),
      listProjectSavedItems(projectId, session.userId, groupId, {
        limit: 4,
      }),
    ]);

  if (overviewRes.status === "rejected") {
    if (isAuthzError(overviewRes.reason)) {
      return <PermissionDeniedState backHref="/dashboard" />;
    }
    throw overviewRes.reason;
  }

  for (const res of [papersRes, threadsRes, savedItemsRes]) {
    if (res.status === "rejected" && isAuthzError(res.reason)) {
      return <PermissionDeniedState backHref="/dashboard" />;
    }
  }

  const { project, membersPreview, recentActivity, paperCount, threadCount } =
    overviewRes.value;
  const basePath = `/groups/${project.groupId}/projects/${project.id}`;

  const recentPapers =
    papersRes.status === "fulfilled" ? papersRes.value.items : null;
  const recentThreads =
    threadsRes.status === "fulfilled" ? threadsRes.value.items : null;
  const savedItemsPage =
    savedItemsRes.status === "fulfilled" ? savedItemsRes.value : null;

  return (
    <div className="space-y-6">
      <ProjectHeaderNav project={project} activeTab="overview" />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Research Objectives</CardTitle>
            </CardHeader>
            <CardContent>
              {project.researchObjectives ? (
                <p className="whitespace-pre-line text-sm leading-relaxed text-ink">
                  {project.researchObjectives}
                </p>
              ) : (
                <p className="text-sm text-muted">
                  No objectives added yet. Set them in{" "}
                  <Link
                    href={`${basePath}/settings`}
                    className="font-medium text-crimson underline hover:text-crimson-hover"
                  >
                    Settings
                  </Link>
                  .
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Recent Papers</CardTitle>
                <Link
                  href={`${basePath}/papers`}
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <span>All Papers ({paperCount})</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              </div>
            </CardHeader>
            <CardContent>
              {recentPapers === null ? (
                <ErrorState
                  title="Unable to load recent papers"
                  description="Refresh to retry loading project papers."
                />
              ) : recentPapers.length === 0 ? (
                <p className="text-sm text-muted">
                  No papers added yet.{" "}
                  <Link
                    href={`${basePath}/papers`}
                    className="font-medium text-crimson underline hover:text-crimson-hover"
                  >
                    Add a paper
                  </Link>{" "}
                  to get started.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {recentPapers.map((paper) => (
                    <li
                      key={paper.projectPaperId}
                      className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <Link
                          href={`${basePath}/papers/${paper.projectPaperId}`}
                          className="block font-serif text-sm font-semibold text-ink transition-colors hover:text-crimson hover:underline"
                        >
                          {paper.title}
                        </Link>
                        <p className="truncate text-xs text-muted">
                          {paper.authorsSummary || "Authors not listed"}
                          {paper.year ? ` (${paper.year})` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge
                          variant={READING_STATUS_VARIANTS[paper.myReadingStatus]}
                        >
                          {READING_STATUS_LABELS[paper.myReadingStatus]}
                        </Badge>
                        <Badge variant="neutral" className="tabular-nums">
                          {paper.threadCount}{" "}
                          {paper.threadCount === 1 ? "thread" : "threads"}
                        </Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Recent Discussions</CardTitle>
                <Link
                  href={`${basePath}/discussions`}
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <span>All Discussions ({threadCount})</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              </div>
            </CardHeader>
            <CardContent>
              {recentThreads === null ? (
                <ErrorState
                  title="Unable to load recent discussions"
                  description="Refresh to retry loading discussion threads."
                />
              ) : recentThreads.length === 0 ? (
                <p className="text-sm text-muted">
                  No discussions yet. Open any paper in{" "}
                  <Link
                    href={`${basePath}/papers`}
                    className="font-medium text-crimson underline hover:text-crimson-hover"
                  >
                    Papers
                  </Link>{" "}
                  to start a thread.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {recentThreads.map((thread) => (
                    <li
                      key={thread.id}
                      className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`${basePath}/papers/${thread.projectPaperId}?thread=${thread.id}`}
                            className="text-sm font-medium text-ink transition-colors hover:text-crimson hover:underline"
                          >
                            <LazyInlineMarkdownMath content={thread.title} />
                          </Link>
                          <ThreadStatusBadge isResolved={thread.isResolved} />
                        </div>
                        <p className="truncate text-xs text-muted">
                          {thread.paperTitle}
                          {thread.paperYear ? ` (${thread.paperYear})` : ""} ·{" "}
                          Started by {thread.createdBy.displayName}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 text-xs text-muted tabular-nums">
                        <span>
                          {thread.contributionCount}{" "}
                          {thread.contributionCount === 1
                            ? "note"
                            : "notes"}
                        </span>
                        <span>{formatTimestamp(thread.updatedAt)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <CardTitle>Saved</CardTitle>
                    <span className="inline-flex items-center rounded-full border border-border bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
                      Private
                    </span>
                  </div>
                  <CardDescription className="mt-1">
                    Your private saved notes from discussions in this project.
                  </CardDescription>
                </div>
                <Link
                  href="/saved"
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <span>View all</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              </div>
            </CardHeader>
            <CardContent>
              {savedItemsPage === null ? (
                <ErrorState
                  title="Unable to load saved notes"
                  description="Refresh to retry loading your saved items."
                />
              ) : (
                <ProjectSavedItemsList
                  groupId={project.groupId}
                  projectId={project.id}
                  initialItems={savedItemsPage.items}
                  initialNextCursor={savedItemsPage.nextCursor}
                  initialHasMore={savedItemsPage.hasMore}
                />
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Members</CardTitle>
                <Link
                  href={`${basePath}/members`}
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <span>All Members</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              </div>
              <CardDescription>
                Members of {project.groupName}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {membersPreview.map((member) => (
                <div
                  key={member.userId}
                  className="flex items-center justify-between gap-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <AvatarInitials
                      displayName={member.displayName}
                      avatarUrl={member.avatarUrl}
                      size="sm"
                    />
                    <span className="truncate text-sm font-medium text-ink">
                      {member.displayName}
                    </span>
                  </div>
                  <Badge variant={ROLE_VARIANTS[member.role]}>
                    {ROLE_LABELS[member.role]}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent activity</CardTitle>
              <CardDescription>Latest events in this project.</CardDescription>
            </CardHeader>
            <CardContent>
              {recentActivity.length === 0 ? (
                <p className="text-sm text-muted">
                  No recent project activity yet.
                </p>
              ) : (
                <div className="max-h-[22rem] overflow-y-auto overscroll-contain scroll-smooth rounded-md border border-border bg-canvas/40">
                  <ul className="divide-y divide-border/80 text-sm">
                    {recentActivity.map((event) => (
                      <li
                        key={event.id}
                        className="flex flex-col gap-0.5 px-3.5 py-2.5 transition-colors hover:bg-surface/80"
                      >
                        <span className="line-clamp-2 font-normal leading-normal text-ink">
                          <ActivityEventText event={event} scope="project" />
                        </span>
                        <span className="text-xs text-muted tabular-nums">
                          {formatTimestamp(event.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
