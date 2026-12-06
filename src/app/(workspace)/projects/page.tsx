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
import { Select } from "@/components/ui/field";
import { FilterForm } from "@/components/ui/filter-form";
import {
  BookOpenIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderIcon,
  MessageSquareIcon,
} from "@/components/ui/icons";
import {
  segmentedContainerClasses,
  segmentedItemClasses,
} from "@/components/ui/segmented-control";
import {
  projectStatusSchema,
  uuidSchema,
  type ProjectStatus,
} from "@/lib/validation/primitives";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { listMyGroups } from "@/modules/groups/service";
import { listMyProjects } from "@/modules/projects/service";

export const dynamic = "force-dynamic";

interface MyProjectsPageProps {
  searchParams: Promise<{ status?: string; group?: string; cursor?: string }>;
}

const STATUS_LABELS: Record<ProjectStatus, string> = {
  exploring: "Exploring",
  literature_review: "Lit Review",
  research_planning: "Planning",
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

const STATUS_TABS: Array<{ value: ProjectStatus | undefined; label: string }> = [
  { value: undefined, label: "All" },
  { value: "exploring", label: "Exploring" },
  { value: "literature_review", label: "Lit Review" },
  { value: "research_planning", label: "Planning" },
  { value: "experimentation", label: "Experimentation" },
  { value: "completed", label: "Completed" },
];

function buildProjectsHref(params: {
  group?: string;
  status?: ProjectStatus;
  cursor?: string;
}): string {
  const search = new URLSearchParams();
  if (params.group) {
    search.set("group", params.group);
  }
  if (params.status) {
    search.set("status", params.status);
  }
  if (params.cursor) {
    search.set("cursor", params.cursor);
  }
  const qs = search.toString();
  return qs ? `/projects?${qs}` : "/projects";
}

export default async function MyProjectsPage({
  searchParams,
}: MyProjectsPageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin?next=%2Fprojects");
  }

  const { status: rawStatus, group: rawGroup, cursor } = await searchParams;
  const parsedStatus = projectStatusSchema.safeParse(rawStatus);
  const statusFilter = parsedStatus.success ? parsedStatus.data : undefined;
  const parsedGroup = uuidSchema.safeParse(rawGroup);
  const groupFilter = parsedGroup.success ? parsedGroup.data : undefined;

  let projectsPage: Awaited<ReturnType<typeof listMyProjects>> | null = null;
  let groupsList: Awaited<ReturnType<typeof listMyGroups>>["items"] = [];
  let loadError = false;

  try {
    const [projectsRes, groupsRes] = await Promise.all([
      listMyProjects(session.userId, {
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(groupFilter ? { groupId: groupFilter } : {}),
        ...(cursor ? { cursor } : {}),
        limit: 20,
      }),
      listMyGroups(session.userId, { limit: 50 }),
    ]);
    projectsPage = projectsRes;
    groupsList = groupsRes.items;
  } catch {
    loadError = true;
  }

  const hasFilters = Boolean(statusFilter || groupFilter);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Research projects across your groups."
        actions={
          <Link
            href="/groups"
            className={buttonClasses({ variant: "secondary", size: "md" })}
          >
            <FolderIcon className="h-4 w-4" />
            <span>Browse Groups</span>
          </Link>
        }
      />

      <div className="space-y-3 rounded-lg border border-border bg-surface p-4 shadow-2xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="navigation"
            aria-label="Filter by project status"
            className={segmentedContainerClasses()}
          >
            {STATUS_TABS.map((tab) => {
              const active = statusFilter === tab.value;
              return (
                <Link
                  key={tab.label}
                  href={buildProjectsHref({
                    group: groupFilter,
                    status: tab.value,
                  })}
                  aria-current={active ? "page" : undefined}
                  className={segmentedItemClasses(active)}
                >
                  {tab.label}
                </Link>
              );
            })}
          </div>

          <FilterForm
            action="/projects"
            submitLabel="Filter"
            resetHref="/projects"
            hasFilters={hasFilters}
            className="flex flex-wrap items-end gap-2.5"
          >
            {statusFilter ? (
              <input type="hidden" name="status" value={statusFilter} />
            ) : null}
            <div className="w-full sm:w-56">
              <label htmlFor="filter-group" className="sr-only">
                Group
              </label>
              <Select
                id="filter-group"
                name="group"
                defaultValue={groupFilter ?? ""}
              >
                <option value="">All groups</option>
                {groupsList.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
            </div>
          </FilterForm>
        </div>
      </div>

      {loadError || !projectsPage ? (
        <ErrorState
          title="Unable to load projects"
          description="Something went wrong while loading your projects. Please refresh and try again."
        />
      ) : projectsPage.items.length === 0 ? (
        <EmptyState
          title={
            hasFilters
              ? "No projects match your filters"
              : groupsList.length === 0
                ? "Join or create a group first"
                : "No projects yet"
          }
          description={
            hasFilters
              ? "Try clearing your group or status filters."
              : groupsList.length === 0
                ? "Projects live inside research groups. Create a group to get started."
                : "Open one of your research groups to create a project."
          }
          action={
            hasFilters ? (
              <Link
                href="/projects"
                className={buttonClasses({ variant: "secondary", size: "md" })}
              >
                Clear filters
              </Link>
            ) : groupsList.length === 0 ? (
              <Link
                href="/groups/new"
                className={buttonClasses({ variant: "primary", size: "md" })}
              >
                Create a group
              </Link>
            ) : (
              <Link
                href={`/groups/${groupsList[0]!.id}`}
                className={buttonClasses({ variant: "primary", size: "md" })}
              >
                <span>Open {groupsList[0]!.name}</span>
                <ChevronRightIcon className="h-4 w-4" />
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projectsPage.items.map((project) => (
              <Card
                key={project.id}
                className="group relative flex flex-col justify-between transition-all duration-150 hover:border-crimson-border hover:shadow-sm"
              >
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="min-w-0 truncate">
                      <Link
                        href={`/groups/${project.groupId}/projects/${project.id}`}
                        className="transition-colors after:absolute after:inset-0 group-hover:text-crimson focus-visible:outline-none"
                      >
                        {project.title}
                      </Link>
                    </CardTitle>
                    <Badge variant={STATUS_VARIANTS[project.status]}>
                      {STATUS_LABELS[project.status]}
                    </Badge>
                  </div>
                  <div className="relative z-10 pt-1">
                    <Link
                      href={`/groups/${project.groupId}`}
                      className="inline-flex items-center gap-1 rounded bg-surface-subtle px-2 py-0.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-crimson-tint hover:text-crimson"
                    >
                      {project.groupName ?? "Research Group"}
                    </Link>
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
                        {project.paperCount}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageSquareIcon className="h-3.5 w-3.5 text-muted/80" />
                        {project.threadCount}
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
                  href={buildProjectsHref({
                    group: groupFilter,
                    status: statusFilter,
                  })}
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
                  href={buildProjectsHref({
                    group: groupFilter,
                    status: statusFilter,
                    cursor: projectsPage.nextCursor,
                  })}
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
