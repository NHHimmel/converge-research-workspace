"use client";

import { lazy, Suspense, useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { PlusIcon } from "@/components/ui/icons";

const LazyCreateThreadFormPanel = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/contribution-forms"
  ).then((mod) => ({ default: mod.CreateThreadFormPanel })),
);

export interface CreateThreadFormProps {
  groupId: string;
  projectId: string;
  projectPaperId: string;
  defaultExpanded?: boolean;
}

export function CreateThreadForm({
  groupId,
  projectId,
  projectPaperId,
  defaultExpanded = false,
}: CreateThreadFormProps) {
  const [isOpen, setIsOpen] = useState(defaultExpanded);
  const handleClose = useCallback(() => setIsOpen(false), []);

  if (!isOpen) {
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => setIsOpen(true)}
      >
        <PlusIcon className="h-3.5 w-3.5" />
        <span>New Thread</span>
      </Button>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-border bg-canvas p-4 text-xs text-muted">
          Loading thread form...
        </div>
      }
    >
      <LazyCreateThreadFormPanel
        groupId={groupId}
        projectId={projectId}
        projectPaperId={projectPaperId}
        defaultExpanded={defaultExpanded}
        onClose={handleClose}
      />
    </Suspense>
  );
}
