"use client";

import { lazy, Suspense, useEffect, useId, useState } from "react";
import { AvatarInitials } from "@/components/layout/avatar-initials";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmActionForm } from "@/components/ui/confirm-action-form";
import { FormField, Textarea } from "@/components/ui/field";
import type {
  ContributionType,
  EpistemicRole,
  GroupRole,
} from "@/lib/validation/primitives";
import {
  loadMoreContributionsAction,
  softDeleteContributionAction,
} from "@/modules/discussions/actions";
import type {
  ContributionAnchorDTO,
  ContributionItemDTO,
  RootContributionDTO,
} from "@/modules/discussions/types";
import {
  CandidateTypeBadge,
  ContributionTypeBadge,
  EpistemicRoleBadge,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/discussion-badges";
import { LazyMarkdownMathContent } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/lazy-markdown-content";
import type { ContributionComposerProps } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/contribution-composer";

const LazyContributionComposerInner = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/contribution-composer"
  ).then((mod) => ({ default: mod.ContributionComposer })),
);

export function LazyContributionComposer(props: ContributionComposerProps) {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-border bg-surface p-5 text-xs text-muted shadow-2xs">
          Loading note composer...
        </div>
      }
    >
      <LazyContributionComposerInner {...props} />
    </Suspense>
  );
}

const LazyEditContributionForm = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/contribution-forms"
  ).then((mod) => ({ default: mod.EditContributionForm })),
);

const LazyPromoteContributionForm = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/contribution-forms"
  ).then((mod) => ({ default: mod.PromoteContributionForm })),
);

export interface ContributionCardProps {
  contribution: RootContributionDTO;
  groupId: string;
  projectId: string;
  projectPaperId: string;
  currentUserId: string;
  myRole: GroupRole;
  onDeleted?: (contributionId: string, parentId: string | null) => void;
  onReplied?: (reply: ContributionItemDTO) => void;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatAnchorParts(anchor: ContributionAnchorDTO): string[] {
  const parts: string[] = [];
  if (anchor.pageNumber !== null) {
    parts.push(`p. ${anchor.pageNumber}`);
  }
  if (anchor.sectionLabel) {
    const trimmed = anchor.sectionLabel.trim();
    parts.push(
      /^sec(tion)?\b/i.test(trimmed) ? trimmed : `Sec ${trimmed}`,
    );
  }
  if (anchor.figureOrTableLabel) {
    parts.push(anchor.figureOrTableLabel.trim());
  }
  return parts;
}

interface ContributionEntryProps {
  item: ContributionItemDTO;
  isRoot: boolean;
  groupId: string;
  projectId: string;
  projectPaperId: string;
  currentUserId: string;
  myRole: GroupRole;
  isReplying?: boolean;
  onToggleReply?: () => void;
  onDeleted?: (contributionId: string, parentId: string | null) => void;
}

function ContributionEntry({
  item,
  isRoot,
  groupId,
  projectId,
  projectPaperId,
  currentUserId,
  myRole,
  isReplying = false,
  onToggleReply,
  onDeleted,
}: ContributionEntryProps) {
  const [mode, setMode] = useState<"view" | "edit" | "promote">("view");
  const deleteReasonId = useId();

  const isAuthor = item.author.id === currentUserId;
  const isModerator = myRole === "owner" || myRole === "admin";
  const canDelete = !item.isDeleted && (isAuthor || isModerator);
  const isModeratingPeer = isModerator && !isAuthor;

  if (item.isDeleted) {
    return (
      <div
        id={`contribution-${item.id}`}
        className="rounded-md border border-border bg-canvas px-3.5 py-2.5 text-xs text-muted italic"
      >
        <span>Note removed.</span>
        {item.deletedAt ? (
          <span className="ml-2 not-italic text-muted/80">
            ({formatTimestamp(item.deletedAt)})
          </span>
        ) : null}
      </div>
    );
  }

  const anchorParts = formatAnchorParts(item.anchor);

  return (
    <div id={`contribution-${item.id}`} className="space-y-2.5 scroll-mt-20">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <AvatarInitials
            displayName={item.author.displayName}
            avatarUrl={item.author.avatarUrl}
            size="sm"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-medium text-ink">
                {item.author.displayName}
              </span>
              <span className="text-xs text-muted tabular-nums">
                {formatTimestamp(item.createdAt)}
              </span>
              {item.isEdited ? (
                <Badge variant="neutral">Edited</Badge>
              ) : null}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <ContributionTypeBadge type={item.contributionType} />
              <EpistemicRoleBadge role={item.epistemicRole} />
            </div>
          </div>
        </div>
      </div>

      {anchorParts.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-muted">
          <span className="rounded bg-surface-subtle px-2 py-0.5 font-mono text-ink-secondary">
            {anchorParts.join(" · ")}
          </span>
        </div>
      ) : null}

      {item.anchor.passageQuote ? (
        <blockquote className="border-l-2 border-border-strong bg-canvas px-3 py-2 text-xs leading-relaxed text-ink-secondary whitespace-pre-line">
          {item.anchor.passageQuote}
        </blockquote>
      ) : null}

      <LazyMarkdownMathContent content={item.body} />

      {item.promotions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {item.promotions.map((promotion) => (
            <span
              key={promotion.id}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2 py-1 text-xs text-ink"
            >
              <CandidateTypeBadge type={promotion.candidateType} />
              <span className="font-medium">{promotion.title}</span>
            </span>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {isRoot && onToggleReply ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onToggleReply}
          >
            {isReplying ? "Close reply" : "Reply"}
          </Button>
        ) : null}

        {isAuthor ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setMode((prev) => (prev === "edit" ? "view" : "edit"))}
          >
            {mode === "edit" ? "Close edit" : "Edit"}
          </Button>
        ) : null}

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() =>
            setMode((prev) => (prev === "promote" ? "view" : "promote"))
          }
        >
          {mode === "promote" ? "Close" : "Save Gap/Idea"}
        </Button>

