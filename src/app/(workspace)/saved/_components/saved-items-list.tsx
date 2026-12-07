"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/layout/states";
import { Button, buttonClasses } from "@/components/ui/button";
import { ChevronRightIcon } from "@/components/ui/icons";
import {
  loadMoreMySavedItemsAction,
  removeSavedItemAction,
} from "@/modules/saved-items/actions";
import type {
  SavedCategoryDTO,
  SavedItemDTO,
} from "@/modules/saved-items/types";
import {
  LazyInlineMarkdownMath,
  LazyMarkdownMathContent,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/lazy-markdown-content";

const LazySaveItemModal = lazy(() =>
  import("@/components/saved-items/save-item-modal").then((mod) => ({
    default: mod.SaveItemModal,
  })),
);

const COLLAPSED_MAX_HEIGHT_PX = 192;
const OVERFLOW_EPSILON_PX = 4;

function CollapsibleSavedSummary({ summary }: { summary: string }) {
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
  }, [summary]);

  const isClamped = !expanded && isOverflowing;

  return (
    <div>
      <div
        className={
          isClamped ? "relative max-h-48 overflow-hidden" : "relative"
        }
      >
        <div ref={contentRef}>
          <LazyMarkdownMathContent
            content={summary}
            className="text-ink-secondary [&_p]:text-ink-secondary"
          />
        </div>
        {isClamped ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-surface via-surface/85 to-transparent"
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

export interface SavedItemsListProps {
  initialItems: SavedItemDTO[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
  initialCategories: SavedCategoryDTO[];
  activeCategoryId?: string;
  activeProjectId?: string;
  hasFilters: boolean;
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

function formatSourceAnchor(
  anchor: SavedItemDTO["sourceAnchor"],
): string | null {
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

export function SavedItemsList({
  initialItems,
  initialNextCursor,
  initialHasMore,
  initialCategories,
  activeCategoryId,
  activeProjectId,
  hasFilters,
}: SavedItemsListProps) {
  const router = useRouter();
  const [items, setItems] = useState<SavedItemDTO[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);
  const [categories, setCategories] =
    useState<SavedCategoryDTO[]>(initialCategories);

  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmingRemoveId, setConfirmingRemoveId] = useState<string | null>(
    null,
  );
  const [removingId, setRemovingId] = useState<string | null>(null);

  const [editingItem, setEditingItem] = useState<SavedItemDTO | null>(null);
  const editTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setItems(initialItems);
    setNextCursor(initialNextCursor);
    setHasMore(initialHasMore);
  }, [initialItems, initialNextCursor, initialHasMore]);

  useEffect(() => {
    setCategories(initialCategories);
  }, [initialCategories]);

  async function handleShowMore() {
    if (!nextCursor || isLoadingMore) {
      return;
    }
    setIsLoadingMore(true);
    setErrorMessage(null);
    try {
      const res = await loadMoreMySavedItemsAction({
        cursor: nextCursor,
        ...(activeCategoryId ? { categoryId: activeCategoryId } : {}),
        ...(activeProjectId ? { projectId: activeProjectId } : {}),
        limit: 20,
      });

      if (!res.ok || !res.data) {
        setErrorMessage(
          !res.ok ? res.error : "Unable to load more saved items right now.",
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
      setErrorMessage("Unable to load more saved items right now.");
    } finally {
      setIsLoadingMore(false);
    }
  }

  async function handleConfirmRemove(savedItemId: string) {
    if (removingId) {
      return;
    }
    setRemovingId(savedItemId);
    setErrorMessage(null);
    try {
      const res = await removeSavedItemAction({ savedItemId });
      if (!res.ok) {
        setErrorMessage(res.error || "Unable to remove saved item right now.");
        return;
      }
      setItems((prev) => prev.filter((item) => item.id !== savedItemId));
      setConfirmingRemoveId(null);
      router.refresh();
    } catch {
      setErrorMessage("Unable to remove saved item right now.");
    } finally {
      setRemovingId(null);
    }
  }

  function handleCategoryCreated(category: SavedCategoryDTO) {
    setCategories((prev) => {
      if (prev.some((existing) => existing.id === category.id)) {
        return prev;
      }
      return [...prev, category];
    });
  }

  function handleSavedUpdate(updated: SavedItemDTO) {
    setItems((prev) => {
      if (activeCategoryId && updated.categoryId !== activeCategoryId) {
        return prev.filter((item) => item.id !== updated.id);
      }
      return prev.map((item) => (item.id === updated.id ? updated : item));
    });
  }

  function handleRemovedFromModal(savedItemId: string) {
    setItems((prev) => prev.filter((item) => item.id !== savedItemId));
  }

  if (items.length === 0) {
    return (
      <EmptyState
        title={
          hasFilters
            ? "No saved items match your filters"
            : "No saved items yet"
        }
        description={
          hasFilters
            ? "Try clearing your category or project filter to view all of your private saved notes."
            : "Bookmark any note in a paper discussion to collect research gaps, key ideas, and methodology notes privately here."
        }
        action={
          hasFilters ? (
            <Link
              href="/saved"
              className={buttonClasses({ variant: "secondary", size: "md" })}
            >
              Reset filters
            </Link>
          ) : (
            <Link
              href="/papers"
              className={buttonClasses({ variant: "primary", size: "md" })}
            >
              Browse Papers
            </Link>
          )
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <ul className="space-y-3">
        {items.map((item) => {
          const anchorText = formatSourceAnchor(item.sourceAnchor);
          const projectHref = `/groups/${item.groupId}/projects/${item.projectId}`;
          const provenanceHref =
            item.projectPaperId && item.threadId
              ? `${projectHref}/papers/${item.projectPaperId}?thread=${item.threadId}#contribution-${item.sourceContributionId}`
              : null;
          const isConfirming = confirmingRemoveId === item.id;
          const isRemovingThis = removingId === item.id;

          return (
            <li
              key={item.id}
              className="space-y-3 rounded-lg border border-border bg-surface p-5 shadow-2xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-full border border-crimson-border bg-crimson-tint px-2.5 py-0.5 text-xs font-medium leading-4 text-crimson-ink">
                      {item.categoryName}
                    </span>
                    <span className="text-xs text-muted tabular-nums">
                      Saved {formatDate(item.createdAt)}
                    </span>
                  </div>
                  <h2 className="font-serif text-base font-semibold leading-snug text-ink">
                    <LazyInlineMarkdownMath content={item.title} />
                  </h2>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {isConfirming ? (
                    <>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        isLoading={isRemovingThis}
                        loadingLabel="Removing..."
                        onClick={() => void handleConfirmRemove(item.id)}
                      >
                        Remove
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={isRemovingThis}
                        onClick={() => setConfirmingRemoveId(null)}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={(event) => {
                          editTriggerRef.current = event.currentTarget;
                          setEditingItem(item);
                        }}
                        className="rounded-md px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:bg-surface-subtle hover:text-ink cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingRemoveId(item.id)}
                        className="rounded-md px-2.5 py-1 text-xs font-medium text-crimson transition-colors hover:bg-crimson-tint hover:text-crimson-hover cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </div>

              <CollapsibleSavedSummary summary={item.summary} />

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                  <Link
                    href={projectHref}
                    className="font-medium text-ink transition-colors hover:text-crimson hover:underline"
                  >
                    {item.groupName} · {item.projectTitle}
                  </Link>
                  {item.paperTitle ? (
                    <>
                      <span aria-hidden="true">/</span>
                      <span className="truncate max-w-[22rem] text-ink-secondary">
                        {item.paperTitle}
                      </span>
                    </>
                  ) : null}
                  <span>
                    · From{" "}
                    <strong className="font-medium text-ink">
                      {item.sourceAuthorDisplayName}
                    </strong>
                  </span>
                  {anchorText ? (
                    <span className="rounded border border-border bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary">
                      {anchorText}
                    </span>
                  ) : null}
                  {item.isSourceDeleted ? (
                    <span className="italic text-muted">
                      (Original note removed)
                    </span>
                  ) : null}
                </div>

                {provenanceHref ? (
                  <Link
                    href={provenanceHref}
                    className={buttonClasses({
                      variant: "ghost",
                      size: "sm",
                      className:
                        "h-7 px-2 text-crimson hover:bg-crimson-tint hover:text-crimson-hover",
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

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-md border border-crimson-border bg-crimson-tint px-3.5 py-2.5 text-xs text-crimson-ink"
        >
          {errorMessage}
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
            onClick={() => void handleShowMore()}
          >
            Show more
          </Button>
        </div>
      ) : null}

      {editingItem ? (
        <Suspense fallback={null}>
          <LazySaveItemModal
            key={editingItem.id}
            isOpen
            onClose={() => {
              setEditingItem(null);
              editTriggerRef.current?.focus();
            }}
            groupId={editingItem.groupId}
            projectId={editingItem.projectId}
            projectPaperId={editingItem.projectPaperId || undefined}
            sourceContributionId={editingItem.sourceContributionId}
            existingSavedItem={{
              id: editingItem.id,
              categoryId: editingItem.categoryId,
              categoryName: editingItem.categoryName,
              title: editingItem.title,
              summary: editingItem.summary,
              createdAt: editingItem.createdAt,
              updatedAt: editingItem.updatedAt,
            }}
            categories={categories}
            onCategoryCreated={handleCategoryCreated}
            onSaved={handleSavedUpdate}
            onRemoved={(removed) => handleRemovedFromModal(removed.savedItemId)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
