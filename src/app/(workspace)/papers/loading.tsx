import {
  FilterBarSkeleton,
  LoadingState,
  PageHeaderSkeleton,
} from "@/components/layout/states";

export default function PaperLibraryLoading() {
  return (
    <div>
      <PageHeaderSkeleton />
      <FilterBarSkeleton fields={4} />
      <LoadingState variant="list" rows={5} label="Loading paper library" />
    </div>
  );
}