        {canDelete ? (
          <ConfirmActionForm
            triggerLabel="Delete"
            triggerVariant="ghost"
            triggerSize="sm"
            triggerClassName="text-red-700 hover:bg-red-50 hover:text-red-800"
            title="Delete note?"
            description={
              isModeratingPeer
                ? "Removes this note's content while keeping any replies."
                : "Removes your note's content while keeping any replies."
            }
            confirmLabel="Delete note"
            confirmPendingLabel="Deleting..."
            action={softDeleteContributionAction}
            onSuccess={() => onDeleted?.(item.id, item.parentId)}
            hiddenFields={{
              groupId,
              projectId,
              projectPaperId,
              contributionId: item.id,
            }}
          >
            {isModeratingPeer ? (
              <div className="space-y-2">
                <Alert variant="warning">
                  Moderator deletion: this action is recorded in the group audit
                  log.
                </Alert>
                <FormField
                  htmlFor={deleteReasonId}
                  label="Moderation reason (optional)"
                >
                  <Textarea
                    id={deleteReasonId}
                    name="reason"
                    rows={2}
                    maxLength={500}
                    placeholder="Optional note for the audit log..."
                  />
                </FormField>
              </div>
            ) : null}
          </ConfirmActionForm>
        ) : null}
      </div>

      {mode === "edit" ? (
        <Suspense
          fallback={
            <div className="mt-3 rounded-md border border-border bg-canvas p-3.5 text-xs text-muted">
              Loading editor...
            </div>
          }
        >
          <LazyEditContributionForm
            item={item}
            groupId={groupId}
            projectId={projectId}
            projectPaperId={projectPaperId}
            onCancel={() => setMode("view")}
            onSuccess={() => setMode("view")}
          />
        </Suspense>
      ) : null}

      {mode === "promote" ? (
        <Suspense
          fallback={
            <div className="mt-3 rounded-md border border-border bg-canvas p-3.5 text-xs text-muted">
              Loading form...
            </div>
          }
        >
          <LazyPromoteContributionForm
            item={item}
            groupId={groupId}
            projectId={projectId}
            onCancel={() => setMode("view")}
            onSuccess={() => setMode("view")}
          />
        </Suspense>
      ) : null}
    </div>
  );
}

