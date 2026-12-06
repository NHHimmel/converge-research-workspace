"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { FormField, Input, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { createGroupAction } from "@/modules/groups/actions";
import type { GroupActionResult, GroupDetail } from "@/modules/groups/types";

export function CreateGroupForm() {
  const [state, formAction] = useActionState<
    GroupActionResult<GroupDetail> | null,
    FormData
  >(createGroupAction, null);

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={formAction} className="space-y-5">
      {state && !state.ok ? (
        <Alert variant="error" title="Could not create group">
          {state.error}
        </Alert>
      ) : null}

      <FormField
        htmlFor="group-name"
        label="Group name"
        required
        hint="2–100 characters, private to members."
        error={fieldErrors?.name}
      >
        <Input
          id="group-name"
          name="name"
          type="text"
          required
          minLength={2}
          maxLength={100}
          placeholder="e.g. Distributed Systems Reading Group"
          hasError={Boolean(fieldErrors?.name)}
        />
      </FormField>

      <FormField
        htmlFor="group-description"
        label="Description"
        hint="Optional focus area or reading schedule."
        error={fieldErrors?.description}
      >
        <Textarea
          id="group-description"
          name="description"
          rows={4}
          maxLength={1000}
          placeholder="Weekly paper reading and collaborative research notes..."
          hasError={Boolean(fieldErrors?.description)}
        />
      </FormField>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <SubmitButton variant="primary" size="md" pendingLabel="Creating group...">
          Create private group
        </SubmitButton>
        <Link
          href="/groups"
          className={buttonClasses({ variant: "secondary", size: "md" })}
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
