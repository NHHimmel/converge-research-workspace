import Link from "next/link";
import { redirect } from "next/navigation";
import { AvatarInitials } from "@/components/layout/avatar-initials";
import { PermissionDeniedState } from "@/components/layout/states";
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
import { listGroupMembers } from "@/modules/groups/service";
import { getProjectOverview } from "@/modules/projects/service";
import { ProjectHeaderNav } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/_components/project-header-nav";

export const dynamic = "force-dynamic";

interface ProjectMembersPageProps {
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

export default async function ProjectMembersPage({
  params,
}: ProjectMembersPageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin");
  }

  const { groupId, projectId } = await params;

  let overview: Awaited<ReturnType<typeof getProjectOverview>> | null = null;
  let members: Awaited<ReturnType<typeof listGroupMembers>> = [];

  try {
    overview = await getProjectOverview(projectId, session.userId, groupId);
    members = await listGroupMembers(overview.project.groupId, session.userId);
  } catch (err) {
    if (err instanceof AppError && (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")) {
      return <PermissionDeniedState backHref="/dashboard" />;
    }
    throw err;
  }

  const isAdminOrOwner =
    overview.myRole === "owner" || overview.myRole === "admin";

  return (
    <div className="space-y-6">
      <ProjectHeaderNav project={overview.project} activeTab="members" />

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Project members ({members.length})</CardTitle>
              <CardDescription>
                Project access is inherited from active membership in{" "}
                <span className="font-medium text-ink">
                  {overview.project.groupName}
                </span>
                .
              </CardDescription>
            </div>
            {isAdminOrOwner ? (
              <Link
                href={`/groups/${overview.project.groupId}?tab=members`}
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                <span>Manage members</span>
                <ChevronRightIcon className="h-3.5 w-3.5" />
              </Link>
            ) : null}
          </div>
        </CardHeader>

        <CardContent>
          <div className="divide-y divide-border">
            {members.map((member) => (
              <div
                key={member.userId}
                className="flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <AvatarInitials
                    displayName={member.displayName}
                    avatarUrl={member.avatarUrl}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">
                      {member.displayName}
                      {member.userId === session.userId ? " (you)" : ""}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {[member.academicLevel, member.institution]
                        .filter(Boolean)
                        .join(" · ") || "Research collaborator"}
                    </p>
                  </div>
                </div>
                <Badge variant={ROLE_VARIANTS[member.role]}>
                  {ROLE_LABELS[member.role]}
                </Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
