import Link from "next/link";
import { redirect } from "next/navigation";
import { AvatarInitials } from "@/components/layout/avatar-initials";
import { PageHeader } from "@/components/layout/page-header";
import {
  EmptyState,
  PermissionDeniedState,
} from "@/components/layout/states";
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
import {
  BookOpenIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MessageSquareIcon,
} from "@/components/ui/icons";
import {
  segmentedContainerClasses,
  segmentedItemClasses,
} from "@/components/ui/segmented-control";
import { canManageTargetRole } from "@/lib/authz/guards";
import { AppError } from "@/lib/errors";
import {
  projectStatusSchema,
  type GroupRole,
  type ProjectStatus,
} from "@/lib/validation/primitives";
import { getOptionalSessionUser } from "@/modules/auth/service";
import {
  deleteGroupAction,
  leaveGroupAction,
  removeMemberAction,
  revokeInviteAction,
} from "@/modules/groups/actions";
import {
  getGroupWorkspace,
  listGroupActivity,
  listGroupAuditLogs,
  listGroupInvitations,
  listGroupMembers,
} from "@/modules/groups/service";
import type { GroupActivityItem, GroupDetail } from "@/modules/groups/types";
import { listGroupProjects } from "@/modules/projects/service";
import { CreateProjectForm } from "@/app/(workspace)/groups/[groupId]/_components/create-project-form";
import {
  EditGroupForm,
  TransferOwnershipForm,
} from "@/app/(workspace)/groups/[groupId]/_components/group-settings-forms";
import { InviteMemberForm } from "@/app/(workspace)/groups/[groupId]/_components/invite-member-form";
import { MemberRoleForm } from "@/app/(workspace)/groups/[groupId]/_components/member-role-form";

export const dynamic = "force-dynamic";

interface GroupWorkspacePageProps {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<{ tab?: string; status?: string; cursor?: string }>;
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

const STATUS_LABELS: Record<ProjectStatus, string> = {
  exploring: "Exploring",
  literature_review: "Literature Review",
  research_planning: "Research Planning",
  experimentation: "Experimentation",
  completed: "Completed",
};

const STATUS_VARIANTS: Record<ProjectStatus, BadgeVariant> = {
  exploring: "neutral",
  literature_review: "accent",
  research_planning: "warning",
  experimentation: "accent",
  completed: "success",
};

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function describeActivityEvent(event: GroupActivityItem): string {
  const title =
    typeof event.metadata.title === "string" ? event.metadata.title : null;
  const verb =
    typeof event.metadata.verb === "string" ? event.metadata.verb : null;

  switch (event.eventType) {
    case "member_joined":
      return `${event.actorDisplayName} joined the group`;
    case "project_updated":
      if (verb === "created") {
        return title
          ? `${event.actorDisplayName} created project "${title}"`
          : `${event.actorDisplayName} created a project`;
      }
      return title
        ? `${event.actorDisplayName} updated project "${title}"`
        : `${event.actorDisplayName} updated a project`;
    case "paper_added":
      return `${event.actorDisplayName} added a paper`;
    case "thread_created":
      return `${event.actorDisplayName} started a discussion thread`;
    case "contribution_posted":
      return `${event.actorDisplayName} posted a contribution`;
  }
}

export default async function GroupWorkspacePage({
  params,
  searchParams,
}: GroupWorkspacePageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin");
  }

  const { groupId } = await params;
  const { tab: rawTab, status: rawStatus, cursor } = await searchParams;

