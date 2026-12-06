import {
  LoadingState,
  PageHeaderSkeleton,
  TabsSkeleton,
} from "@/components/layout/states";

export default function ProjectSettingsLoading() {
  return (
    <div>
      <PageHeaderSkeleton withBreadcrumbs withAction={false} />
      <TabsSkeleton count={5} />
      <LoadingState variant="form" label="Loading project settings" />
    </div>
  );
}
