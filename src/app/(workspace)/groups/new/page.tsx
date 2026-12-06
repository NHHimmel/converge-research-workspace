import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { CreateGroupForm } from "@/app/(workspace)/groups/new/_components/create-group-form";

export const dynamic = "force-dynamic";

export default async function NewGroupPage() {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin?next=%2Fgroups%2Fnew");
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="New Research Group"
        description="Private by default — only invited members can join."
        breadcrumbs={[
          { label: "Groups", href: "/groups" },
          { label: "New Group" },
        ]}
      />

      <Card>
        <CardHeader>
          <CardTitle>Group details</CardTitle>
          <CardDescription>
            You will start as Owner and can invite teammates next.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CreateGroupForm />
        </CardContent>
      </Card>
    </div>
  );
}