  let group: GroupDetail | null = null;
  try {
    group = await getGroupWorkspace(groupId, session.userId);
  } catch (err) {
    if (err instanceof AppError && (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")) {
      return <PermissionDeniedState backHref="/dashboard" />;
    }
    throw err;
  }

  const isAdminOrOwner = group.myRole === "owner" || group.myRole === "admin";
  const activeTab =
    rawTab === "members" || rawTab === "activity" || rawTab === "settings"
      ? rawTab
      : "projects";

  if (activeTab === "settings" && !isAdminOrOwner) {
    return (
      <PermissionDeniedState
        backHref={`/groups/${group.id}`}
        backLabel="Back to Group"
      />
    );
  }

  const parsedStatus = projectStatusSchema.safeParse(rawStatus);
  const statusFilter = parsedStatus.success ? parsedStatus.data : undefined;

  const tabs: Array<{ key: string; label: string }> = [
    { key: "projects", label: "Projects" },
    { key: "members", label: "Members" },
    { key: "activity", label: "Activity" },
    ...(isAdminOrOwner ? [{ key: "settings", label: "Settings" }] : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={group.name}
        description={
          group.description ?? "Private research group."
        }
        breadcrumbs={[
          { label: "Groups", href: "/groups" },
          { label: group.name },
        ]}
        badge={
          <div className="flex items-center gap-2">
            <Badge variant="neutral">Private</Badge>
            <Badge variant={ROLE_VARIANTS[group.myRole]}>
              {ROLE_LABELS[group.myRole]}
            </Badge>
          </div>
        }
      />

      <nav
        aria-label="Group workspace sections"
        className="flex flex-wrap gap-1 border-b border-border"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <Link
              key={tab.key}
              href={`/groups/${group.id}?tab=${tab.key}`}
              aria-current={isActive ? "page" : undefined}
              className={[
                "-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition-colors",
                isActive
                  ? "border-crimson text-crimson"
                  : "border-transparent text-muted hover:border-border-strong hover:text-ink",
              ].join(" ")}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {activeTab === "projects" ? (
        <ProjectsTabSection
          group={group}
          userId={session.userId}
          statusFilter={statusFilter}
          cursor={cursor}
        />
      ) : null}

      {activeTab === "members" ? (
        <MembersTabSection
          group={group}
          userId={session.userId}
          isAdminOrOwner={isAdminOrOwner}
        />
      ) : null}

      {activeTab === "activity" ? (
        <ActivityTabSection
          groupId={group.id}
          userId={session.userId}
          cursor={cursor}
        />
      ) : null}

      {activeTab === "settings" && isAdminOrOwner ? (
        <SettingsTabSection
          group={group}
          userId={session.userId}
          cursor={cursor}
        />
      ) : null}
    </div>
  );
}

async function ProjectsTabSection({
  group,
  userId,
  statusFilter,
  cursor,
}: {
  group: GroupDetail;
  userId: string;
  statusFilter: ProjectStatus | undefined;
  cursor: string | undefined;
}) {
  const projectsPage = await listGroupProjects(group.id, userId, {
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(cursor ? { cursor } : {}),
    limit: 20,
  });

  const statusOptions: Array<{ value: ProjectStatus | undefined; label: string }> = [
    { value: undefined, label: "All" },
    { value: "exploring", label: "Exploring" },
    { value: "literature_review", label: "Lit Review" },
    { value: "research_planning", label: "Planning" },
    { value: "experimentation", label: "Experimentation" },
    { value: "completed", label: "Completed" },
  ];

  return (
    <section className="space-y-5" aria-label="Group projects">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div
          role="navigation"
          aria-label="Filter by project status"
          className={segmentedContainerClasses()}
        >
          {statusOptions.map((opt) => {
            const selected = statusFilter === opt.value;
            const href = opt.value
              ? `/groups/${group.id}?tab=projects&status=${opt.value}`
              : `/groups/${group.id}?tab=projects`;
            return (
              <Link
                key={opt.label}
                href={href}
                aria-current={selected ? "page" : undefined}
                className={segmentedItemClasses(selected)}
              >
                {opt.label}
              </Link>
            );
          })}
        </div>

        <CreateProjectForm groupId={group.id} />
      </div>

      {projectsPage.items.length === 0 ? (
        <EmptyState
          title={
            statusFilter
              ? "No projects match this status"
              : "No projects in this group yet"
          }
          description="Create a research project to organize literature, objectives, and team discussions."
          action={
            statusFilter ? (
              <Link
                href={`/groups/${group.id}?tab=projects`}
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                Reset status filter
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            {projectsPage.items.map((project) => (
              <Card
                key={project.id}
                className="group relative flex flex-col justify-between transition-all duration-150 hover:border-crimson-border hover:shadow-sm"
              >
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="min-w-0 truncate">
                      <Link
                        href={`/groups/${group.id}/projects/${project.id}`}
                        className="transition-colors after:absolute after:inset-0 group-hover:text-crimson focus-visible:outline-none"
                      >
                        {project.title}
                      </Link>
                    </CardTitle>
                    <Badge variant={STATUS_VARIANTS[project.status]}>
                      {STATUS_LABELS[project.status]}
                    </Badge>
                  </div>
                  <CardDescription className="line-clamp-2 min-h-[2.75rem]">
                    {project.description ?? "No project description added yet."}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-3">
                  <div className="flex items-center justify-between border-t border-border/70 pt-3 text-xs text-muted">
                    <div className="flex items-center gap-3 tabular-nums">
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
                    <span className="inline-flex items-center gap-1 font-medium text-crimson">
                      <span>Open</span>
                      <ChevronRightIcon className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {cursor || projectsPage.hasMore ? (
            <div className="flex items-center justify-between border-t border-border pt-4">
              {cursor ? (
                <Link
                  href={
                    statusFilter
                      ? `/groups/${group.id}?tab=projects&status=${statusFilter}`
                      : `/groups/${group.id}?tab=projects`
                  }
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <ChevronLeftIcon className="h-3.5 w-3.5" />
                  <span>First page</span>
                </Link>
              ) : (
                <span />
              )}
              {projectsPage.hasMore && projectsPage.nextCursor ? (
                <Link
                  href={`/groups/${group.id}?tab=projects${
                    statusFilter ? `&status=${statusFilter}` : ""
                  }&cursor=${encodeURIComponent(projectsPage.nextCursor)}`}
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <span>Next</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

async function MembersTabSection({
  group,
  userId,
  isAdminOrOwner,
}: {
  group: GroupDetail;
  userId: string;
  isAdminOrOwner: boolean;
}) {
  const [members, invitations] = await Promise.all([
    listGroupMembers(group.id, userId),
    isAdminOrOwner
      ? listGroupInvitations(group.id, userId)
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      {isAdminOrOwner ? (
        <Card>
          <CardHeader>
            <CardTitle>Invite member</CardTitle>
            <CardDescription>
              Create a single-use invitation link, optionally tied to an email.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <InviteMemberForm groupId={group.id} />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Group members ({members.length})</CardTitle>
              <CardDescription>
                Active members of this research group.
              </CardDescription>
            </div>

            {group.myRole === "owner" ? (
              <p className="text-xs text-muted">
                Transfer ownership in Settings before leaving this group.
              </p>
            ) : (
              <ConfirmActionForm
                triggerLabel="Leave group"
                triggerVariant="secondary"
                triggerSize="sm"
                title="Leave this research group?"
                description="Your access to all projects and notifications in this group will be revoked immediately. You will need a new invitation to rejoin."
                confirmLabel="Leave group"
                confirmPendingLabel="Leaving..."
                action={leaveGroupAction}
                hiddenFields={{ groupId: group.id }}
              />
            )}
          </div>
        </CardHeader>

        <CardContent>
          <div className="divide-y divide-border">
            {members.map((member) => {
              const isSelf = member.userId === userId;
              const canRemove =
                !isSelf && canManageTargetRole(group.myRole, member.role);

              return (
                <div
                  key={member.userId}
                  className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <AvatarInitials
                      displayName={member.displayName}
                      avatarUrl={member.avatarUrl}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-medium text-ink">
                          {member.displayName}
                          {isSelf ? " (you)" : ""}
                        </p>
                        <Badge variant={ROLE_VARIANTS[member.role]}>
                          {ROLE_LABELS[member.role]}
                        </Badge>
                      </div>
                      <p className="truncate text-xs text-muted">
                        {[member.academicLevel, member.institution]
                          .filter(Boolean)
                          .join(" · ") || "Research collaborator"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {group.myRole === "owner" &&
                    !isSelf &&
                    member.role !== "owner" ? (
                      <MemberRoleForm
                        groupId={group.id}
                        targetUserId={member.userId}
                        currentRole={member.role}
                        memberName={member.displayName}
                      />
                    ) : null}

                    {canRemove ? (
                      <ConfirmActionForm
                        triggerLabel="Remove"
                        triggerVariant="danger"
                        triggerSize="sm"
                        title={`Remove ${member.displayName}?`}
                        description="Removing this member revokes their access immediately and purges their unread and historical notifications for this group."
                        confirmLabel="Remove member"
                        confirmPendingLabel="Removing..."
                        action={removeMemberAction}
                        hiddenFields={{
                          groupId: group.id,
                          targetUserId: member.userId,
                        }}
                      />
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {isAdminOrOwner ? (
        <Card>
          <CardHeader>
            <CardTitle>Pending invitations ({invitations.length})</CardTitle>
            <CardDescription>
              Single-use invitations awaiting response.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {invitations.length === 0 ? (
              <p className="text-sm text-muted">
                No pending invitations right now.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {invitations.map((invite) => (
                  <div
                    key={invite.id}
                    className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-ink">
                          {invite.invitedEmail ?? "Open invite link (single-use)"}
                        </span>
                        <Badge
                          variant={
                            invite.role === "admin" ? "accent" : "neutral"
                          }
                        >
                          {invite.role === "admin" ? "Admin" : "Member"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted tabular-nums">
                        Expires {formatTimestamp(invite.expiresAt)}
                      </p>
                    </div>

                    <ConfirmActionForm
                      triggerLabel="Revoke"
                      triggerVariant="secondary"
                      triggerSize="sm"
                      title="Revoke this invitation?"
                      description="This single-use link will be invalidated immediately and can no longer be accepted."
                      confirmLabel="Revoke invitation"
                      confirmPendingLabel="Revoking..."
                      action={revokeInviteAction}
                      hiddenFields={{
                        groupId: group.id,
                        invitationId: invite.id,
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

async function ActivityTabSection({
  groupId,
  userId,
  cursor,
}: {
  groupId: string;
  userId: string;
  cursor: string | undefined;
}) {
  const activityPage = await listGroupActivity(groupId, userId, {
    ...(cursor ? { cursor } : {}),
    limit: 20,
  });

  if (activityPage.items.length === 0) {
    return (
      <EmptyState
        title="No group activity yet"
        description="Project updates and new member joins will appear here."
      />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Group activity</CardTitle>
        <CardDescription>
          Chronological log of recent updates across this research group.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="max-h-[24rem] overflow-y-auto overscroll-contain scroll-smooth rounded-md border border-border bg-canvas/40">
          <ul className="divide-y divide-border/80">
            {activityPage.items.map((event) => (
              <li
                key={event.id}
                className="flex flex-col gap-1 px-4 py-3 transition-colors hover:bg-surface/80 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="text-sm text-ink">
                  {event.projectId ? (
                    <Link
                      href={`/groups/${groupId}/projects/${event.projectId}`}
                      className="hover:underline"
                    >
                      {describeActivityEvent(event)}
                    </Link>
                  ) : (
                    <span>{describeActivityEvent(event)}</span>
                  )}
                </div>
                <span className="shrink-0 text-xs text-muted tabular-nums">
                  {formatTimestamp(event.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {cursor || activityPage.hasMore ? (
          <div className="flex items-center justify-between border-t border-border pt-4">
            {cursor ? (
              <Link
                href={`/groups/${groupId}?tab=activity`}
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                Newest events
              </Link>
            ) : (
              <span />
            )}
            {activityPage.hasMore && activityPage.nextCursor ? (
              <Link
                href={`/groups/${groupId}?tab=activity&cursor=${encodeURIComponent(
                  activityPage.nextCursor,
                )}`}
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                <span>Older events</span>
                <ChevronRightIcon className="h-3.5 w-3.5" />
              </Link>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

async function SettingsTabSection({
  group,
  userId,
  cursor,
}: {
  group: GroupDetail;
  userId: string;
  cursor: string | undefined;
}) {
  const [auditPage, members] = await Promise.all([
    listGroupAuditLogs(group.id, userId, {
      ...(cursor ? { cursor } : {}),
      limit: 20,
    }),
    group.myRole === "owner"
      ? listGroupMembers(group.id, userId)
      : Promise.resolve([]),
  ]);

  const transferCandidates = members.filter(
    (m) => m.userId !== userId && m.role !== "owner",
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Group settings</CardTitle>
          <CardDescription>
            Update the group name and description visible to members.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EditGroupForm group={group} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Security audit log</CardTitle>
          <CardDescription>
            Recorded membership, invitation, role, and ownership actions for this
            group.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {auditPage.items.length === 0 ? (
            <p className="text-sm text-muted">No audit entries recorded yet.</p>
          ) : (
            <div className="divide-y divide-border">
              {auditPage.items.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-col gap-1 py-2.5 text-sm first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <span className="font-mono text-xs font-medium text-ink">
                      {entry.action}
                    </span>
                    <span className="ml-2 text-xs text-muted">
                      by {entry.actorDisplayName ?? "System"}
                      {entry.targetDisplayName
                        ? ` · ${entry.targetDisplayName}`
                        : ""}
                    </span>
                  </div>
                  <span className="text-xs text-muted tabular-nums">
                    {formatTimestamp(entry.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {cursor || auditPage.hasMore ? (
            <div className="flex items-center justify-between border-t border-border pt-4">
              {cursor ? (
                <Link
                  href={`/groups/${group.id}?tab=settings`}
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  Newest entries
                </Link>
              ) : (
                <span />
              )}
              {auditPage.hasMore && auditPage.nextCursor ? (
                <Link
                  href={`/groups/${group.id}?tab=settings&cursor=${encodeURIComponent(
                    auditPage.nextCursor,
                  )}`}
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <span>Older entries</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {group.myRole === "owner" ? (
        <Card className="border-red-200">
          <CardHeader>
            <CardTitle>Owner controls</CardTitle>
            <CardDescription>
              Transfer ownership to another active member or permanently delete this
              research group.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="border-b border-border pb-6">
              <h3 className="mb-3 text-sm font-semibold text-ink">
                Transfer ownership
              </h3>
              <TransferOwnershipForm
                groupId={group.id}
                candidates={transferCandidates}
              />
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-red-900">
                  Delete group
                </h3>
                <p className="text-xs text-muted">
                  Permanently deletes this group, all projects, invitations, and
                  member records.
                </p>
              </div>
              <ConfirmActionForm
                triggerLabel="Delete group"
                triggerVariant="danger"
                triggerSize="sm"
                title={`Delete "${group.name}"?`}
                description="This action permanently deletes the group and all projects inside it. This cannot be undone."
                confirmLabel="Delete group permanently"
                confirmPendingLabel="Deleting..."
                action={deleteGroupAction}
                hiddenFields={{ groupId: group.id }}
              />
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Leave group</CardTitle>
          <CardDescription>
            {group.myRole === "owner"
              ? "As the group owner, transfer ownership or delete the group before leaving."
              : "Leave this private research group and revoke your access."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {group.myRole === "owner" ? (
            <p className="text-sm text-muted">
              The sole group owner cannot leave. Transfer ownership to another
              active member or delete the group first in Owner controls above.
            </p>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted">
                Your access to all projects, papers, discussions, and
                notifications in this group will be revoked immediately.
              </p>
              <ConfirmActionForm
                triggerLabel="Leave group"
                triggerVariant="secondary"
                triggerSize="sm"
                title="Leave this research group?"
                description="Your access to all projects and notifications in this group will be revoked immediately. You will need a new invitation to rejoin."
                confirmLabel="Leave group"
                confirmPendingLabel="Leaving..."
                action={leaveGroupAction}
                hiddenFields={{ groupId: group.id }}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
