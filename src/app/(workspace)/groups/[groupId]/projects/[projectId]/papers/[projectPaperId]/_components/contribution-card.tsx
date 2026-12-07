"use client";

import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { AvatarInitials } from "@/components/layout/avatar-initials";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  ContributionType,
  EpistemicRole,
  GroupRole,
} from "@/lib/validation/primitives";
import {
  loadMoreContributionsAction,
  toggleUpvoteAction,
} from "@/modules/discussions/actions";
import type {
  ContributionAnchorDTO,
  ContributionItemDTO,
  ContributionSavedItemDTO,
  RootContributionDTO,
} from "@/modules/discussions/types";
import type { SavedCategoryDTO } from "@/modules/saved-items/types";
import {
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

const LazyDeleteContributionDialog = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/contribution-forms"
  ).then((mod) => ({ default: mod.DeleteContributionDialog })),
);

const LazySaveItemModal = lazy(() =>
  import("@/components/saved-items/save-item-modal").then((mod) => ({
    default: mod.SaveItemModal,
  })),
);

function UpvoteArrowIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 4 4.5 13H9.5V20H14.5V13H19.5L12 4Z" />
    </svg>
  );
}

function ReplyIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 17 4 12l5-5" />
      <path d="M20 18v-2a4 4 0 0 0-4-4H4" />
    </svg>
  );
}

function SaveBookmarkIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
    </svg>
  );
}

function MoreDotsIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  );
}

const COLLAPSED_MAX_HEIGHT_PX = 288;
const OVERFLOW_EPSILON_PX = 4;

