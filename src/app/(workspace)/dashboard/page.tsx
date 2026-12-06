import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, ErrorState } from "@/components/layout/states";
import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  BookOpenIcon,
  ChevronRightIcon,
  MessageSquareIcon,
  PlusIcon,
} from "@/components/ui/icons";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ProjectStatus } from "@/lib/validation/primitives";
import {
  getCurrentUserProfile,
  getOptionalSessionUser,
  isMinimalProfileComplete,
} from "@/modules/auth/service";
import {
  acceptPendingInviteAction,
  declinePendingInviteAction,
} from "@/modules/groups/actions";
import {
  listMyGroups,
  listPendingInvitesForVerifiedUser,
  listRecentActivityForUser,
} from "@/modules/groups/service";
import type {
  GroupActivityItem,
  UserPendingInviteItem,
} from "@/modules/groups/types";
import { listMyProjects } from "@/modules/projects/service";
import type { ProjectListItem } from "@/modules/projects/types";

export const dynamic = "force-dynamic";

const PROJECT_STATUS_META: Record<
  ProjectStatus,
  { label: string; variant: BadgeVariant }
> = {
  exploring: { label: "Exploring", variant: "neutral" },
  literature_review: { label: "Lit Review", variant: "accent" },
  research_planning: { label: "Planning", variant: "warning" },
  experimentation: { label: "Experimentation", variant: "accent" },
  completed: { label: "Completed", variant: "success" },
};

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(date);
}

function describeActivityEvent(event: GroupActivityItem): string {
  const title =
    typeof event.metadata.title === "string" ? event.metadata.title : null;
  const verb =
    typeof event.metadata.verb === "string" ? event.metadata.verb : null;

  switch (event.eventType) {
    case "member_joined":
      return `${event.actorDisplayName} joined the group`;
    case "paper_added":
      return title
        ? `${event.actorDisplayName} added paper "${title}"`
        : `${event.actorDisplayName} added a paper`;
    case "thread_created":
      return title
        ? `${event.actorDisplayName} started thread "${title}"`
        : `${event.actorDisplayName} started a discussion thread`;
    case "contribution_posted":
      return `${event.actorDisplayName} posted a note`;
    case "project_updated":
      if (verb === "created") {
        return title
          ? `${event.actorDisplayName} created project "${title}"`
          : `${event.actorDisplayName} created a project`;
      }
      return title
        ? `${event.actorDisplayName} updated project "${title}"`
        : `${event.actorDisplayName} updated a project`;
  }
}

