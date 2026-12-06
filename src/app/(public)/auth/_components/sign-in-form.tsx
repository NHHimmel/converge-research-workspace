"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { FormField, Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { signInAction } from "@/modules/auth/actions";
import type { ActionResult } from "@/modules/auth/types";

export interface SignInFormProps {
  defaultEmail?: string;
  invite?: string;
  nextPath?: string;
}

export function SignInForm({
  defaultEmail = "",
  invite,
  nextPath,
}: SignInFormProps) {
  const [state, formAction] = useActionState<ActionResult | null, FormData>(
    signInAction,
    null,
  );

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  const verifyParams = new URLSearchParams();
  if (defaultEmail) {
    verifyParams.set("email", defaultEmail);
  }
  if (invite) {
    verifyParams.set("invite", invite);
  }
  const verifyHref = verifyParams.toString()
    ? `/auth/verify-email?${verifyParams.toString()}`
    : "/auth/verify-email";

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {invite ? <input type="hidden" name="invite" value={invite} /> : null}
      {nextPath ? <input type="hidden" name="next" value={nextPath} /> : null}

      {state && !state.ok ? (
        <Alert variant="error">
          <p>{state.error}</p>
          {state.code === "FORBIDDEN" ? (
            <p className="mt-1.5">
              <Link
                href={verifyHref}
                className="font-medium underline hover:no-underline"
              >
                Resend verification email
              </Link>
            </p>
          ) : null}
        </Alert>
      ) : null}

      <FormField
        htmlFor="signin-email"
        label="Email address"
        required
        error={fieldErrors?.email}
      >
        <Input
          id="signin-email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={defaultEmail}
          placeholder="student@university.edu"
          required
          hasError={Boolean(fieldErrors?.email?.length)}
        />
      </FormField>

      <FormField
        htmlFor="signin-password"
        label="Password"
        required
        error={fieldErrors?.password}
      >
        <Input
          id="signin-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          hasError={Boolean(fieldErrors?.password?.length)}
        />
      </FormField>

      <div className="flex items-center justify-end">
        <Link
          href="/auth/forgot-password"
          className="text-xs font-medium text-crimson hover:text-crimson-hover hover:underline"
        >
          Forgot password?
        </Link>
      </div>

      <SubmitButton pendingLabel="Signing in..." className="w-full">
        Sign in
      </SubmitButton>
    </form>
  );
}
