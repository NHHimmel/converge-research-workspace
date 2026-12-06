"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { FormField, Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { resendVerificationAction } from "@/modules/auth/actions";
import type { ActionResult } from "@/modules/auth/types";

export interface ResendVerificationFormProps {
  defaultEmail?: string;
  invite?: string;
}

export function ResendVerificationForm({
  defaultEmail = "",
  invite,
}: ResendVerificationFormProps) {
  const [state, formAction] = useActionState<ActionResult | null, FormData>(
    resendVerificationAction,
    null,
  );

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {invite ? <input type="hidden" name="invite" value={invite} /> : null}

      {state ? (
        state.ok ? (
          <Alert variant="success">
            {state.message ?? "Verification email sent if eligible."}
          </Alert>
        ) : (
          <Alert variant="error">{state.error}</Alert>
        )
      ) : null}

      <FormField
        htmlFor="verify-email-address"
        label="Email address"
        required
        error={fieldErrors?.email}
      >
        <Input
          id="verify-email-address"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={defaultEmail}
          placeholder="student@university.edu"
          required
          hasError={Boolean(fieldErrors?.email?.length)}
        />
      </FormField>

      <SubmitButton
        variant="secondary"
        pendingLabel="Sending link..."
        className="w-full"
      >
        Resend verification email
      </SubmitButton>
    </form>
  );
}