export function ContributionCard({
  contribution,
  groupId,
  projectId,
  projectPaperId,
  currentUserId,
  myRole,
  onDeleted,
  onReplied,
}: ContributionCardProps) {
  const [isReplying, setIsReplying] = useState(false);

  const visibleReplies = contribution.replies.filter((reply) => !reply.isDeleted);

  if (contribution.isDeleted && visibleReplies.length === 0) {
    return null;
  }

  return (
    <article className="rounded-lg border border-border bg-surface p-5 shadow-2xs space-y-4">
      <ContributionEntry
        item={contribution}
        isRoot
        groupId={groupId}
        projectId={projectId}
        projectPaperId={projectPaperId}
        currentUserId={currentUserId}
        myRole={myRole}
        isReplying={isReplying}
        onToggleReply={() => setIsReplying((prev) => !prev)}
        onDeleted={onDeleted}
      />

      {isReplying && !contribution.isDeleted ? (
        <div className="border-l-2 border-border pl-4">
          <LazyContributionComposer
            groupId={groupId}
            projectId={projectId}
            projectPaperId={projectPaperId}
            threadId={contribution.threadId}
            parentId={contribution.id}
            onCancel={() => setIsReplying(false)}
            onSuccess={(created) => {
              setIsReplying(false);
              onReplied?.(created);
            }}
          />
        </div>
      ) : null}

      {visibleReplies.length > 0 ? (
        <div className="space-y-3 border-l-2 border-border pl-4 pt-1">
          {visibleReplies.map((reply) => (
            <div
              key={reply.id}
              className="rounded-md border border-border bg-canvas/70 p-3.5"
            >
              <ContributionEntry
                item={reply}
                isRoot={false}
                groupId={groupId}
                projectId={projectId}
                projectPaperId={projectPaperId}
                currentUserId={currentUserId}
                myRole={myRole}
                onDeleted={onDeleted}
              />
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}

export interface ThreadContributionsListProps {
  initialItems: RootContributionDTO[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
  groupId: string;
  projectId: string;
  projectPaperId: string;
  threadId: string;
  currentUserId: string;
  myRole: GroupRole;
  typeFilter?: ContributionType;
  epistemicFilter?: EpistemicRole;
  emptyFallback: React.ReactNode;
}

function applyDeletionToItems(
  items: RootContributionDTO[],
  contributionId: string,
  parentId: string | null,
): RootContributionDTO[] {
  const deletedAt = new Date().toISOString();
  if (parentId === null) {
    return items.flatMap((root) => {
      if (root.id !== contributionId) {
        return [root];
      }
      const hasActiveReplies = root.replies.some((r) => !r.isDeleted);
      if (!hasActiveReplies) {
        return [];
      }
      return [
        {
          ...root,
          isDeleted: true,
          deletedAt,
          body: "",
        },
      ];
    });
  }

  return items.flatMap((root) => {
    if (root.id !== parentId) {
      return [root];
    }
    const nextReplies = root.replies.filter((r) => r.id !== contributionId);
    if (root.isDeleted && nextReplies.every((r) => r.isDeleted)) {
      return [];
    }
    return [{ ...root, replies: nextReplies }];
  });
}

function appendReplyToItems(
  items: RootContributionDTO[],
  reply: ContributionItemDTO,
): RootContributionDTO[] {
  if (!reply.parentId) {
    return items;
  }
  return items.map((root) => {
    if (root.id !== reply.parentId) {
      return root;
    }
    if (root.replies.some((existing) => existing.id === reply.id)) {
      return root;
    }
    return { ...root, replies: [...root.replies, reply] };
  });
}

export function ThreadContributionsList({
  initialItems,
  initialNextCursor,
  initialHasMore,
  groupId,
  projectId,
  projectPaperId,
  threadId,
  currentUserId,
  myRole,
  typeFilter,
  epistemicFilter,
  emptyFallback,
}: ThreadContributionsListProps) {
  const [items, setItems] = useState<RootContributionDTO[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  useEffect(() => {
    setItems((prev) => {
      if (prev.length <= initialItems.length) {
        return initialItems;
      }
      const refreshedIds = new Set(initialItems.map((item) => item.id));
      const extraLoaded = prev.filter((item) => !refreshedIds.has(item.id));
      return [...initialItems, ...extraLoaded];
    });
    setNextCursor((prev) => (prev === null && !initialHasMore ? null : prev ?? initialNextCursor));
    setHasMore((prev) => (prev ? prev : initialHasMore));
  }, [initialItems, initialNextCursor, initialHasMore]);

  useEffect(() => {
    function handleCreated(event: Event) {
      const created = (
        event as CustomEvent<{ contribution?: ContributionItemDTO }>
      ).detail?.contribution;
      if (!created || created.threadId !== threadId) {
        return;
      }
      if (created.parentId) {
        setItems((prev) => appendReplyToItems(prev, created));
        return;
      }
      if (typeFilter && created.contributionType !== typeFilter) {
        return;
      }
      if (epistemicFilter && created.epistemicRole !== epistemicFilter) {
        return;
      }
      setItems((prev) => {
        if (prev.some((existing) => existing.id === created.id)) {
          return prev;
        }
        return [...prev, { ...created, parentId: null, replies: [] }];
      });
    }
    window.addEventListener("converge:contribution-created", handleCreated);
    return () => {
      window.removeEventListener("converge:contribution-created", handleCreated);
    };
  }, [threadId, typeFilter, epistemicFilter]);

  function handleReplied(reply: ContributionItemDTO) {
    setItems((prev) => appendReplyToItems(prev, reply));
  }

  function handleDeleted(contributionId: string, parentId: string | null) {
    setItems((prev) => applyDeletionToItems(prev, contributionId, parentId));
    window.dispatchEvent(
      new CustomEvent("converge:contribution-deleted", {
        detail: { threadId },
      }),
    );
  }

  async function handleLoadMore() {
    if (!nextCursor || isLoadingMore) {
      return;
    }
    setIsLoadingMore(true);
    setLoadMoreError(null);
    try {
      const res = await loadMoreContributionsAction({
        groupId,
        projectId,
        threadId,
        cursor: nextCursor,
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(epistemicFilter ? { epistemic: epistemicFilter } : {}),
      });
      if (!res.ok || !res.data) {
        setLoadMoreError(
          !res.ok ? res.error : "Unable to load more notes right now.",
        );
        return;
      }
      const nextPage = res.data;
      setItems((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const appended = nextPage.items.filter((item) => !seen.has(item.id));
        return [...prev, ...appended];
      });
      setNextCursor(nextPage.nextCursor);
      setHasMore(nextPage.hasMore);
    } catch {
      setLoadMoreError("Unable to load more notes right now.");
    } finally {
      setIsLoadingMore(false);
    }
  }

  const visibleItems = items.filter(
    (item) => !item.isDeleted || item.replies.some((r) => !r.isDeleted),
  );

  if (visibleItems.length === 0 && !hasMore) {
    return <>{emptyFallback}</>;
  }

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        {visibleItems.map((contribution) => (
          <ContributionCard
            key={contribution.id}
            contribution={contribution}
            groupId={groupId}
            projectId={projectId}
            projectPaperId={projectPaperId}
            currentUserId={currentUserId}
            myRole={myRole}
            onDeleted={handleDeleted}
            onReplied={handleReplied}
          />
        ))}
      </div>

      {loadMoreError ? <Alert variant="error">{loadMoreError}</Alert> : null}

      {hasMore && nextCursor ? (
        <div className="flex justify-center pt-2">
          <Button
            type="button"
            variant="secondary"
            size="md"
            isLoading={isLoadingMore}
            loadingLabel="Loading more..."
            onClick={() => void handleLoadMore()}
          >
            Load more notes
          </Button>
        </div>
      ) : null}
    </div>
  );
}
