"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField, Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { updateThreadAction } from "@/modules/discussions/actions";
import type {
  DiscussionActionResult,
  ThreadListItemDTO,
} from "@/modules/discussions/types";

export interface EditThreadTitleFormProps {
  groupId: string;
  projectId: string;
  threadId: string;
  initialTitle: string;
  onCancel: () => void;
  onSaved: (newTitle: string) => void;
}

export function EditThreadTitleForm({
  groupId,
  projectId,
  threadId,
  initialTitle,
  onCancel,
  onSaved,
}: EditThreadTitleFormProps) {
  const router = useRouter();
  const inputId = useId();
  const [draftTitle, setDraftTitle] = useState(initialTitle);
  const handledSuccessRef = useRef<string | null>(null);

  const [actionState, formAction] = useActionState<
    DiscussionActionResult<ThreadListItemDTO> | null,
    FormData
  >(updateThreadAction, null);

  useEffect(() => {
    if (actionState?.ok && actionState.data) {
      const marker = `${actionState.data.id}:${actionState.data.updatedAt}:${actionState.data.title}`;
      if (handledSuccessRef.current !== marker) {
        handledSuccessRef.current = marker;
        onSaved(actionState.data.title);
        router.refresh();
      }
    }
  }, [actionState, onSaved, router]);

  const fieldErrors =
    actionState && !actionState.ok ? actionState.fieldErrors : undefined;

  return (
    <form
      action={formAction}
      className="space-y-3 rounded-md border border-border bg-canvas p-3.5"
    >
      <input type="hidden" name="groupId" value={groupId} />
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="threadId" value={threadId} />

      {actionState && !actionState.ok ? (
        <Alert variant="error">{actionState.error}</Alert>
      ) : null}

      <FormField
        htmlFor={inputId}
        label="Edit thread title"
        required
        hint="Editable by the creator within 15 minutes before another member replies. Supports inline Markdown and $LaTeX$."
        error={fieldErrors?.title}
      >
        <Input
          id={inputId}
          name="title"
          type="text"
          required
          maxLength={200}
          autoFocus
          value={draftTitle}
          onChange={(event) => setDraftTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              onCancel();
            }
          }}
          hasError={Boolean(fieldErrors?.title)}
        />
      </FormField>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton variant="primary" size="sm" pendingLabel="Saving...">
          Save
        </SubmitButton>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
