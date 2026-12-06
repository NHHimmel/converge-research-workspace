"use client";

import { ErrorState } from "@/components/layout/states";
import { Button } from "@/components/ui/button";

export default function WorkspaceError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="py-6">
      <ErrorState
        title="Unable to load workspace page"
        description="An unexpected error occurred while loading this view. You can try loading it again."
        retryAction={
          <Button variant="secondary" size="sm" onClick={reset}>
            Try again
          </Button>
        }
      />
    </div>
  );
}
