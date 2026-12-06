import Link from "next/link";
import { redirect } from "next/navigation";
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
import { ConfirmActionForm } from "@/components/ui/confirm-action-form";
import { ChevronRightIcon } from "@/components/ui/icons";
import { AppError } from "@/lib/errors";
import type { GroupRole } from "@/lib/validation/primitives";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { deletePromotedCandidateAction } from "@/modules/discussions/actions";
import {
  listProjectPromotedCandidates,
  listProjectThreads,
} from "@/modules/discussions/service";
import type { PromotedCandidateDTO } from "@/modules/discussions/types";
import type { GroupActivityItem } from "@/modules/groups/types";
import { listProjectPapers } from "@/modules/papers/service";
import {
  READING_STATUS_LABELS,
  READING_STATUS_VARIANTS,
} from "@/modules/papers/types";
import { getProjectOverview } from "@/modules/projects/service";
import { ProjectHeaderNav } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/_components/project-header-nav";
import {
  CandidateTypeBadge,
  ContributionTypeBadge,
  EpistemicRoleBadge,
  ThreadStatusBadge,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/discussion-badges";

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

function describeProjectEvent(event: GroupActivityItem): string {
  const title =
    typeof event.metadata.title === "string" ? event.metadata.title : null;
  const verb =
    typeof event.metadata.verb === "string" ? event.metadata.verb : null;

  if (event.eventType === "project_updated") {
    if (verb === "created") {
      return title
        ? `${event.actorDisplayName} created project "${title}"`
        : `${event.actorDisplayName} created this project`;
    }
    return title
      ? `${event.actorDisplayName} updated "${title}"`
      : `${event.actorDisplayName} updated project details`;
  }
  if (event.eventType === "paper_added") {
    return title
      ? `${event.actorDisplayName} added paper "${title}"`
      : `${event.actorDisplayName} added a paper`;
  }
  if (event.eventType === "thread_created") {
    return title
      ? `${event.actorDisplayName} started thread "${title}"`
      : `${event.actorDisplayName} started a discussion thread`;
  }
  if (event.eventType === "contribution_posted") {
    const threadTitle =
      typeof event.metadata.thread_title === "string" &&
      event.metadata.thread_title.trim().length > 0
        ? event.metadata.thread_title
        : null;
    return threadTitle
      ? `${event.actorDisplayName} posted a contribution in "${threadTitle}"`
      : `${event.actorDisplayName} posted a contribution`;
  }
  return `${event.actorDisplayName} updated the project`;
}

function formatSourceAnchor(anchor: PromotedCandidateDTO["sourceAnchor"]): string | null {
  const parts: string[] = [];
  if (anchor.pageNumber !== null) {
    parts.push(`p. ${anchor.pageNumber}`);
  }
  if (anchor.sectionLabel) {
    const trimmed = anchor.sectionLabel.trim();
    parts.push(/^sec(tion)?\b/i.test(trimmed) ? trimmed : `Sec ${trimmed}`);
  }
  if (anchor.figureOrTableLabel) {
    parts.push(anchor.figureOrTableLabel.trim());
  }
  return parts.length > 0 ? parts.join(" · ") : null;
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

  const [overviewRes, papersRes, threadsRes, candidatesRes] =
    await Promise.allSettled([
      getProjectOverview(projectId, session.userId, groupId),
      listProjectPapers(projectId, session.userId, groupId, { limit: 5 }),
      listProjectThreads(projectId, session.userId, groupId, { limit: 5 }),
      listProjectPromotedCandidates(projectId, session.userId, groupId, {
        limit: 5,
      }),
    ]);

  if (overviewRes.status === "rejected") {
    if (isAuthzError(overviewRes.reason)) {
      return <PermissionDeniedState backHref="/dashboard" />;
    }
    throw overviewRes.reason;
  }

  for (const res of [papersRes, threadsRes, candidatesRes]) {
    if (res.status === "rejected" && isAuthzError(res.reason)) {
      return <PermissionDeniedState backHref="/dashboard" />;
    }
  }

  const { project, myRole, membersPreview, recentActivity, paperCount, threadCount } =
    overviewRes.value;
  const basePath = `/groups/${project.groupId}/projects/${project.id}`;
  const isAdminOrOwner = myRole === "owner" || myRole === "admin";

  const recentPapers =
    papersRes.status === "fulfilled" ? papersRes.value.items : null;
  const recentThreads =
    threadsRes.status === "fulfilled" ? threadsRes.value.items : null;
  const promotedCandidates =
    candidatesRes.status === "fulfilled" ? candidatesRes.value.items : null;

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
                            {thread.title}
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
              <CardTitle>Research Gaps &amp; Ideas</CardTitle>
              <CardDescription>
                Key gaps and ideas saved from paper discussions.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {promotedCandidates === null ? (
                <ErrorState
                  title="Unable to load research gaps & ideas"
                  description="Refresh to retry loading saved items."
                />
              ) : promotedCandidates.length === 0 ? (
                <p className="text-sm text-muted">
                  No saved gaps or ideas yet. Save any insightful note inside a
                  paper thread to surface it here.
                </p>
              ) : (
                <ul className="space-y-3">
                  {promotedCandidates.map((candidate) => {
                    const anchorText = formatSourceAnchor(candidate.sourceAnchor);
                    const provenanceHref =
                      candidate.projectPaperId && candidate.threadId
                        ? `${basePath}/papers/${candidate.projectPaperId}?thread=${candidate.threadId}#contribution-${candidate.sourceContributionId}`
                        : null;
                    const canDeleteCandidate =
                      candidate.createdBy.id === session.userId ||
                      isAdminOrOwner;

                    return (
                      <li
                        key={candidate.id}
                        className="rounded-md border border-border bg-canvas/80 p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <CandidateTypeBadge type={candidate.candidateType} />
                              <h3 className="text-sm font-semibold text-ink">
                                {candidate.title}
                              </h3>
                            </div>
                          </div>
                          {canDeleteCandidate ? (
                            <ConfirmActionForm
                              triggerLabel="Remove"
                              triggerVariant="ghost"
                              triggerSize="sm"
                              triggerClassName="text-red-700 hover:bg-red-50 hover:text-red-800"
                              title={`Remove "${candidate.title}"?`}
                              description="Removes this item from the project overview. The original discussion note stays intact."
                              confirmLabel="Remove"
                              confirmPendingLabel="Removing..."
                              action={deletePromotedCandidateAction}
                              hiddenFields={{
                                groupId: project.groupId,
                                projectId: project.id,
                                candidateId: candidate.id,
                                projectPaperId: candidate.projectPaperId,
                              }}
                            />
                          ) : null}
                        </div>

                        <p className="text-sm leading-relaxed text-ink-secondary whitespace-pre-line">
                          {candidate.summary}
                        </p>

                        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted">
                          <ContributionTypeBadge
                            type={candidate.sourceContributionType}
                          />
                          <EpistemicRoleBadge
                            role={candidate.sourceEpistemicRole}
                          />
                          <span>
                            From{" "}
                            <strong className="font-medium text-ink">
                              {candidate.sourceAuthorDisplayName}
                            </strong>
                          </span>
                          {anchorText ? (
                            <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-ink-secondary border border-border">
                              {anchorText}
                            </span>
                          ) : null}
                          {provenanceHref ? (
                            <Link
                              href={provenanceHref}
                              className={buttonClasses({
                                variant: "ghost",
                                size: "sm",
                                className: "ml-auto text-crimson hover:text-crimson-hover",
                              })}
                            >
                              <span>View in thread</span>
                              <ChevronRightIcon className="h-3.5 w-3.5" />
                            </Link>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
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
                        <span className="leading-snug text-ink">
                          {describeProjectEvent(event)}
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
