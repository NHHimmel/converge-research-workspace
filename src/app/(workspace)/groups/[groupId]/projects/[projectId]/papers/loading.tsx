import {
  FilterBarSkeleton,
  LoadingState,
  PageHeaderSkeleton,
  TabsSkeleton,
} from "@/components/layout/states";

export default function ProjectPapersLoading() {
  return (
    <div>
      <PageHeaderSkeleton withBreadcrumbs withAction={false} />
      <TabsSkeleton count={5} />
      <FilterBarSkeleton fields={3} />
      <LoadingState variant="list" rows={4} label="Loading project papers" />
    </div>
  );
}