function CollapsibleCommentBody({
  body,
  isRoot,
}: {
  body: string;
  isRoot: boolean;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    const el = contentRef.current;
    if (!el) {
      return;
    }

    const measure = () => {
      setIsOverflowing(
        el.scrollHeight > COLLAPSED_MAX_HEIGHT_PX + OVERFLOW_EPSILON_PX,
      );
    };

    measure();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [body]);

  const isClamped = !expanded && isOverflowing;

  return (
    <div>
      <div
        className={
          isClamped ? "relative max-h-72 overflow-hidden" : "relative"
        }
      >
        <div ref={contentRef}>
          <LazyMarkdownMathContent content={body} />
        </div>
        {isClamped ? (
          <div
            aria-hidden="true"
            className={[
              "pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t to-transparent",
              isRoot
                ? "from-surface via-surface/85"
                : "from-canvas via-canvas/85",
            ].join(" ")}
          />
        ) : null}
      </div>
      {isOverflowing ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="mt-1.5 text-xs font-medium text-crimson transition-colors hover:text-crimson-hover hover:underline cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      ) : null}
    </div>
  );
}

export interface ContributionCardProps {
  contribution: RootContributionDTO;
  groupId: string;
  projectId: string;
  projectPaperId: string;
  currentUserId: string;
  myRole: GroupRole;
  onOpenSaveModal: (
    item: ContributionItemDTO,
    triggerEl: HTMLButtonElement | null,
  ) => void;
  onUpvoteChange: (
    contributionId: string,
    parentId: string | null,
    upvoted: boolean,
    upvoteCount: number,
  ) => void;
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
  onOpenSaveModal: (
    item: ContributionItemDTO,
    triggerEl: HTMLButtonElement | null,
  ) => void;
  onUpvoteChange: (
    contributionId: string,
    parentId: string | null,
    upvoted: boolean,
    upvoteCount: number,
  ) => void;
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
  onOpenSaveModal,
  onUpvoteChange,
  onDeleted,
}: ContributionEntryProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const [upvoted, setUpvoted] = useState(item.viewerHasUpvoted);
  const [upvoteCount, setUpvoteCount] = useState(item.upvoteCount);
  const [upvoteError, setUpvoteError] = useState<string | null>(null);
  const isUpvotingRef = useRef(false);

  const menuContainerRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!isUpvotingRef.current) {
      setUpvoted(item.viewerHasUpvoted);
      setUpvoteCount(item.upvoteCount);
    }
  }, [item.viewerHasUpvoted, item.upvoteCount]);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuOpen(false);
        menuTriggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const isAuthor = item.author.id === currentUserId;
  const isModerator = myRole === "owner" || myRole === "admin";
  const canEdit = !item.isDeleted && isAuthor;
  const canDelete = !item.isDeleted && (isAuthor || isModerator);
  const showOverflowMenu = canEdit || canDelete;
  const isModeratingPeer = isModerator && !isAuthor;
  const isSaved = item.viewerSavedItem !== null;

  async function handleToggleUpvote() {
    if (isUpvotingRef.current) {
      return;
    }
    isUpvotingRef.current = true;
    setUpvoteError(null);

    const prevUpvoted = upvoted;
    const prevCount = upvoteCount;
    const nextUpvoted = !prevUpvoted;
    const nextCount = Math.max(0, prevCount + (nextUpvoted ? 1 : -1));

    setUpvoted(nextUpvoted);
    setUpvoteCount(nextCount);

    try {
      const res = await toggleUpvoteAction({
        groupId,
        projectId,
        contributionId: item.id,
      });

      if (!res.ok || !res.data) {
        setUpvoted(prevUpvoted);
        setUpvoteCount(prevCount);
        setUpvoteError(
          !res.ok ? res.error : "Unable to update upvote right now.",
        );
        return;
      }

      setUpvoted(res.data.upvoted);
      setUpvoteCount(res.data.upvoteCount);
      onUpvoteChange(
        item.id,
        item.parentId,
        res.data.upvoted,
        res.data.upvoteCount,
      );
    } catch {
      setUpvoted(prevUpvoted);
      setUpvoteCount(prevCount);
      setUpvoteError("Unable to update upvote right now.");
    } finally {
      isUpvotingRef.current = false;
    }
  }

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

      <CollapsibleCommentBody body={item.body} isRoot={isRoot} />

      <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-pressed={upvoted}
            aria-label={
              upvoted
                ? `Remove upvote (${upvoteCount})`
                : `Upvote note (${upvoteCount})`
            }
            title={upvoted ? "Remove upvote" : "Upvote"}
            onClick={() => void handleToggleUpvote()}
            className={[
              "inline-flex h-8 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson",
              upvoted
                ? "border-crimson-border bg-crimson-tint text-crimson"
                : "border-transparent text-muted hover:bg-surface-subtle hover:text-ink",
            ].join(" ")}
          >
            <UpvoteArrowIcon filled={upvoted} />
            <span className="tabular-nums">{upvoteCount}</span>
          </button>

          {isRoot && onToggleReply ? (
            <button
              type="button"
              aria-expanded={isReplying}
              aria-label={isReplying ? "Close reply composer" : "Reply to note"}
              title={isReplying ? "Close reply" : "Reply"}
              onClick={onToggleReply}
              className={[
                "inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson",
                isReplying
                  ? "border-crimson-border bg-crimson-tint text-crimson"
                  : "border-transparent text-muted hover:bg-surface-subtle hover:text-ink",
              ].join(" ")}
            >
              <ReplyIcon />
            </button>
          ) : null}

          <button
            ref={saveButtonRef}
            type="button"
            aria-pressed={isSaved}
            aria-label={isSaved ? "Edit saved note" : "Save note"}
            title={isSaved ? "Saved — click to edit or remove" : "Save note"}
            onClick={() => onOpenSaveModal(item, saveButtonRef.current)}
            className={[
              "inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson",
              isSaved
                ? "border-crimson-border bg-crimson-tint text-crimson hover:bg-crimson-tint-hover"
                : "border-transparent text-muted hover:bg-surface-subtle hover:text-ink",
            ].join(" ")}
          >
            <SaveBookmarkIcon filled={isSaved} />
          </button>
        </div>

        {showOverflowMenu ? (
          <div ref={menuContainerRef} className="relative">
            <button
              ref={menuTriggerRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              aria-label="More note actions"
              title="More actions"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-muted transition-colors hover:bg-surface-subtle hover:text-ink cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
            >
              <MoreDotsIcon />
            </button>

            {menuOpen ? (
              <div
                id={menuId}
                role="menu"
                aria-label="Note actions"
                className="absolute right-0 top-full z-20 mt-1 w-36 rounded-md border border-border bg-canvas py-1 shadow-md"
              >
                {canEdit ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setIsEditing((prev) => !prev);
                    }}
                    className="flex w-full items-center px-3 py-1.5 text-left text-xs font-medium text-ink transition-colors hover:bg-surface-subtle cursor-pointer"
                  >
                    {isEditing ? "Close edit" : "Edit"}
                  </button>
                ) : null}

                {canDelete ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setDeleteDialogOpen(true);
                    }}
                    className="flex w-full items-center px-3 py-1.5 text-left text-xs font-medium text-crimson transition-colors hover:bg-crimson-tint cursor-pointer"
                  >
                    Delete
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {upvoteError ? (
        <div
          role="alert"
          className="rounded-md border border-crimson-border bg-crimson-tint px-3 py-1.5 text-xs text-crimson-ink"
        >
          {upvoteError}
        </div>
      ) : null}

      {isEditing ? (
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
            onCancel={() => setIsEditing(false)}
            onSuccess={() => setIsEditing(false)}
          />
        </Suspense>
      ) : null}

      {deleteDialogOpen ? (
        <Suspense fallback={null}>
          <LazyDeleteContributionDialog
            isOpen={deleteDialogOpen}
            onClose={() => {
              setDeleteDialogOpen(false);
              menuTriggerRef.current?.focus();
            }}
            groupId={groupId}
            projectId={projectId}
            projectPaperId={projectPaperId}
            contributionId={item.id}
            parentId={item.parentId}
            isModeratingPeer={isModeratingPeer}
            onDeleted={onDeleted}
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
  onOpenSaveModal,
  onUpvoteChange,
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
        onOpenSaveModal={onOpenSaveModal}
        onUpvoteChange={onUpvoteChange}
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
              className="rounded-md border border-border bg-canvas p-3.5"
            >
              <ContributionEntry
                item={reply}
                isRoot={false}
                groupId={groupId}
                projectId={projectId}
                projectPaperId={projectPaperId}
                currentUserId={currentUserId}
                myRole={myRole}
                onOpenSaveModal={onOpenSaveModal}
                onUpvoteChange={onUpvoteChange}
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
  initialSavedCategories: SavedCategoryDTO[];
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

function updateContributionInItems(
  items: RootContributionDTO[],
  contributionId: string,
  parentId: string | null,
  updater: (entry: ContributionItemDTO) => ContributionItemDTO,
): RootContributionDTO[] {
  if (parentId === null) {
    return items.map((root) =>
      root.id === contributionId
        ? { ...updater(root), parentId: null, replies: root.replies }
        : root,
    );
  }
  return items.map((root) => {
    if (root.id !== parentId) {
      return root;
    }
    return {
      ...root,
      replies: root.replies.map((reply) =>
        reply.id === contributionId ? updater(reply) : reply,
      ),
    };
  });
}

export function ThreadContributionsList({
  initialItems,
  initialNextCursor,
  initialHasMore,
  initialSavedCategories,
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

  const [savedCategories, setSavedCategories] = useState<SavedCategoryDTO[]>(
    initialSavedCategories,
  );
  const [saveTarget, setSaveTarget] = useState<ContributionItemDTO | null>(null);
  const saveTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setSavedCategories((prev) => {
      if (initialSavedCategories.length === 0 && prev.length > 0) {
        return prev;
      }
      const byId = new Map<string, SavedCategoryDTO>();
      for (const cat of initialSavedCategories) {
        byId.set(cat.id, cat);
      }
      for (const cat of prev) {
        if (!byId.has(cat.id)) {
          byId.set(cat.id, cat);
        }
      }
      return Array.from(byId.values());
    });
  }, [initialSavedCategories]);

  useEffect(() => {
    setItems((prev) => {
      if (prev.length <= initialItems.length) {
        return initialItems;
      }
      const refreshedIds = new Set(initialItems.map((item) => item.id));
      const extraLoaded = prev.filter((item) => !refreshedIds.has(item.id));
      return [...initialItems, ...extraLoaded];
    });
    setNextCursor((prev) =>
      prev === null && !initialHasMore ? null : (prev ?? initialNextCursor),
    );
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

  function handleUpvoteChange(
    contributionId: string,
    parentId: string | null,
    upvoted: boolean,
    upvoteCount: number,
  ) {
    setItems((prev) =>
      updateContributionInItems(prev, contributionId, parentId, (entry) => ({
        ...entry,
        viewerHasUpvoted: upvoted,
        upvoteCount,
      })),
    );
  }

  function handleSavedItemChange(
    contributionId: string,
    parentId: string | null,
    nextSavedItem: ContributionSavedItemDTO | null,
  ) {
    setItems((prev) =>
      updateContributionInItems(prev, contributionId, parentId, (entry) => ({
        ...entry,
        viewerSavedItem: nextSavedItem,
      })),
    );
  }

  function handleCategoryCreated(category: SavedCategoryDTO) {
    setSavedCategories((prev) => {
      if (prev.some((existing) => existing.id === category.id)) {
        return prev;
      }
      return [...prev, category];
    });
  }

  function handleOpenSaveModal(
    item: ContributionItemDTO,
    triggerEl: HTMLButtonElement | null,
  ) {
    saveTriggerRef.current = triggerEl;
    setSaveTarget(item);
  }

  function handleCloseSaveModal() {
    setSaveTarget(null);
    saveTriggerRef.current?.focus();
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
            onOpenSaveModal={handleOpenSaveModal}
            onUpvoteChange={handleUpvoteChange}
            onDeleted={handleDeleted}
            onReplied={handleReplied}
          />
        ))}
      </div>

      {loadMoreError ? (
        <div
          role="alert"
          className="rounded-md border border-crimson-border bg-crimson-tint px-3.5 py-2.5 text-xs text-crimson-ink"
        >
          {loadMoreError}
        </div>
      ) : null}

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

      {saveTarget ? (
        <Suspense fallback={null}>
          <LazySaveItemModal
            key={`${saveTarget.id}:${saveTarget.viewerSavedItem?.id ?? "new"}`}
            isOpen
            onClose={handleCloseSaveModal}
            groupId={groupId}
            projectId={projectId}
            projectPaperId={projectPaperId}
            sourceContributionId={saveTarget.id}
            defaultSummary={saveTarget.body}
            existingSavedItem={saveTarget.viewerSavedItem}
            categories={savedCategories}
            onCategoryCreated={handleCategoryCreated}
            onSaved={(saved) =>
              handleSavedItemChange(saveTarget.id, saveTarget.parentId, {
                id: saved.id,
                categoryId: saved.categoryId,
                categoryName: saved.categoryName,
                title: saved.title,
                summary: saved.summary,
                createdAt: saved.createdAt,
                updatedAt: saved.updatedAt,
              })
            }
            onRemoved={() =>
              handleSavedItemChange(saveTarget.id, saveTarget.parentId, null)
            }
          />
        </Suspense>
      ) : null}
    </div>
  );
}
