import {
  LoadingState,
  PageHeaderSkeleton,
  TabsSkeleton,
} from "@/components/layout/states";

export default function ProjectMembersLoading() {
  return (
    <div>
      <PageHeaderSkeleton withBreadcrumbs withAction={false} />
      <TabsSkeleton count={5} />
      <LoadingState variant="list" rows={4} label="Loading project members" />
    </div>
  );
}
