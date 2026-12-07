"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ErrorState } from "@/components/layout/states";
import { Button, buttonClasses } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChevronRightIcon } from "@/components/ui/icons";
import { removeSavedItemAction } from "@/modules/saved-items/actions";
import type { SavedItemDTO } from "@/modules/saved-items/types";
import {
  LazyInlineMarkdownMath,
  LazyMarkdownMathContent,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/lazy-markdown-content";

const PREVIEW_MAX_HEIGHT_PX = 112;
const OVERFLOW_EPSILON_PX = 4;

function ClampedSavedSummaryPreview({ summary }: { summary: string }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    const el = contentRef.current;
    if (!el) {
      return;
    }

    const measure = () => {
      setIsOverflowing(
        el.scrollHeight > PREVIEW_MAX_HEIGHT_PX + OVERFLOW_EPSILON_PX,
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

  return (
    <div
      className={
        isOverflowing ? "relative max-h-28 overflow-hidden" : "relative"
      }
    >
      <div ref={contentRef}>
        <LazyMarkdownMathContent
          content={summary}
          className="text-ink-secondary [&_p]:text-ink-secondary"
        />
      </div>
      {isOverflowing ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-canvas via-canvas/85 to-transparent"
        />
      ) : null}
    </div>
  );
}

export interface ProjectSavedItemsCardProps {
  projectId: string;
  initialItems: SavedItemDTO[] | null;
  initialTotalCount: number | null;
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

export function ProjectSavedItemsCard({
  projectId,
  initialItems,
  initialTotalCount,
}: ProjectSavedItemsCardProps) {
  const router = useRouter();
  const [items, setItems] = useState<SavedItemDTO[]>(initialItems ?? []);
  const [totalCount, setTotalCount] = useState<number>(
    initialTotalCount ?? initialItems?.length ?? 0,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmingRemoveId, setConfirmingRemoveId] = useState<string | null>(
    null,
  );
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    if (initialItems !== null) {
      setItems(initialItems);
    }
  }, [initialItems]);

  useEffect(() => {
    if (initialTotalCount !== null) {
      setTotalCount(initialTotalCount);
    }
  }, [initialTotalCount]);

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
      setTotalCount((prev) => Math.max(0, prev - 1));
      setConfirmingRemoveId(null);
      router.refresh();
    } catch {
      setErrorMessage("Unable to remove saved item right now.");
    } finally {
      setRemovingId(null);
    }
  }

  const hasLoadError = initialItems === null;
  const viewAllHref = `/saved?project=${encodeURIComponent(projectId)}`;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CardTitle>
                Saved
                {!hasLoadError ? (
                  <span className="ml-1.5 font-sans text-sm font-medium text-muted tabular-nums">
                    ({totalCount})
                  </span>
                ) : null}
              </CardTitle>
              <span className="inline-flex items-center rounded-full border border-border bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
                Private
              </span>
            </div>
            <CardDescription className="mt-1">
              Your most recent private saved notes from discussions in this
              project.
            </CardDescription>
          </div>
          <Link
            href={viewAllHref}
            className={buttonClasses({ variant: "secondary", size: "sm" })}
          >
            <span>View all</span>
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </Link>
        </div>
      </CardHeader>

      <CardContent>
        {hasLoadError ? (
          <ErrorState
            title="Unable to load saved notes"
            description="Refresh to retry loading your saved items."
          />
        ) : items.length === 0 ? (
          <p className="text-sm text-muted">
            No saved notes in this project yet. Bookmark any note inside a paper
            discussion to keep it here privately.
          </p>
        ) : (
          <div className="space-y-3">
            <ul className="space-y-3">
              {items.map((item) => {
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
                            <LazyInlineMarkdownMath content={item.title} />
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

                    <ClampedSavedSummaryPreview summary={item.summary} />

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-border/70 pt-2 text-xs text-muted">
                      {item.paperTitle ? (
                        <span className="max-w-[20rem] truncate font-medium text-ink">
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
                        <span className="italic text-muted">
                          (Original note removed)
                        </span>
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
          </div>
        )}
      </CardContent>
    </Card>
  );
}
