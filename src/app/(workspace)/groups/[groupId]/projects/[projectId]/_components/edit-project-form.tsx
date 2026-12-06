"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { FormField, Input, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { updateProjectAction } from "@/modules/projects/actions";
import type {
  ProjectActionResult,
  ProjectDetail,
} from "@/modules/projects/types";

export interface EditProjectFormProps {
  project: ProjectDetail;
}

export function EditProjectForm({ project }: EditProjectFormProps) {
  const [state, formAction] = useActionState<
    ProjectActionResult<ProjectDetail> | null,
    FormData
  >(updateProjectAction, null);

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="groupId" value={project.groupId} />
      <input type="hidden" name="projectId" value={project.id} />

      {state && !state.ok ? (
        <Alert variant="error" title="Could not update project">
          {state.error}
        </Alert>
      ) : null}

      {state && state.ok ? (
        <Alert variant="success">{state.message ?? "Project updated."}</Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          htmlFor="edit-project-title"
          label="Project title"
          required
          error={fieldErrors?.title}
        >
          <Input
            id="edit-project-title"
            name="title"
            type="text"
            required
            minLength={2}
            maxLength={160}
            defaultValue={project.title}
            hasError={Boolean(fieldErrors?.title)}
          />
        </FormField>

        <FormField
          htmlFor="edit-project-status"
          label="Status"
          required
          error={fieldErrors?.status}
        >
          <Select
            id="edit-project-status"
            name="status"
            defaultValue={project.status}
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
        htmlFor="edit-project-description"
        label="Description"
        error={fieldErrors?.description}
      >
        <Textarea
          id="edit-project-description"
          name="description"
          rows={3}
          maxLength={2000}
          defaultValue={project.description ?? ""}
          hasError={Boolean(fieldErrors?.description)}
        />
      </FormField>

      <FormField
        htmlFor="edit-project-objectives"
        label="Research objectives & questions"
        error={fieldErrors?.researchObjectives}
      >
        <Textarea
          id="edit-project-objectives"
          name="researchObjectives"
          rows={4}
          maxLength={4000}
          defaultValue={project.researchObjectives ?? ""}
          hasError={Boolean(fieldErrors?.researchObjectives)}
        />
      </FormField>

      <SubmitButton variant="primary" size="sm" pendingLabel="Saving...">
        Save project changes
      </SubmitButton>
    </form>
  );
}
