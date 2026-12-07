"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { requestPasswordResetAction } from "@/modules/auth/actions";
import type { ActionResult } from "@/modules/auth/types";

export function ForgotPasswordForm() {
  const [state, formAction] = useActionState<ActionResult | null, FormData>(
    requestPasswordResetAction,
    null,
  );

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;
  const emailError = fieldErrors?.email?.[0];

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {state ? (
        state.ok ? (
          <div
            role="status"
            className="rounded-md border border-border bg-canvas px-3.5 py-3 text-sm leading-5 text-ink"
          >
            {state.message ??
              "If an account exists for this email, a password reset link has been sent."}
          </div>
        ) : (
          <div
            role="alert"
            className="rounded-md border border-crimson-border bg-crimson-tint px-3.5 py-3 text-sm leading-5 text-crimson-ink"
          >
            {state.error}
          </div>
        )
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="forgot-email"
          className="text-sm font-medium leading-5 text-ink"
        >
          Email address
          <span className="ml-0.5 text-crimson" aria-hidden="true">
            *
          </span>
        </label>
        <input
          id="forgot-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="student@university.edu"
          required
          aria-invalid={emailError ? true : undefined}
          className={[
            "block h-9 w-full rounded-md border bg-surface px-3 py-1.5 text-sm text-ink placeholder:text-muted/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-0",
            emailError
              ? "border-crimson focus-visible:outline-crimson"
              : "border-border-strong hover:border-muted/70 focus-visible:border-crimson focus-visible:outline-crimson",
          ].join(" ")}
        />
        {emailError ? (
          <p role="alert" className="text-xs font-medium leading-4 text-crimson-ink">
            {emailError}
          </p>
        ) : null}
      </div>

      <SubmitButton pendingLabel="Sending reset link..." className="w-full">
        Send password reset link
      </SubmitButton>
    </form>
  );
}
