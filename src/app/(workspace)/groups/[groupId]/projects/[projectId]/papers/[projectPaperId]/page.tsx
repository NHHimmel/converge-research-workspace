import Link from "next/link";
import { redirect } from "next/navigation";
import {
  EmptyState,
  ErrorState,
  PermissionDeniedState,
} from "@/components/layout/states";
import { ReadingStatusSelect } from "@/components/papers/reading-status-select";
import { Badge } from "@/components/ui/badge";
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
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
} from "@/components/ui/icons";
import { SubmitButton } from "@/components/ui/submit-button";
import { AppError } from "@/lib/errors";
import {
  contributionTypeSchema,
  epistemicRoleSchema,
  uuidSchema,
  type ContributionType,
  type EpistemicRole,
} from "@/lib/validation/primitives";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { toggleThreadResolvedAction } from "@/modules/discussions/actions";
import {
  isWithinThreadEditWindow,
  listPaperThreads,
  listThreadContributions,
} from "@/modules/discussions/service";
import { getProjectPaperDetail } from "@/modules/papers/service";
import {
  isSafeExternalHttpUrl,
  METADATA_SOURCE_LABELS,
  VerificationBadge,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/_components/paper-ui";
import { ContributionCard } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/contribution-card";
import { ContributionComposer } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/contribution-composer";
import { CreateThreadForm } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/create-thread-form";
import {
  CONTRIBUTION_TYPE_OPTIONS,
  EPISTEMIC_ROLE_OPTIONS,
  ThreadStatusBadge,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/discussion-badges";
import { LazyInlineMarkdownMath } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/lazy-markdown-content";
import { ThreadHeaderCard } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/thread-header-card";
import {
  CollapsibleAbstract,
  WorkspacePanelShell,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/workspace-panel-shell";

export const dynamic = "force-dynamic";

interface PaperDiscussionWorkspacePageProps {
  params: Promise<{
    groupId: string;
    projectId: string;
    projectPaperId: string;
  }>;
  searchParams: Promise<{
    thread?: string;
    type?: string;
    epistemic?: string;
    cursor?: string;
  }>;
}

function buildWorkspaceHref(
  basePath: string,
  params: {
    thread?: string;
    type?: ContributionType;
    epistemic?: EpistemicRole;
    cursor?: string;
  },
): string {
  const search = new URLSearchParams();
  if (params.thread) {
    search.set("thread", params.thread);
  }
  if (params.type) {
    search.set("type", params.type);
  }
  if (params.epistemic) {
    search.set("epistemic", params.epistemic);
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

function isAuthzError(err: unknown): boolean {
  return (
    err instanceof AppError &&
    (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")
  );
}

export default async function PaperDiscussionWorkspacePage({
  params,
  searchParams,
}: PaperDiscussionWorkspacePageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin");
  }

  const { groupId, projectId, projectPaperId } = await params;
  const {
    thread: rawThread,
    type: rawType,
    epistemic: rawEpistemic,
    cursor,
  } = await searchParams;

  const parsedThread = uuidSchema.safeParse(rawThread);
  const requestedThreadId = parsedThread.success ? parsedThread.data : undefined;

  const parsedType = contributionTypeSchema.safeParse(rawType);
  const typeFilter = parsedType.success ? parsedType.data : undefined;

  const parsedEpistemic = epistemicRoleSchema.safeParse(rawEpistemic);
  const epistemicFilter = parsedEpistemic.success
    ? parsedEpistemic.data
    : undefined;

  const [paperRes, threadsRes] = await Promise.allSettled([
    getProjectPaperDetail(projectId, projectPaperId, session.userId, groupId),
    listPaperThreads(projectId, projectPaperId, session.userId, groupId, {
      limit: 50,
    }),
  ]);

  if (paperRes.status === "rejected") {
    if (isAuthzError(paperRes.reason)) {
      return <PermissionDeniedState backHref="/dashboard" />;
    }
    throw paperRes.reason;
  }

  if (threadsRes.status === "rejected" && isAuthzError(threadsRes.reason)) {
    return <PermissionDeniedState backHref="/dashboard" />;
  }

  const paper = paperRes.value;
  const threads =
    threadsRes.status === "fulfilled" ? threadsRes.value.items : [];
  const threadsLoadError = threadsRes.status === "rejected";

  const activeThread = requestedThreadId
    ? (threads.find((item) => item.id === requestedThreadId) ?? null)
    : (threads[0] ?? null);

  let contributionsPage: Awaited<
    ReturnType<typeof listThreadContributions>
  > | null = null;
  let contributionsError = false;

  if (activeThread) {
    try {
      contributionsPage = await listThreadContributions(
        projectId,
        activeThread.id,
        session.userId,
        groupId,
        {
          ...(typeFilter ? { type: typeFilter } : {}),
          ...(epistemicFilter ? { epistemic: epistemicFilter } : {}),
          ...(cursor ? { cursor } : {}),
          limit: 20,
        },
      );
    } catch (err) {
      if (isAuthzError(err)) {
        return <PermissionDeniedState backHref="/dashboard" />;
      }
      contributionsError = true;
    }
  }

  const projectBasePath = `/groups/${paper.groupId}/projects/${paper.projectId}`;
  const workspaceBasePath = `${projectBasePath}/papers/${paper.projectPaperId}`;
  const safeExternalUrl = isSafeExternalHttpUrl(paper.canonicalUrl);
  const sourceLabel = METADATA_SOURCE_LABELS[paper.metadataSource];
  const hasContributionFilters = Boolean(typeFilter || epistemicFilter);

  const canToggleResolved = Boolean(
    activeThread &&
      (activeThread.createdBy.id === session.userId ||
        paper.myRole === "owner" ||
        paper.myRole === "admin"),
  );

  const canEditActiveThread = Boolean(
    activeThread &&
      activeThread.createdBy.id === session.userId &&
      !activeThread.hasPeerContribution &&
      isWithinThreadEditWindow(activeThread.createdAt),
  );

  async function toggleResolvedFormAction(formData: FormData) {
    "use server";
    await toggleThreadResolvedAction(formData);
  }

  const paperInfoPanel = (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Paper Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs text-ink-secondary">
          <div className="flex flex-wrap items-center gap-1.5">
            <VerificationBadge state={paper.verificationState} />
            <Badge variant="neutral">{sourceLabel}</Badge>
          </div>

          <div>
            <span className="font-medium text-ink">Authors: </span>
            <span>
              {paper.authors.length > 0
                ? paper.authors.join(", ")
                : paper.authorsSummary || "Authors not listed"}
            </span>
          </div>

          {paper.year || paper.venue ? (
            <div className="space-y-0.5">
              {paper.year ? (
                <div>
                  <span className="font-medium text-ink">Year: </span>
                  <span className="tabular-nums">{paper.year}</span>
                </div>
              ) : null}
              {paper.venue ? (
                <div>
                  <span className="font-medium text-ink">Venue: </span>
                  <span>{paper.venue}</span>
                </div>
              ) : null}
            </div>
          ) : null}

          {paper.doi || paper.arxivId ? (
            <div className="space-y-1 font-mono text-[11px] text-muted">
              {paper.doi ? <div className="break-all">DOI: {paper.doi}</div> : null}
              {paper.arxivId ? (
                <div className="break-all">arXiv: {paper.arxivId}</div>
              ) : null}
            </div>
          ) : null}

          {safeExternalUrl ? (
            <div>
              <a
                href={safeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                <span>Open source</span>
                <ExternalLinkIcon className="h-3.5 w-3.5" />
              </a>
            </div>
          ) : null}

          <div className="border-t border-border pt-3">
            <CollapsibleAbstract abstract={paper.abstract} />
          </div>

          {paper.localSummaryNote ? (
            <div className="border-t border-border pt-3">
              <p className="font-medium text-ink">Project note</p>
              <p className="mt-1 leading-relaxed text-muted whitespace-pre-line">
                {paper.localSummaryNote}
              </p>
            </div>
          ) : null}

          {paper.localTags.length > 0 ? (
            <div className="border-t border-border pt-3 space-y-1.5">
              <p className="font-medium text-ink">Project tags</p>
              <div className="flex flex-wrap gap-1.5">
                {paper.localTags.map((tag) => (
                  <Badge key={tag} variant="neutral">
                    {tag}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Threads ({threads.length})</CardTitle>
          <CardDescription className="text-xs">
            Switch between discussion threads on this paper.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {threads.length === 0 ? (
            <p className="text-xs text-muted">No threads created yet.</p>
          ) : (
            <ul className="space-y-1.5">
              {threads.map((thread) => {
                const isActive = activeThread?.id === thread.id;
                return (
                  <li key={thread.id}>
                    <Link
                      href={buildWorkspaceHref(workspaceBasePath, {
                        thread: thread.id,
                      })}
                      aria-current={isActive ? "true" : undefined}
                      className={[
                        "block rounded-md border px-3 py-2 text-xs transition-all",
                        isActive
                          ? "border-crimson bg-crimson text-white shadow-2xs"
                          : "border-border bg-surface text-ink hover:border-border-strong hover:bg-canvas",
                      ].join(" ")}
                    >
                      <div className="font-medium leading-snug">
                        <LazyInlineMarkdownMath
                          content={thread.title}
                          inverted={isActive}
                        />
                      </div>
                      <div
                        className={[
                          "mt-1 flex items-center justify-between gap-2 text-[11px] tabular-nums",
                          isActive ? "text-crimson-tint" : "text-muted",
                        ].join(" ")}
                      >
                        <span>
                          {thread.isResolved ? "Resolved" : "Open"} ·{" "}
                          {thread.contributionCount}{" "}
                          {thread.contributionCount === 1 ? "note" : "notes"}
                        </span>
                        <span>{formatDate(thread.updatedAt)}</span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );

  const referencePanel = (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Citation Guide</CardTitle>
        <CardDescription className="text-xs">
          Anchor notes to pages, sections, figures, or quotes while reading
          locally or via the publisher link.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs leading-relaxed text-ink-secondary">
        <p>
          Add optional <strong>Paper anchors</strong> (Page, Section,
          Figure/Table, and Quote) when posting a note so teammates can jump
          straight to the source passage.
        </p>
        {paper.doi || paper.arxivId || safeExternalUrl ? (
          <div className="space-y-2 rounded-md border border-border bg-canvas p-3">
            <p className="font-medium text-ink">Quick identifiers</p>
            {paper.doi ? (
              <p className="font-mono text-[11px] break-all">DOI: {paper.doi}</p>
            ) : null}
            {paper.arxivId ? (
              <p className="font-mono text-[11px] break-all">
                arXiv: {paper.arxivId}
              </p>
            ) : null}
            {safeExternalUrl ? (
              <a
                href={safeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                <span>Open source</span>
                <ExternalLinkIcon className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-6">
      <header className="border-b border-border pb-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href={`${projectBasePath}/papers`}
            className={buttonClasses({ variant: "secondary", size: "sm" })}
          >
            <ChevronLeftIcon className="h-3.5 w-3.5" />
            <span>Papers</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <Link
              href={projectBasePath}
              className="font-medium hover:text-crimson hover:underline"
            >
              {paper.projectTitle}
            </Link>
            <span aria-hidden="true">/</span>
            <Link
              href={`${projectBasePath}/discussions`}
              className="font-medium hover:text-crimson hover:underline"
            >
              All Discussions
            </Link>
          </div>
        </div>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-serif text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                {paper.title}
              </h1>
              <VerificationBadge state={paper.verificationState} />
            </div>
            <p className="text-sm text-muted">
              {paper.authorsSummary || "Authors not listed"}
              {paper.year ? ` (${paper.year})` : ""}
              {paper.venue ? ` · ${paper.venue}` : ""}
            </p>
          </div>

          <div className="shrink-0">
            <ReadingStatusSelect
              groupId={paper.groupId}
              projectId={paper.projectId}
              projectPaperId={paper.projectPaperId}
              initialStatus={paper.myReadingStatus}
            />
          </div>
        </div>

        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {threads.map((thread) => {
              const isActive = activeThread?.id === thread.id;
              return (
                <Link
                  key={thread.id}
                  href={buildWorkspaceHref(workspaceBasePath, {
                    thread: thread.id,
                  })}
                  className={[
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-all",
                    isActive
                      ? "border-crimson bg-crimson text-white shadow-2xs"
                      : "border-border-strong bg-surface text-ink hover:border-crimson-border hover:bg-crimson-tint hover:text-crimson",
                  ].join(" ")}
                >
                  <LazyInlineMarkdownMath
                    content={thread.title}
                    inverted={isActive}
                  />
                  <span
                    className={
                      isActive ? "text-crimson-tint tabular-nums" : "text-muted tabular-nums"
                    }
                  >
                    ({thread.contributionCount})
                  </span>
                </Link>
              );
            })}
            <CreateThreadForm
              groupId={paper.groupId}
              projectId={paper.projectId}
              projectPaperId={paper.projectPaperId}
              defaultExpanded={threads.length === 0}
            />
          </div>
        </div>
      </header>

      <WorkspacePanelShell
        paperInfo={paperInfoPanel}
        referencePanel={referencePanel}
        threadCount={threads.length}
      >
        {threadsLoadError ? (
          <ErrorState
            title="Unable to load discussion threads"
            description="Something went wrong while loading threads for this paper. Please refresh and try again."
          />
        ) : threads.length === 0 ? (
          <EmptyState
            title="No discussion threads yet"
            description="Create a thread above to start discussing this paper."
          />
        ) : !activeThread ? (
          <EmptyState
            title="Discussion thread not found"
            description="The requested thread could not be found on this paper. Select one of the paper's threads above."
            action={
              <Link
                href={workspaceBasePath}
                className={buttonClasses({ variant: "secondary", size: "md" })}
              >
                Open latest thread
              </Link>
            }
          />
        ) : (
          <div className="space-y-6">
            <Card>
              <CardHeader className="pb-5 sm:pb-6">
                <ThreadHeaderCard
                  key={activeThread.id}
                  groupId={paper.groupId}
                  projectId={paper.projectId}
                  threadId={activeThread.id}
                  initialTitle={activeThread.title}
                  createdAt={activeThread.createdAt}
                  canEdit={canEditActiveThread}
                  statusBadge={
                    <ThreadStatusBadge isResolved={activeThread.isResolved} />
                  }
                  meta={
                    <CardDescription className="text-xs">
                      Started by {activeThread.createdBy.displayName} ·{" "}
                      {formatDate(activeThread.createdAt)} ·{" "}
                      {activeThread.contributionCount}{" "}
                      {activeThread.contributionCount === 1
                        ? "note"
                        : "notes"}
                    </CardDescription>
                  }
                  resolveControl={
                    canToggleResolved ? (
                      <form action={toggleResolvedFormAction}>
                        <input
                          type="hidden"
                          name="groupId"
                          value={paper.groupId}
                        />
                        <input
                          type="hidden"
                          name="projectId"
                          value={paper.projectId}
                        />
                        <input
                          type="hidden"
                          name="threadId"
                          value={activeThread.id}
                        />
                        <input
                          type="hidden"
                          name="isResolved"
                          value={activeThread.isResolved ? "false" : "true"}
                        />
                        <SubmitButton
                          variant="secondary"
                          size="sm"
                          pendingLabel="Updating..."
                          className="shrink-0 whitespace-nowrap"
                        >
                          {activeThread.isResolved
                            ? "Reopen thread"
                            : "Mark resolved"}
                        </SubmitButton>
                      </form>
                    ) : null
                  }
                />
              </CardHeader>
            </Card>

            <FilterForm
              action={workspaceBasePath}
              submitLabel="Filter"
              pendingLabel="Filtering..."
              resetHref={buildWorkspaceHref(workspaceBasePath, {
                thread: activeThread.id,
              })}
              hasFilters={hasContributionFilters}
              className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-2xs sm:flex-row sm:items-end"
            >
              <input type="hidden" name="thread" value={activeThread.id} />

              <div className="min-w-0 flex-1">
                <label
                  htmlFor="workspace-filter-type"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  Type
                </label>
                <Select
                  id="workspace-filter-type"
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

              <div className="min-w-0 flex-1">
                <label
                  htmlFor="workspace-filter-epistemic"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  Basis
                </label>
                <Select
                  id="workspace-filter-epistemic"
                  name="epistemic"
                  defaultValue={epistemicFilter ?? ""}
                >
                  <option value="">All</option>
                  {EPISTEMIC_ROLE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>
            </FilterForm>

            {contributionsError || !contributionsPage ? (
              <ErrorState
                title="Unable to load thread notes"
                description="Something went wrong while loading notes for this thread. Please refresh and try again."
              />
            ) : contributionsPage.items.length === 0 ? (
              <EmptyState
                title={
                  hasContributionFilters
                    ? "No notes match your filters"
                    : "No notes in this thread yet"
                }
                description={
                  hasContributionFilters
                    ? "Reset your filters to view all notes in this thread."
                    : "Post the first note below and optionally anchor it to a page or quote."
                }
                action={
                  hasContributionFilters ? (
                    <Link
                      href={buildWorkspaceHref(workspaceBasePath, {
                        thread: activeThread.id,
                      })}
                      className={buttonClasses({
                        variant: "secondary",
                        size: "md",
                      })}
                    >
                      Clear filters
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <div className="space-y-4">
                <div className="space-y-4">
                  {contributionsPage.items.map((contribution) => (
                    <ContributionCard
                      key={contribution.id}
                      contribution={contribution}
                      groupId={paper.groupId}
                      projectId={paper.projectId}
                      projectPaperId={paper.projectPaperId}
                      currentUserId={session.userId}
                      myRole={paper.myRole}
                    />
                  ))}
                </div>

                {cursor || contributionsPage.hasMore ? (
                  <div className="flex items-center justify-between border-t border-border pt-4">
                    {cursor ? (
                      <Link
                        href={buildWorkspaceHref(workspaceBasePath, {
                          thread: activeThread.id,
                          type: typeFilter,
                          epistemic: epistemicFilter,
                        })}
                        className={buttonClasses({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        <ChevronLeftIcon className="h-3.5 w-3.5" />
                        <span>First page</span>
                      </Link>
                    ) : (
                      <span />
                    )}
                    {contributionsPage.hasMore &&
                    contributionsPage.nextCursor ? (
                      <Link
                        href={buildWorkspaceHref(workspaceBasePath, {
                          thread: activeThread.id,
                          type: typeFilter,
                          epistemic: epistemicFilter,
                          cursor: contributionsPage.nextCursor,
                        })}
                        className={buttonClasses({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        <span>Next</span>
                        <ChevronRightIcon className="h-3.5 w-3.5" />
                      </Link>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}

            <ContributionComposer
              key={activeThread.id}
              groupId={paper.groupId}
              projectId={paper.projectId}
              projectPaperId={paper.projectPaperId}
              threadId={activeThread.id}
            />
          </div>
        )}
      </WorkspacePanelShell>
    </div>
  );
}
