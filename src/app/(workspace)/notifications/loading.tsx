import { LoadingState, PageHeaderSkeleton } from "@/components/layout/states";

export default function NotificationsLoading() {
  return (
    <div>
      <PageHeaderSkeleton />
      <LoadingState variant="list" rows={5} label="Loading notifications" />
    </div>
  );
}
