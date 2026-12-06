"use client";

import { useActionState } from "react";
import { Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { updateMemberRoleAction } from "@/modules/groups/actions";
import type { GroupActionResult } from "@/modules/groups/types";

export interface MemberRoleFormProps {
  groupId: string;
  targetUserId: string;
  currentRole: "admin" | "member";
  memberName: string;
}

export function MemberRoleForm({
  groupId,
  targetUserId,
  currentRole,
  memberName,
}: MemberRoleFormProps) {
  const [state, formAction] = useActionState<
    GroupActionResult<{ userId: string; role: "admin" | "member" }> | null,
    FormData
  >(updateMemberRoleAction, null);

  const displayRole =
    state && state.ok && state.data ? state.data.role : currentRole;

  return (
    <div className="flex flex-col items-end gap-1">
      <form action={formAction} className="flex items-center gap-2">
        <input type="hidden" name="groupId" value={groupId} />
        <input type="hidden" name="targetUserId" value={targetUserId} />
        <Select
          name="role"
          aria-label={`Role for ${memberName}`}
          defaultValue={displayRole}
          className="h-8 w-28 text-xs"
        >
          <option value="member">Member</option>
          <option value="admin">Admin</option>
        </Select>
        <SubmitButton variant="secondary" size="sm" pendingLabel="Saving...">
          Save
        </SubmitButton>
      </form>
      {state && !state.ok ? (
        <p role="alert" className="text-xs text-red-700">
          {state.error}
        </p>
      ) : null}
    </div>
  );
}
