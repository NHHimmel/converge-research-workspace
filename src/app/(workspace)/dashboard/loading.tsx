import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/layout/states";

export default function DashboardLoading() {
  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Your groups, active projects, and latest activity."
      />
      <LoadingState variant="detail" label="Loading dashboard" />
    </div>
  );
}
