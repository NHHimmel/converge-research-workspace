import {
  LoadingState,
  PageHeaderSkeleton,
  TabsSkeleton,
} from "@/components/layout/states";

export default function GroupWorkspaceLoading() {
  return (
    <div>
      <PageHeaderSkeleton withBreadcrumbs withAction={false} />
      <TabsSkeleton count={4} />
      <LoadingState variant="cards" rows={4} label="Loading group workspace" />
    </div>
  );
}
