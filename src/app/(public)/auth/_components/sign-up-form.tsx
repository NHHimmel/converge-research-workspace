"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { FormField, Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { signUpAction } from "@/modules/auth/actions";
import type { ActionResult } from "@/modules/auth/types";

export interface SignUpFormProps {
  invite?: string;
}

export function SignUpForm({ invite }: SignUpFormProps) {
  const [state, formAction] = useActionState<ActionResult | null, FormData>(
    signUpAction,
    null,
  );

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {invite ? <input type="hidden" name="invite" value={invite} /> : null}

      {state && !state.ok ? (
        <Alert variant="error">{state.error}</Alert>
      ) : null}

      <FormField
        htmlFor="signup-display-name"
        label="Display name"
        required
        hint="Visible to members of your groups."
        error={fieldErrors?.displayName}
      >
        <Input
          id="signup-display-name"
          name="displayName"
          type="text"
          autoComplete="name"
          maxLength={80}
          placeholder="Ada Lovelace"
          required
          hasError={Boolean(fieldErrors?.displayName?.length)}
        />
      </FormField>

      <FormField
        htmlFor="signup-email"
        label="Email address"
        required
        error={fieldErrors?.email}
      >
        <Input
          id="signup-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="student@university.edu"
          required
          hasError={Boolean(fieldErrors?.email?.length)}
        />
      </FormField>

      <FormField
        htmlFor="signup-password"
        label="Password"
        required
        hint="Use at least 8 characters."
        error={fieldErrors?.password}
      >
        <Input
          id="signup-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
          hasError={Boolean(fieldErrors?.password?.length)}
        />
      </FormField>

      <SubmitButton pendingLabel="Creating account..." className="w-full">
        Create account
      </SubmitButton>
    </form>
  );
}
