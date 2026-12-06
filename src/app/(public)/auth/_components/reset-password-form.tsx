"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { FormField, Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { resetPasswordAction } from "@/modules/auth/actions";
import type { ActionResult } from "@/modules/auth/types";

export function ResetPasswordForm() {
  const [state, formAction] = useActionState<ActionResult | null, FormData>(
    resetPasswordAction,
    null,
  );

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {state && !state.ok ? (
        <Alert variant="error">{state.error}</Alert>
      ) : null}

      <FormField
        htmlFor="reset-password"
        label="New password"
        required
        hint="Use at least 8 characters."
        error={fieldErrors?.password}
      >
        <Input
          id="reset-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
          hasError={Boolean(fieldErrors?.password?.length)}
        />
      </FormField>

      <FormField
        htmlFor="reset-confirm-password"
        label="Confirm new password"
        required
        error={fieldErrors?.confirmPassword}
      >
        <Input
          id="reset-confirm-password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
          hasError={Boolean(fieldErrors?.confirmPassword?.length)}
        />
      </FormField>

      <SubmitButton pendingLabel="Updating password..." className="w-full">
        Update password
      </SubmitButton>
    </form>
  );
}
