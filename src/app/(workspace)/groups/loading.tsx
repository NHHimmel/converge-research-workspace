import { LoadingState, PageHeaderSkeleton } from "@/components/layout/states";

export default function GroupsLoading() {
  return (
    <div>
      <PageHeaderSkeleton />
      <LoadingState variant="cards" rows={6} label="Loading research groups" />
    </div>
  );
}
