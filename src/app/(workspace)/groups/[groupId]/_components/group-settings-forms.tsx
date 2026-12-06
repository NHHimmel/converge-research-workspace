"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { FormField, Input, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  transferOwnershipAction,
  updateGroupAction,
} from "@/modules/groups/actions";
import type {
  GroupActionResult,
  GroupDetail,
  PeerMemberProfile,
} from "@/modules/groups/types";

export interface EditGroupFormProps {
  group: GroupDetail;
}

export function EditGroupForm({ group }: EditGroupFormProps) {
  const [state, formAction] = useActionState<
    GroupActionResult<GroupDetail> | null,
    FormData
  >(updateGroupAction, null);

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="groupId" value={group.id} />

      {state && !state.ok ? (
        <Alert variant="error" title="Could not update group">
          {state.error}
        </Alert>
      ) : null}

      {state && state.ok ? (
        <Alert variant="success">{state.message ?? "Group details updated."}</Alert>
      ) : null}

      <FormField
        htmlFor="edit-group-name"
        label="Group name"
        required
        error={fieldErrors?.name}
      >
        <Input
          id="edit-group-name"
          name="name"
          type="text"
          required
          minLength={2}
          maxLength={100}
          defaultValue={group.name}
          hasError={Boolean(fieldErrors?.name)}
        />
      </FormField>

      <FormField
        htmlFor="edit-group-description"
        label="Description"
        error={fieldErrors?.description}
      >
        <Textarea
          id="edit-group-description"
          name="description"
          rows={3}
          maxLength={1000}
          defaultValue={group.description ?? ""}
          hasError={Boolean(fieldErrors?.description)}
        />
      </FormField>

      <SubmitButton variant="primary" size="sm" pendingLabel="Saving...">
        Save changes
      </SubmitButton>
    </form>
  );
}

export interface TransferOwnershipFormProps {
  groupId: string;
  candidates: PeerMemberProfile[];
}

export function TransferOwnershipForm({
  groupId,
  candidates,
}: TransferOwnershipFormProps) {
  const [state, formAction] = useActionState<
    GroupActionResult<{ newOwnerId: string }> | null,
    FormData
  >(transferOwnershipAction, null);

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  if (candidates.length === 0) {
    return (
      <p className="text-sm text-muted">
        Invite and add at least one other group member before transferring ownership.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="groupId" value={groupId} />

      {state && !state.ok ? (
        <Alert variant="error" title="Ownership transfer failed">
          {state.error}
        </Alert>
      ) : null}

      {state && state.ok ? (
        <Alert variant="success">
          {state.message ?? "Ownership transferred."}
        </Alert>
      ) : null}

      <FormField
        htmlFor="transfer-new-owner"
        label="New group owner"
        required
        hint="Your role will change to Admin once ownership is transferred."
        error={fieldErrors?.newOwnerUserId}
      >
        <Select
          id="transfer-new-owner"
          name="newOwnerUserId"
          defaultValue={candidates[0]?.userId ?? ""}
          hasError={Boolean(fieldErrors?.newOwnerUserId)}
        >
          {candidates.map((member) => (
            <option key={member.userId} value={member.userId}>
              {member.displayName} ({member.role})
            </option>
          ))}
        </Select>
      </FormField>

      <SubmitButton variant="secondary" size="sm" pendingLabel="Transferring...">
        Transfer ownership
      </SubmitButton>
    </form>
  );
}
