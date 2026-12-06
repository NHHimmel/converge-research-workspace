import {
  FilterBarSkeleton,
  LoadingState,
  PageHeaderSkeleton,
} from "@/components/layout/states";

export default function MyProjectsLoading() {
  return (
    <div>
      <PageHeaderSkeleton />
      <FilterBarSkeleton fields={2} />
      <LoadingState variant="cards" rows={6} label="Loading projects" />
    </div>
  );
}
