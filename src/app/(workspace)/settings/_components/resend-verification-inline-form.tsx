"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { resendVerificationAction } from "@/modules/auth/actions";
import type { ActionResult } from "@/modules/auth/types";

export interface ResendVerificationInlineFormProps {
  email: string;
}

export function ResendVerificationInlineForm({
  email,
}: ResendVerificationInlineFormProps) {
  const [state, formAction] = useActionState<ActionResult | null, FormData>(
    resendVerificationAction,
    null,
  );

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="email" value={email} />

      {state ? (
        state.ok ? (
          <Alert variant="success">
            {state.message ?? "Verification link sent if eligible."}
          </Alert>
        ) : (
          <Alert variant="error">{state.error}</Alert>
        )
      ) : null}

      <div>
        <SubmitButton
          variant="secondary"
          size="sm"
          pendingLabel="Sending link..."
        >
          Resend verification email
        </SubmitButton>
      </div>
    </form>
  );
}
