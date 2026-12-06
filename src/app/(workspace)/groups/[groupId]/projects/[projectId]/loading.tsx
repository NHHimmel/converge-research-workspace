import {
  LoadingState,
  PageHeaderSkeleton,
  TabsSkeleton,
} from "@/components/layout/states";

export default function ProjectOverviewLoading() {
  return (
    <div>
      <PageHeaderSkeleton withBreadcrumbs withAction={false} />
      <TabsSkeleton count={5} />
      <LoadingState variant="detail" label="Loading project workspace" />
    </div>
  );
}
