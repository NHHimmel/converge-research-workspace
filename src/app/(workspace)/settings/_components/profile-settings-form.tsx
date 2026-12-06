"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { FormField, Input, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { updateProfileAction } from "@/modules/auth/actions";
import type { ActionResult, UserProfile } from "@/modules/auth/types";

export interface ProfileSettingsFormProps {
  initialProfile: UserProfile | null;
  fallbackDisplayName: string;
}

export function ProfileSettingsForm({
  initialProfile,
  fallbackDisplayName,
}: ProfileSettingsFormProps) {
  const [state, formAction] = useActionState<
    ActionResult<UserProfile> | null,
    FormData
  >(updateProfileAction, null);

  const activeProfile = state && state.ok && state.data ? state.data : initialProfile;
  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {state ? (
        state.ok ? (
          <Alert variant="success">
            {state.message ?? "Profile updated."}
          </Alert>
        ) : (
          <Alert variant="error">{state.error}</Alert>
        )
      ) : null}

      <FormField
        htmlFor="settings-display-name"
        label="Display name"
        required
        error={fieldErrors?.displayName}
      >
        <Input
          id="settings-display-name"
          name="displayName"
          type="text"
          defaultValue={activeProfile?.displayName || fallbackDisplayName}
          maxLength={80}
          required
          hasError={Boolean(fieldErrors?.displayName?.length)}
        />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          htmlFor="settings-institution"
          label="Institution"
          error={fieldErrors?.institution}
        >
          <Input
            id="settings-institution"
            name="institution"
            type="text"
            defaultValue={activeProfile?.institution ?? ""}
            maxLength={120}
            placeholder="University or lab"
            hasError={Boolean(fieldErrors?.institution?.length)}
          />
        </FormField>

        <FormField
          htmlFor="settings-academic-level"
          label="Academic level"
          error={fieldErrors?.academicLevel}
        >
          <Input
            id="settings-academic-level"
            name="academicLevel"
            type="text"
            defaultValue={activeProfile?.academicLevel ?? ""}
            maxLength={80}
            placeholder="e.g. Undergraduate, MSc, PhD"
            hasError={Boolean(fieldErrors?.academicLevel?.length)}
          />
        </FormField>
      </div>

      <FormField
        htmlFor="settings-short-bio"
        label="Short bio"
        hint="Up to 300 characters."
        error={fieldErrors?.shortBio}
      >
        <Textarea
          id="settings-short-bio"
          name="shortBio"
          rows={3}
          defaultValue={activeProfile?.shortBio ?? ""}
          maxLength={300}
          placeholder="Research focus or reading interests..."
          hasError={Boolean(fieldErrors?.shortBio?.length)}
        />
      </FormField>

      <FormField
        htmlFor="settings-research-interests"
        label="Research interests"
        hint="Comma-separated topics (max 10)."
        error={fieldErrors?.researchInterests}
      >
        <Input
          id="settings-research-interests"
          name="researchInterests"
          type="text"
          defaultValue={activeProfile?.researchInterests.join(", ") ?? ""}
          placeholder="Machine Learning, Formal Verification, Systems"
          hasError={Boolean(fieldErrors?.researchInterests?.length)}
        />
      </FormField>

      <FormField
        htmlFor="settings-avatar-url"
        label="Avatar URL"
        hint="Optional https:// image link."
        error={fieldErrors?.avatarUrl}
      >
        <Input
          id="settings-avatar-url"
          name="avatarUrl"
          type="url"
          defaultValue={activeProfile?.avatarUrl ?? ""}
          placeholder="https://example.com/avatar.png"
          hasError={Boolean(fieldErrors?.avatarUrl?.length)}
        />
      </FormField>

      <div className="flex justify-end pt-2">
        <SubmitButton pendingLabel="Saving changes...">
          Save profile
        </SubmitButton>
      </div>
    </form>
  );
}
