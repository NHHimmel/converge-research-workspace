"use client";

import { useActionState } from "react";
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
          <div
            role="status"
            className="rounded-md border border-border bg-canvas px-3.5 py-2.5 text-sm leading-5 text-ink"
          >
            {state.message ??
              "If an unverified account exists for this email, a new verification link has been sent."}
          </div>
        ) : (
          <div
            role="alert"
            className="rounded-md border border-crimson-border bg-crimson-tint px-3.5 py-2.5 text-sm leading-5 text-crimson-ink"
          >
            {state.error}
          </div>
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
