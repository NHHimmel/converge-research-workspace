import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, ErrorState } from "@/components/layout/states";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderIcon,
  PlusIcon,
  UsersIcon,
} from "@/components/ui/icons";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { listMyGroups } from "@/modules/groups/service";
import type { GroupRole } from "@/lib/validation/primitives";

export const dynamic = "force-dynamic";

interface GroupsPageProps {
  searchParams: Promise<{ cursor?: string }>;
}

const ROLE_BADGE_VARIANTS: Record<GroupRole, BadgeVariant> = {
  owner: "accent",
  admin: "success",
  member: "neutral",
};

const ROLE_LABELS: Record<GroupRole, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

export default async function MyGroupsPage({ searchParams }: GroupsPageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin?next=%2Fgroups");
  }

  const { cursor } = await searchParams;

  let groupsPage: Awaited<ReturnType<typeof listMyGroups>> | null = null;
  let loadError = false;

  try {
    groupsPage = await listMyGroups(session.userId, {
      ...(cursor ? { cursor } : {}),
      limit: 20,
    });
  } catch {
    loadError = true;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Groups"
        description="Private research groups you belong to."
        actions={
          <Link
            href="/groups/new"
            className={buttonClasses({ variant: "primary", size: "md" })}
          >
            <PlusIcon className="h-4 w-4" />
            <span>New Group</span>
          </Link>
        }
      />

      {loadError || !groupsPage ? (
        <ErrorState
          title="Unable to load your groups"
          description="We ran into a problem loading your research groups. Please refresh and try again."
        />
      ) : groupsPage.items.length === 0 ? (
        <EmptyState
          title={cursor ? "No more groups on this page" : "No research groups yet"}
          description={
            cursor
              ? "Return to the first page to view your active groups."
              : "Create a private research group or accept an invitation link from a group owner."
          }
          action={
            cursor ? (
              <Link
                href="/groups"
                className={buttonClasses({ variant: "secondary", size: "md" })}
              >
                Back to first page
              </Link>
            ) : (
              <Link
                href="/groups/new"
                className={buttonClasses({ variant: "primary", size: "md" })}
              >
                Create your first group
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {groupsPage.items.map((group) => (
              <Card
                key={group.id}
                className="group relative flex flex-col justify-between transition-all duration-150 hover:border-crimson-border hover:shadow-sm"
              >
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="min-w-0 truncate">
                      <Link
                        href={`/groups/${group.id}`}
                        className="transition-colors after:absolute after:inset-0 group-hover:text-crimson focus-visible:outline-none"
                      >
                        {group.name}
                      </Link>
                    </CardTitle>
                    <Badge variant={ROLE_BADGE_VARIANTS[group.role]}>
                      {ROLE_LABELS[group.role]}
                    </Badge>
                  </div>
                  <CardDescription className="line-clamp-2 min-h-[2.75rem]">
                    {group.description ?? "Private research group."}
                  </CardDescription>
                </CardHeader>

                <CardContent className="pt-3">
                  <div className="flex items-center justify-between border-t border-border/70 pt-3 text-xs text-muted">
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <UsersIcon className="h-3.5 w-3.5 text-muted/80" />
                        {group.memberCount}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <FolderIcon className="h-3.5 w-3.5 text-muted/80" />
                        {group.projectCount}{" "}
                        {group.projectCount === 1 ? "project" : "projects"}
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

          {cursor || groupsPage.hasMore ? (
            <div className="flex items-center justify-between border-t border-border pt-4">
              {cursor ? (
                <Link
                  href="/groups"
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <ChevronLeftIcon className="h-3.5 w-3.5" />
                  <span>First page</span>
                </Link>
              ) : (
                <span />
              )}
              {groupsPage.hasMore && groupsPage.nextCursor ? (
                <Link
                  href={`/groups?cursor=${encodeURIComponent(groupsPage.nextCursor)}`}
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
    </div>
  );
}
