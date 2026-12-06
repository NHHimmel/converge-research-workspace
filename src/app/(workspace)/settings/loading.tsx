import { LoadingState, PageHeaderSkeleton } from "@/components/layout/states";

export default function SettingsLoading() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeaderSkeleton withAction={false} />
      <LoadingState variant="form" label="Loading settings" />
    </div>
  );
}
