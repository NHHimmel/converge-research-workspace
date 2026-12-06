"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { FormField, Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { requestPasswordResetAction } from "@/modules/auth/actions";
import type { ActionResult } from "@/modules/auth/types";

export function ForgotPasswordForm() {
  const [state, formAction] = useActionState<ActionResult | null, FormData>(
    requestPasswordResetAction,
    null,
  );

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {state ? (
        state.ok ? (
          <Alert variant="success">
            {state.message ??
              "If an account exists for that email, a password reset link has been sent."}
          </Alert>
        ) : (
          <Alert variant="error">{state.error}</Alert>
        )
      ) : null}

      <FormField
        htmlFor="forgot-email"
        label="Email address"
        required
        error={fieldErrors?.email}
      >
        <Input
          id="forgot-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="student@university.edu"
          required
          hasError={Boolean(fieldErrors?.email?.length)}
        />
      </FormField>

      <SubmitButton pendingLabel="Sending reset link..." className="w-full">
        Send password reset link
      </SubmitButton>
    </form>
  );
}
