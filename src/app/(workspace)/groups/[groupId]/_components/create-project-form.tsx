"use client";

import { useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField, Input, Select, Textarea } from "@/components/ui/field";
import { PlusIcon } from "@/components/ui/icons";
import { SubmitButton } from "@/components/ui/submit-button";
import { createProjectAction } from "@/modules/projects/actions";
import type { ProjectActionResult, ProjectDetail } from "@/modules/projects/types";

export interface CreateProjectFormProps {
  groupId: string;
}

export function CreateProjectForm({ groupId }: CreateProjectFormProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [state, formAction] = useActionState<
    ProjectActionResult<ProjectDetail> | null,
    FormData
  >(createProjectAction, null);

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  if (!isOpen) {
    return (
      <Button
        type="button"
        variant="primary"
        size="sm"
        onClick={() => setIsOpen(true)}
      >
        <PlusIcon className="h-3.5 w-3.5" />
        <span>New Project</span>
      </Button>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-ink">
          Create research project
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setIsOpen(false)}
        >
          Close
        </Button>
      </div>

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="groupId" value={groupId} />

        {state && !state.ok ? (
          <Alert variant="error" title="Could not create project">
            {state.error}
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            htmlFor="new-project-title"
            label="Project title"
            required
            error={fieldErrors?.title}
          >
            <Input
              id="new-project-title"
              name="title"
              type="text"
              required
              minLength={2}
              maxLength={160}
              placeholder="e.g. KV Cache Eviction Policies"
              hasError={Boolean(fieldErrors?.title)}
            />
          </FormField>

          <FormField
            htmlFor="new-project-status"
            label="Initial status"
            error={fieldErrors?.status}
          >
            <Select
              id="new-project-status"
              name="status"
              defaultValue="exploring"
              hasError={Boolean(fieldErrors?.status)}
            >
              <option value="exploring">Exploring</option>
              <option value="literature_review">Literature Review</option>
              <option value="research_planning">Research Planning</option>
              <option value="experimentation">Experimentation</option>
              <option value="completed">Completed</option>
            </Select>
          </FormField>
        </div>

        <FormField
          htmlFor="new-project-description"
          label="Description"
          hint="Short scope summary (optional)."
          error={fieldErrors?.description}
        >
          <Textarea
            id="new-project-description"
            name="description"
            rows={2}
            maxLength={2000}
            placeholder="Brief scope of this research initiative..."
            hasError={Boolean(fieldErrors?.description)}
          />
        </FormField>

        <FormField
          htmlFor="new-project-objectives"
          label="Research objectives"
          hint="Guiding questions for discussions (optional)."
          error={fieldErrors?.researchObjectives}
        >
          <Textarea
            id="new-project-objectives"
            name="researchObjectives"
            rows={3}
            maxLength={4000}
            placeholder="- Compare eviction strategies under 32k context..."
            hasError={Boolean(fieldErrors?.researchObjectives)}
          />
        </FormField>

        <div className="flex flex-wrap items-center gap-2">
          <SubmitButton
            variant="primary"
            size="sm"
            pendingLabel="Creating..."
          >
            Create project
          </SubmitButton>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setIsOpen(false)}
          >
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