export default async function DashboardPage() {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin");
  }

  let profile = null;
  let pendingInvites: UserPendingInviteItem[] = [];
  let projects: ProjectListItem[] = [];
  let hasAnyGroups = false;
  let recentActivity: GroupActivityItem[] = [];
  let projectsLoadFailed = false;
  let activityLoadFailed = false;

  const [
    profileResult,
    invitesResult,
    groupsResult,
    projectsResult,
    activityResult,
  ] = await Promise.allSettled([
    getCurrentUserProfile(session.userId),
    listPendingInvitesForVerifiedUser(
      session.userId,
      session.email,
      session.emailVerifiedAt,
    ),
    listMyGroups(session.userId, { limit: 1 }),
    listMyProjects(session.userId, { limit: 6 }),
    listRecentActivityForUser(session.userId, 20),
  ]);

  if (profileResult.status === "fulfilled") {
    profile = profileResult.value;
  }
  if (invitesResult.status === "fulfilled") {
    pendingInvites = invitesResult.value;
  }
  if (groupsResult.status === "fulfilled") {
    hasAnyGroups = groupsResult.value.items.length > 0;
  }
  if (projectsResult.status === "fulfilled") {
    projects = projectsResult.value.items;
    if (projects.length > 0) {
      hasAnyGroups = true;
    }
  } else {
    projectsLoadFailed = true;
  }
  if (activityResult.status === "fulfilled") {
    recentActivity = activityResult.value;
  } else {
    activityLoadFailed = true;
  }

  const needsOnboarding = !isMinimalProfileComplete(profile);
  const needsVerification = !session.emailVerifiedAt;
  const hasNextActions =
    needsOnboarding ||
    needsVerification ||
    pendingInvites.length > 0 ||
    (!hasAnyGroups && !projectsLoadFailed);

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Your groups, active projects, and latest activity."
        actions={
          <Link
            href="/groups/new"
            className={buttonClasses({ variant: "primary", size: "sm" })}
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>New Group</span>
          </Link>
        }
      />

      <section aria-labelledby="next-steps-heading" className="mb-6">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle id="next-steps-heading" as="h2">
              Action items
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 pt-0">
            {needsVerification ? (
              <Alert variant="warning" title="Email verification required">
                <p>
                  Verify your email before accepting group invitations.{" "}
                  <Link
                    href="/settings"
                    className="font-medium text-crimson underline hover:no-underline"
                  >
                    Verify in Settings
                  </Link>
                  .
                </p>
              </Alert>
            ) : null}

            {needsOnboarding ? (
              <Alert variant="info" title="Complete your profile">
                <p>
                  Add your display name so teammates recognize your notes.{" "}
                  <Link
                    href="/onboarding"
                    className="font-medium text-crimson underline hover:no-underline"
                  >
                    Finish profile
                  </Link>
                  .
                </p>
              </Alert>
            ) : null}

            {pendingInvites.length > 0 ? (
              <ul className="divide-y divide-border rounded-md border border-border bg-canvas/60">
                {pendingInvites.map((invite) => (
                  <li
                    key={invite.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-ink">
                          {invite.groupName}
                        </p>
                        <Badge variant="accent" dot>
                          {invite.role === "admin" ? "Admin" : "Member"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        Invited by {invite.inviterDisplayName} · Expires{" "}
                        <span className="tabular-nums">
                          {formatShortDate(invite.expiresAt)}
                        </span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <form action={acceptPendingInviteAction}>
                        <input
                          type="hidden"
                          name="invitationId"
                          value={invite.id}
                        />
                        <SubmitButton
                          variant="primary"
                          size="sm"
                          pendingLabel="Accepting..."
                        >
                          Accept
                        </SubmitButton>
                      </form>
                      <form action={declinePendingInviteAction}>
                        <input
                          type="hidden"
                          name="invitationId"
                          value={invite.id}
                        />
                        <SubmitButton
                          variant="secondary"
                          size="sm"
                          pendingLabel="Declining..."
                        >
                          Decline
                        </SubmitButton>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}

            {!hasAnyGroups && !projectsLoadFailed ? (
              <div className="flex flex-col gap-3 rounded-md border border-border bg-canvas p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium text-ink">
                    Start with a research group
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    Create your first group or ask a teammate for an invite link.
                  </p>
                </div>
                <Link
                  href="/groups/new"
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  <span>Create group</span>
                </Link>
              </div>
            ) : null}

            {!hasNextActions ? (
              <p className="text-sm text-muted">
                All caught up — no pending invitations or setup tasks.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        <section
          aria-labelledby="working-on-heading"
          className="lg:col-span-7"
        >
          <div className="mb-3 flex items-center justify-between">
            <h2
              id="working-on-heading"
              className="font-serif text-lg font-semibold tracking-tight text-ink"
            >
              Active Projects
            </h2>
            <Link
              href="/projects"
              className={buttonClasses({ variant: "secondary", size: "sm" })}
            >
              <span>All Projects</span>
              <ChevronRightIcon className="h-3.5 w-3.5" />
            </Link>
          </div>

          {projectsLoadFailed ? (
            <ErrorState
              title="Unable to load projects"
              description="We could not retrieve your active projects right now."
            />
          ) : !hasAnyGroups ? (
            <EmptyState
              title="Create your first research group"
              description="Private groups organize your team, projects, and paper discussions."
              action={
                <Link
                  href="/groups/new"
                  className={buttonClasses({ variant: "primary", size: "sm" })}
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  <span>New Group</span>
                </Link>
              }
            />
          ) : projects.length === 0 ? (
            <EmptyState
              title="No active projects yet"
              description="Open a research group to create your first project."
              action={
                <Link
                  href="/groups"
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <span>Browse Groups</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              }
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {projects.map((project) => {
                const statusMeta = PROJECT_STATUS_META[project.status];
                return (
                  <Card
                    key={project.id}
                    className="group relative flex flex-col justify-between transition-all duration-150 hover:border-crimson-border hover:shadow-sm"
                  >
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <CardTitle as="h3" className="text-sm font-semibold">
                          <Link
                            href={`/groups/${project.groupId}/projects/${project.id}`}
                            className="transition-colors after:absolute after:inset-0 group-hover:text-crimson focus-visible:outline-none"
                          >
                            {project.title}
                          </Link>
                        </CardTitle>
                        <Badge variant={statusMeta.variant} dot>
                          {statusMeta.label}
                        </Badge>
                      </div>
                      {project.groupName ? (
                        <p className="text-xs font-medium text-muted">
                          {project.groupName}
                        </p>
                      ) : null}
                    </CardHeader>
                    <CardContent className="pt-1">
                      {project.description ? (
                        <p className="line-clamp-2 text-xs leading-relaxed text-muted">
                          {project.description}
                        </p>
                      ) : null}
                      <div className="mt-3 flex items-center gap-3 text-xs text-muted tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <BookOpenIcon className="h-3.5 w-3.5 text-muted/80" />
                          {project.paperCount}{" "}
                          {project.paperCount === 1 ? "paper" : "papers"}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageSquareIcon className="h-3.5 w-3.5 text-muted/80" />
                          {project.threadCount}{" "}
                          {project.threadCount === 1 ? "thread" : "threads"}
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </section>

        <section aria-labelledby="changed-heading" className="lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2
              id="changed-heading"
              className="font-serif text-lg font-semibold tracking-tight text-ink"
            >
              Recent Activity
            </h2>
            <Link
              href="/groups"
              className={buttonClasses({ variant: "secondary", size: "sm" })}
            >
              <span>All Groups</span>
              <ChevronRightIcon className="h-3.5 w-3.5" />
            </Link>
          </div>

          {activityLoadFailed ? (
            <ErrorState
              title="Unable to load recent activity"
              description="Recent group events could not be loaded right now."
            />
          ) : (
            <Card className="overflow-hidden border-border">
              <CardContent className="p-0">
                {recentActivity.length === 0 ? (
                  <div className="p-6 text-center">
                    <p className="text-sm text-muted">
                      No recent group activity yet.
                    </p>
                  </div>
                ) : (
                  <div className="max-h-[24rem] overflow-y-auto overscroll-contain scroll-smooth">
                    <ul className="divide-y divide-border/80">
                      {recentActivity.map((event) => {
                        const targetHref = event.projectId
                          ? `/groups/${event.groupId}/projects/${event.projectId}`
                          : `/groups/${event.groupId}`;

                        return (
                          <li key={event.id}>
                            <Link
                              href={targetHref}
                              className="block px-5 py-3.5 transition-colors hover:bg-crimson-tint/60"
                            >
                              <p className="text-sm leading-snug text-ink">
                                {describeActivityEvent(event)}
                              </p>
                              <p className="mt-1 text-xs text-muted">
                                {event.groupName ? `${event.groupName} · ` : ""}
                                <span className="tabular-nums">
                                  {formatShortDate(event.createdAt)}
                                </span>
                              </p>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </section>
      </div>
    </div>
  );
}
