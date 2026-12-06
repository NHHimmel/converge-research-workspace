"use client";

import { useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { FormField, Input, Textarea } from "@/components/ui/field";
import { ChevronRightIcon } from "@/components/ui/icons";
import { SubmitButton } from "@/components/ui/submit-button";
import { completeOnboardingAction } from "@/modules/auth/actions";
import type { ActionResult, UserProfile } from "@/modules/auth/types";

export interface OnboardingFormProps {
  initialProfile: UserProfile | null;
  fallbackDisplayName: string;
  invite?: string;
  nextPath?: string;
}

export function OnboardingForm({
  initialProfile,
  fallbackDisplayName,
  invite,
  nextPath,
}: OnboardingFormProps) {
  const [displayName, setDisplayName] = useState(
    initialProfile?.displayName?.trim() || fallbackDisplayName,
  );
  const [state, formAction] = useActionState<ActionResult | null, FormData>(
    completeOnboardingAction,
    null,
  );
  const [skipState, skipAction] = useActionState<ActionResult | null, FormData>(
    completeOnboardingAction,
    null,
  );

  const activeError =
    state && !state.ok
      ? state
      : skipState && !skipState.ok
        ? skipState
        : null;
  const fieldErrors = activeError?.fieldErrors;

  return (
    <div className="flex flex-col gap-4">
      <form action={formAction} className="flex flex-col gap-4" noValidate>
        {invite ? <input type="hidden" name="invite" value={invite} /> : null}
        {nextPath ? <input type="hidden" name="next" value={nextPath} /> : null}

        {activeError ? (
          <Alert variant="error">{activeError.error}</Alert>
        ) : null}

        <FormField
          htmlFor="onboarding-display-name"
          label="Display name"
          required
          hint="Visible to members of your groups."
          error={fieldErrors?.displayName}
        >
          <Input
            id="onboarding-display-name"
            name="displayName"
            type="text"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            maxLength={80}
            placeholder="Ada Lovelace"
            required
            hasError={Boolean(fieldErrors?.displayName?.length)}
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            htmlFor="onboarding-institution"
            label="Institution (optional)"
            error={fieldErrors?.institution}
          >
            <Input
              id="onboarding-institution"
              name="institution"
              type="text"
              defaultValue={initialProfile?.institution ?? ""}
              maxLength={120}
              placeholder="University or lab"
              hasError={Boolean(fieldErrors?.institution?.length)}
            />
          </FormField>

          <FormField
            htmlFor="onboarding-academic-level"
            label="Academic level (optional)"
            error={fieldErrors?.academicLevel}
          >
            <Input
              id="onboarding-academic-level"
              name="academicLevel"
              type="text"
              defaultValue={initialProfile?.academicLevel ?? ""}
              maxLength={80}
              placeholder="e.g. Undergraduate, MSc, PhD"
              hasError={Boolean(fieldErrors?.academicLevel?.length)}
            />
          </FormField>
        </div>

        <FormField
          htmlFor="onboarding-short-bio"
          label="Short bio (optional)"
          hint="Up to 300 characters."
          error={fieldErrors?.shortBio}
        >
          <Textarea
            id="onboarding-short-bio"
            name="shortBio"
            rows={3}
            defaultValue={initialProfile?.shortBio ?? ""}
            maxLength={300}
            placeholder="Research focus, coursework, or reading interests..."
            hasError={Boolean(fieldErrors?.shortBio?.length)}
          />
        </FormField>

        <FormField
          htmlFor="onboarding-research-interests"
          label="Research interests (optional)"
          hint="Comma-separated topics (max 10)."
          error={fieldErrors?.researchInterests}
        >
          <Input
            id="onboarding-research-interests"
            name="researchInterests"
            type="text"
            defaultValue={initialProfile?.researchInterests.join(", ") ?? ""}
            placeholder="Machine Learning, Formal Verification, Systems"
            hasError={Boolean(fieldErrors?.researchInterests?.length)}
          />
        </FormField>

        <FormField
          htmlFor="onboarding-avatar-url"
          label="Avatar URL (optional)"
          hint="Optional https:// image link."
          error={fieldErrors?.avatarUrl}
        >
          <Input
            id="onboarding-avatar-url"
            name="avatarUrl"
            type="url"
            defaultValue={initialProfile?.avatarUrl ?? ""}
            placeholder="https://example.com/avatar.png"
            hasError={Boolean(fieldErrors?.avatarUrl?.length)}
          />
        </FormField>

        <div className="pt-2">
          <SubmitButton pendingLabel="Saving profile..." className="w-full">
            Save & continue
          </SubmitButton>
        </div>
      </form>

      <form
        action={skipAction}
        className="flex justify-center border-t border-border pt-3"
      >
        <input type="hidden" name="displayName" value={displayName} />
        {invite ? <input type="hidden" name="invite" value={invite} /> : null}
        {nextPath ? <input type="hidden" name="next" value={nextPath} /> : null}
        <SubmitButton variant="ghost" size="sm" pendingLabel="Continuing...">
          <span>Skip for now</span>
          <ChevronRightIcon className="h-3.5 w-3.5" />
        </SubmitButton>
      </form>
    </div>
  );
}
