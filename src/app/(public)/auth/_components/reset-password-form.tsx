"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { updatePasswordAction } from "@/modules/auth/actions";
import type { ActionResult } from "@/modules/auth/types";

const INPUT_BASE =
  "block h-9 w-full rounded-md border bg-surface px-3 py-1.5 text-sm text-ink placeholder:text-muted/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-0";

function inputClasses(hasError: boolean): string {
  return [
    INPUT_BASE,
    hasError
      ? "border-crimson focus-visible:outline-crimson"
      : "border-border-strong hover:border-muted/70 focus-visible:border-crimson focus-visible:outline-crimson",
  ].join(" ");
}

export function ResetPasswordForm() {
  const [state, formAction] = useActionState<ActionResult | null, FormData>(
    updatePasswordAction,
    null,
  );

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;
  const passwordError = fieldErrors?.password?.[0];
  const confirmError = fieldErrors?.confirmPassword?.[0];

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {state && !state.ok ? (
        <div
          role="alert"
          className="rounded-md border border-crimson-border bg-crimson-tint px-3.5 py-3 text-sm leading-5 text-crimson-ink"
        >
          {state.error}
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="reset-password"
          className="text-sm font-medium leading-5 text-ink"
        >
          New password
          <span className="ml-0.5 text-crimson" aria-hidden="true">
            *
          </span>
        </label>
        <input
          id="reset-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
          aria-invalid={passwordError ? true : undefined}
          className={inputClasses(Boolean(passwordError))}
        />
        <p className="text-xs leading-4 text-muted">
          Use at least 8 characters.
        </p>
        {passwordError ? (
          <p role="alert" className="text-xs font-medium leading-4 text-crimson-ink">
            {passwordError}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="reset-confirm-password"
          className="text-sm font-medium leading-5 text-ink"
        >
          Confirm new password
          <span className="ml-0.5 text-crimson" aria-hidden="true">
            *
          </span>
        </label>
        <input
          id="reset-confirm-password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
          aria-invalid={confirmError ? true : undefined}
          className={inputClasses(Boolean(confirmError))}
        />
        {confirmError ? (
          <p role="alert" className="text-xs font-medium leading-4 text-crimson-ink">
            {confirmError}
          </p>
        ) : null}
      </div>

      <SubmitButton pendingLabel="Updating password..." className="w-full">
        Update password
      </SubmitButton>
    </form>
  );
}
