"use client";

import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { PencilIcon } from "@/components/ui/icons";
import { THREAD_EDIT_WINDOW_MS } from "@/modules/discussions/types";
import { LazyInlineMarkdownMath } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/lazy-markdown-content";

const LazyEditThreadTitleForm = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/edit-thread-title-form"
  ).then((mod) => ({ default: mod.EditThreadTitleForm })),
);

export interface ThreadHeaderCardProps {
  groupId: string;
  projectId: string;
  threadId: string;
  initialTitle: string;
  createdAt: string;
  canEdit: boolean;
  statusBadge: ReactNode;
  meta: ReactNode;
  resolveControl?: ReactNode;
}

export function ThreadHeaderCard({
  groupId,
  projectId,
  threadId,
  initialTitle,
  createdAt,
  canEdit,
  statusBadge,
  meta,
  resolveControl,
}: ThreadHeaderCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [displayTitle, setDisplayTitle] = useState(initialTitle);
  const [windowExpired, setWindowExpired] = useState(false);

  useEffect(() => {
    setDisplayTitle(initialTitle);
  }, [initialTitle]);

  useEffect(() => {
    if (!canEdit) {
      return;
    }
    const createdMs = Date.parse(createdAt);
    if (Number.isNaN(createdMs)) {
      setWindowExpired(true);
      return;
    }
    const remainingMs = createdMs + THREAD_EDIT_WINDOW_MS - Date.now();
    if (remainingMs <= 0) {
      setWindowExpired(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setWindowExpired(true);
    }, remainingMs);
    return () => window.clearTimeout(timer);
  }, [canEdit, createdAt]);

  if (isEditing) {
    return (
      <Suspense
        fallback={
          <div className="rounded-md border border-border bg-canvas p-3.5 text-xs text-muted">
            Loading editor...
          </div>
        }
      >
        <LazyEditThreadTitleForm
          groupId={groupId}
          projectId={projectId}
          threadId={threadId}
          initialTitle={displayTitle}
          onCancel={() => setIsEditing(false)}
          onSaved={(newTitle) => {
            setDisplayTitle(newTitle);
            setIsEditing(false);
          }}
        />
      </Suspense>
    );
  }

  const showEditButton = canEdit && !windowExpired;

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 break-words text-base font-semibold leading-snug tracking-tight text-ink">
            <LazyInlineMarkdownMath content={displayTitle} allowLinks />
          </h2>
          <span className="shrink-0">{statusBadge}</span>
        </div>
        {meta}
      </div>

      {showEditButton || resolveControl ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {showEditButton ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsEditing(true)}
              className="shrink-0 whitespace-nowrap text-muted hover:bg-crimson-tint hover:text-crimson"
            >
              <PencilIcon className="h-3.5 w-3.5" />
              <span>Edit</span>
            </Button>
          ) : null}
          {resolveControl}
        </div>
      ) : null}
    </div>
  );
}
