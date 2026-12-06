"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField, Input } from "@/components/ui/field";
import { PlusIcon } from "@/components/ui/icons";
import { SubmitButton } from "@/components/ui/submit-button";
import { createThreadAction } from "@/modules/discussions/actions";
import type {
  DiscussionActionResult,
  ThreadListItemDTO,
} from "@/modules/discussions/types";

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
  const router = useRouter();
  const inputId = useId();
  const [isOpen, setIsOpen] = useState(defaultExpanded);
  const [title, setTitle] = useState("");
  const lastCreatedIdRef = useRef<string | null>(null);

  const [actionState, formAction] = useActionState<
    DiscussionActionResult<ThreadListItemDTO> | null,
    FormData
  >(createThreadAction, null);

  useEffect(() => {
    if (
      actionState?.ok &&
      actionState.data?.id &&
      lastCreatedIdRef.current !== actionState.data.id
    ) {
      lastCreatedIdRef.current = actionState.data.id;
      setTitle("");
      if (!defaultExpanded) {
        setIsOpen(false);
      }
      router.push(
        `/groups/${groupId}/projects/${projectId}/papers/${projectPaperId}?thread=${actionState.data.id}`,
      );
      router.refresh();
    }
  }, [
    actionState,
    defaultExpanded,
    groupId,
    projectId,
    projectPaperId,
    router,
  ]);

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

  const fieldErrors =
    actionState && !actionState.ok ? actionState.fieldErrors : undefined;

  return (
    <form
      action={formAction}
      className="rounded-lg border border-border bg-canvas p-4 space-y-3"
    >
      <input type="hidden" name="groupId" value={groupId} />
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="projectPaperId" value={projectPaperId} />

      {actionState && !actionState.ok ? (
        <Alert variant="error">{actionState.error}</Alert>
      ) : null}

      <FormField
        htmlFor={inputId}
        label="New discussion thread"
        required
        hint="Focus on a method, section, or question. Supports inline Markdown and $LaTeX$."
        error={fieldErrors?.title}
      >
        <Input
          id={inputId}
          name="title"
          type="text"
          required
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="e.g. Dataset generalization & baseline fairness"
          hasError={Boolean(fieldErrors?.title)}
        />
      </FormField>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton
          variant="primary"
          size="sm"
          pendingLabel="Creating thread..."
        >
          Create thread
        </SubmitButton>
        {!defaultExpanded ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setIsOpen(false)}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
