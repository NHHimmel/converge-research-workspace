import {
  FilterBarSkeleton,
  LoadingState,
  PageHeaderSkeleton,
  TabsSkeleton,
} from "@/components/layout/states";

export default function ProjectDiscussionsLoading() {
  return (
    <div>
      <PageHeaderSkeleton withBreadcrumbs withAction={false} />
      <TabsSkeleton count={5} />
      <FilterBarSkeleton fields={2} />
      <LoadingState
        variant="list"
        rows={4}
        label="Loading project discussions"
      />
    </div>
  );
}
