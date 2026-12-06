import { PermissionDeniedState } from "@/components/layout/states";

export default function WorkspaceNotFound() {
  return (
    <div className="py-6">
      <PermissionDeniedState
        backHref="/dashboard"
        backLabel="Back to Dashboard"
      />
    </div>
  );
}
