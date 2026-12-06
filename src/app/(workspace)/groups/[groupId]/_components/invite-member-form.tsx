"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField, Input, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { createInviteAction } from "@/modules/groups/actions";
import type {
  CreateInvitationResult,
  GroupActionResult,
} from "@/modules/groups/types";

export interface InviteMemberFormProps {
  groupId: string;
}

export function InviteMemberForm({ groupId }: InviteMemberFormProps) {
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [state, formAction] = useActionState<
    GroupActionResult<CreateInvitationResult> | null,
    FormData
  >(createInviteAction, null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;
  const createdToken =
    state && state.ok && state.data ? state.data.rawToken : null;

  const invitePath = createdToken ? `/invitations/${createdToken}` : null;
  const fullInviteUrl =
    invitePath && typeof window !== "undefined"
      ? `${window.location.origin}${invitePath}`
      : invitePath;

  async function handleCopy(url: string, token: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedToken(token);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedToken((current) => (current === token ? null : current));
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      setCopiedToken(null);
    }
  }

  return (
    <div className="space-y-4">
      {state && !state.ok ? (
        <Alert variant="error" title="Could not create invitation">
          {state.error}
        </Alert>
      ) : null}

      {state && state.ok && createdToken && fullInviteUrl ? (
        <Alert variant="success" title="One-time invitation link created">
          <p className="text-xs text-emerald-900">
            Copy this link now. For security, the raw invitation token is hashed on
            the server and will not be shown again.
          </p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="block flex-1 overflow-x-auto rounded border border-emerald-200 bg-surface px-2.5 py-1.5 font-mono text-xs text-ink">
              {fullInviteUrl}
            </code>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleCopy(fullInviteUrl, createdToken)}
            >
              {copiedToken === createdToken ? (
                <>
                  <svg
                    className="h-3.5 w-3.5 text-emerald-700"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path
                      fillRule="evenodd"
                      d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
                      clipRule="evenodd"
                    />
                  </svg>
                  <span>Copied!</span>
                </>
              ) : (
                "Copy link"
              )}
            </Button>
          </div>
        </Alert>
      ) : null}

      <form action={formAction} className="grid gap-4 sm:grid-cols-12 sm:items-end">
        <input type="hidden" name="groupId" value={groupId} />

        <div className="sm:col-span-5">
          <FormField
            htmlFor="invite-email"
            label="Invitee email (optional)"
            hint="Leave blank for an open single-use link."
            error={fieldErrors?.invitedEmail}
          >
            <Input
              id="invite-email"
              name="invitedEmail"
              type="email"
              placeholder="student@university.edu"
              hasError={Boolean(fieldErrors?.invitedEmail)}
            />
          </FormField>
        </div>

        <div className="sm:col-span-3">
          <FormField
            htmlFor="invite-role"
            label="Role"
            hint="Admin or Member."
            error={fieldErrors?.role}
          >
            <Select
              id="invite-role"
              name="role"
              defaultValue="member"
              hasError={Boolean(fieldErrors?.role)}
            >
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </Select>
          </FormField>
        </div>

        <div className="sm:col-span-2">
          <FormField
            htmlFor="invite-expiry"
            label="Expires (days)"
            hint="1 to 30 days."
            error={fieldErrors?.expiresInDays}
          >
            <Input
              id="invite-expiry"
              name="expiresInDays"
              type="number"
              min={1}
              max={30}
              defaultValue={7}
              hasError={Boolean(fieldErrors?.expiresInDays)}
            />
          </FormField>
        </div>

        <div className="sm:col-span-2">
          <SubmitButton
            variant="primary"
            size="md"
            pendingLabel="Creating..."
            className="w-full"
          >
            Invite
          </SubmitButton>
        </div>
      </form>
    </div>
  );
}
