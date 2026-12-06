import {
  FilterBarSkeleton,
  LoadingState,
  PageHeaderSkeleton,
} from "@/components/layout/states";

export default function SavedLoading() {
  return (
    <div>
      <PageHeaderSkeleton />
      <FilterBarSkeleton fields={2} />
      <LoadingState variant="list" rows={4} label="Loading saved items" />
    </div>
  );
}
