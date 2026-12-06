import { LoadingState, PageHeaderSkeleton } from "@/components/layout/states";

export default function PaperDiscussionWorkspaceLoading() {
  return (
    <div>
      <PageHeaderSkeleton withBreadcrumbs withAction />
      <LoadingState
        variant="detail"
        label="Loading paper discussion workspace"
      />
    </div>
  );
}
