import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, ErrorState } from "@/components/layout/states";
import { buttonClasses } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { FilterForm } from "@/components/ui/filter-form";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderIcon,
} from "@/components/ui/icons";
import {
  readingStatusSchema,
  uuidSchema,
  verificationStateSchema,
  type ReadingStatus,
  type VerificationState,
} from "@/lib/validation/primitives";
import { getOptionalSessionUser } from "@/modules/auth/service";
import {
  listAccessiblePapers,
  listUserWritableProjects,
} from "@/modules/papers/service";
import { AddPaperPanel } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/_components/add-paper-panel";
import { PaperRowCard } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/_components/paper-ui";

export const dynamic = "force-dynamic";

interface PaperLibraryPageProps {
  searchParams: Promise<{
    q?: string;
    verification?: string;
    readingStatus?: string;
    projectId?: string;
    cursor?: string;
  }>;
}

function buildLibraryHref(params: {
  q?: string;
  verification?: VerificationState;
  readingStatus?: ReadingStatus;
  projectId?: string;
  cursor?: string;
}): string {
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
  if (params.projectId) {
    search.set("projectId", params.projectId);
  }
  if (params.cursor) {
    search.set("cursor", params.cursor);
  }
  const qs = search.toString();
  return qs ? `/papers?${qs}` : "/papers";
}

export default async function PaperLibraryPage({
  searchParams,
}: PaperLibraryPageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin?next=%2Fpapers");
  }

  const {
    q: rawQ,
    verification: rawVerification,
    readingStatus: rawReadingStatus,
    projectId: rawProjectId,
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
  const parsedProjectId = uuidSchema.safeParse(rawProjectId);
  const projectFilter = parsedProjectId.success
    ? parsedProjectId.data
    : undefined;

  let papersPage: Awaited<ReturnType<typeof listAccessiblePapers>> | null =
    null;
  let writableProjects: Awaited<ReturnType<typeof listUserWritableProjects>> =
    [];
  let loadError = false;

  try {
    const [papersRes, projectsRes] = await Promise.all([
      listAccessiblePapers(session.userId, {
        ...(qFilter ? { q: qFilter } : {}),
        ...(verificationFilter ? { verification: verificationFilter } : {}),
        ...(readingStatusFilter
          ? { readingStatus: readingStatusFilter }
          : {}),
        ...(projectFilter ? { projectId: projectFilter } : {}),
        ...(cursor ? { cursor } : {}),
        limit: 20,
      }),
      listUserWritableProjects(session.userId),
    ]);
    papersPage = papersRes;
    writableProjects = projectsRes;
  } catch {
    loadError = true;
  }

  const hasFilters = Boolean(
    qFilter || verificationFilter || readingStatusFilter || projectFilter,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Papers"
        description="All papers across your projects."
        actions={
          <Link
            href="/projects"
            className={buttonClasses({ variant: "secondary", size: "md" })}
          >
            <FolderIcon className="h-4 w-4" />
            <span>Browse Projects</span>
          </Link>
        }
      />

      {writableProjects.length > 0 ? (
        <AddPaperPanel writableProjects={writableProjects} />
      ) : null}

      <FilterForm
        action="/papers"
        submitLabel="Apply"
        pendingLabel="Filtering..."
        resetHref="/papers"
        hasFilters={hasFilters}
        className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-2xs lg:flex-row lg:items-end"
      >
        <div className="flex-1">
          <label
            htmlFor="library-q"
            className="mb-1 block text-xs font-medium text-ink-secondary"
          >
            Search papers
          </label>
          <Input
            id="library-q"
            name="q"
            type="search"
            defaultValue={qFilter ?? ""}
            placeholder="Title, author, DOI, or arXiv ID..."
          />
        </div>

        <div className="lg:w-64">
          <label
            htmlFor="library-project"
            className="mb-1 block text-xs font-medium text-ink-secondary"
          >
            Project
          </label>
          <Select
            id="library-project"
            name="projectId"
            defaultValue={projectFilter ?? ""}
          >
            <option value="">All projects</option>
            {writableProjects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.groupName} — {project.title}
              </option>
            ))}
          </Select>
        </div>

        <div className="lg:w-44">
          <label
            htmlFor="library-verification"
            className="mb-1 block text-xs font-medium text-ink-secondary"
          >
            Source status
          </label>
          <Select
            id="library-verification"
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
            htmlFor="library-reading-status"
            className="mb-1 block text-xs font-medium text-ink-secondary"
          >
            Reading status
          </label>
          <Select
            id="library-reading-status"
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

      {loadError || !papersPage ? (
        <ErrorState
          title="Unable to load Paper Library"
          description="Something went wrong while loading your accessible papers. Please refresh and try again."
        />
      ) : papersPage.items.length === 0 ? (
        <EmptyState
          title={
            hasFilters
              ? "No papers match your filters"
              : writableProjects.length === 0
                ? "Create a group and project first"
                : "No papers in your library yet"
          }
          description={
            hasFilters
              ? "Try clearing your search query, project, or verification filters."
              : writableProjects.length === 0
                ? "Papers are organized inside research projects within private groups. Create a group to start collecting references."
                : "Use the lookup form above or open any project's Papers tab to resolve DOIs, arXiv IDs, or add manual entries."
          }
          action={
            hasFilters ? (
              <Link
                href="/papers"
                className={buttonClasses({ variant: "secondary", size: "md" })}
              >
                Clear filters
              </Link>
            ) : writableProjects.length === 0 ? (
              <Link
                href="/groups/new"
                className={buttonClasses({ variant: "primary", size: "md" })}
              >
                Create a group
              </Link>
            ) : (
              <Link
                href={`/groups/${writableProjects[0]!.groupId}/projects/${writableProjects[0]!.id}/papers`}
                className={buttonClasses({ variant: "primary", size: "md" })}
              >
                Open {writableProjects[0]!.title}
              </Link>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="space-y-3">
            {papersPage.items.map((paper) => (
              <PaperRowCard
                key={paper.projectPaperId}
                paper={paper}
                showProjectBadge
              />
            ))}
          </div>

          {cursor || papersPage.hasMore ? (
            <div className="flex items-center justify-between border-t border-border pt-4">
              {cursor ? (
                <Link
                  href={buildLibraryHref({
                    q: qFilter,
                    verification: verificationFilter,
                    readingStatus: readingStatusFilter,
                    projectId: projectFilter,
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
                  href={buildLibraryHref({
                    q: qFilter,
                    verification: verificationFilter,
                    readingStatus: readingStatusFilter,
                    projectId: projectFilter,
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
