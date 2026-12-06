"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { ChevronRightIcon } from "@/components/ui/icons";
import {
  loadMoreProjectSavedItemsAction,
  removeSavedItemAction,
} from "@/modules/saved-items/actions";
import type { SavedItemDTO } from "@/modules/saved-items/types";

const INITIAL_VISIBLE_COUNT = 4;

export interface ProjectSavedItemsListProps {
  groupId: string;
  projectId: string;
  initialItems: SavedItemDTO[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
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

export function ProjectSavedItemsList({
  groupId,
  projectId,
  initialItems,
  initialNextCursor,
  initialHasMore,
}: ProjectSavedItemsListProps) {
  const router = useRouter();
  const [items, setItems] = useState<SavedItemDTO[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);
  const [visibleCount, setVisibleCount] = useState<number>(
    INITIAL_VISIBLE_COUNT,
  );
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmingRemoveId, setConfirmingRemoveId] = useState<string | null>(
    null,
  );
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    setItems(initialItems);
    setNextCursor(initialNextCursor);
    setHasMore(initialHasMore);
    setVisibleCount((prev) => Math.max(INITIAL_VISIBLE_COUNT, prev));
  }, [initialItems, initialNextCursor, initialHasMore]);

  async function handleShowMore() {
    setErrorMessage(null);

    if (items.length > visibleCount) {
      setVisibleCount(items.length);
      return;
    }

    if (!hasMore || !nextCursor || isLoadingMore) {
      return;
    }

    setIsLoadingMore(true);
    try {
      const res = await loadMoreProjectSavedItemsAction({
        groupId,
        projectId,
        cursor: nextCursor,
        limit: 8,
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
        const merged = [...prev, ...appended];
        setVisibleCount(merged.length);
        return merged;
      });
      setNextCursor(nextPage.nextCursor);
      setHasMore(nextPage.hasMore);
    } catch {
      setErrorMessage("Unable to load more saved items right now.");
    } finally {
      setIsLoadingMore(false);
    }
  }

  function handleShowLess() {
    setVisibleCount(INITIAL_VISIBLE_COUNT);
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

  if (items.length === 0) {
    return (
      <p className="text-sm text-muted">
        No saved notes in this project yet. Bookmark any note inside a paper
        discussion to keep it here privately.
      </p>
    );
  }

  const visibleItems = items.slice(0, visibleCount);
  const canShowMore = items.length > visibleCount || (hasMore && Boolean(nextCursor));
  const canShowLess = visibleCount > INITIAL_VISIBLE_COUNT && items.length > INITIAL_VISIBLE_COUNT;

  return (
    <div className="space-y-3">
      <ul className="space-y-3">
        {visibleItems.map((item) => {
          const anchorText = formatSourceAnchor(item.sourceAnchor);
          const provenanceHref =
            item.projectPaperId && item.threadId
              ? `/groups/${item.groupId}/projects/${item.projectId}/papers/${item.projectPaperId}?thread=${item.threadId}#contribution-${item.sourceContributionId}`
              : null;
          const isConfirming = confirmingRemoveId === item.id;
          const isRemovingThis = removingId === item.id;

          return (
            <li
              key={item.id}
              className="space-y-2.5 rounded-md border border-border bg-canvas p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-full border border-crimson-border bg-crimson-tint px-2.5 py-0.5 text-xs font-medium leading-4 text-crimson-ink">
                      {item.categoryName}
                    </span>
                    <h3 className="font-serif text-sm font-semibold text-ink">
                      {item.title}
                    </h3>
                  </div>
                </div>

                {isConfirming ? (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      isLoading={isRemovingThis}
                      loadingLabel="Removing..."
                      onClick={() => void handleConfirmRemove(item.id)}
                    >
                      Confirm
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
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingRemoveId(item.id)}
                    className="rounded-md px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-crimson-tint hover:text-crimson cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
                  >
                    Remove
                  </button>
                )}
              </div>

              <p className="text-sm leading-relaxed text-ink-secondary whitespace-pre-line">
                {item.summary}
              </p>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-border/70 pt-2 text-xs text-muted">
                {item.paperTitle ? (
                  <span className="truncate max-w-[20rem] font-medium text-ink">
                    {item.paperTitle}
                  </span>
                ) : null}
                <span>
                  From{" "}
                  <strong className="font-medium text-ink">
                    {item.sourceAuthorDisplayName}
                  </strong>
                </span>
                {anchorText ? (
                  <span className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary">
                    {anchorText}
                  </span>
                ) : null}
                {item.isSourceDeleted ? (
                  <span className="italic text-muted">(Original note removed)</span>
                ) : null}
                {provenanceHref ? (
                  <Link
                    href={provenanceHref}
                    className={buttonClasses({
                      variant: "ghost",
                      size: "sm",
                      className:
                        "ml-auto h-7 px-2 text-crimson hover:bg-crimson-tint hover:text-crimson-hover",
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

      {canShowMore || canShowLess ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            {canShowMore ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                isLoading={isLoadingMore}
                loadingLabel="Loading..."
                onClick={() => void handleShowMore()}
              >
                Show more
              </Button>
            ) : null}
            {canShowLess ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isLoadingMore}
                onClick={handleShowLess}
              >
                Show less
              </Button>
            ) : null}
          </div>
          <Link
            href="/saved"
            className="text-xs font-medium text-crimson transition-colors hover:text-crimson-hover hover:underline"
          >
            View all in Saved
          </Link>
        </div>
      ) : null}
    </div>
  );
}
