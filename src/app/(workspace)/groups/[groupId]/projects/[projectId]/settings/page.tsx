import { redirect } from "next/navigation";
import { PermissionDeniedState } from "@/components/layout/states";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ConfirmActionForm } from "@/components/ui/confirm-action-form";
import { AppError } from "@/lib/errors";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { deleteProjectAction } from "@/modules/projects/actions";
import { getProjectOverview } from "@/modules/projects/service";
import { EditProjectForm } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/_components/edit-project-form";
import { ProjectHeaderNav } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/_components/project-header-nav";

export const dynamic = "force-dynamic";

interface ProjectSettingsPageProps {
  params: Promise<{ groupId: string; projectId: string }>;
}

export default async function ProjectSettingsPage({
  params,
}: ProjectSettingsPageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin");
  }

  const { groupId, projectId } = await params;

  let overview: Awaited<ReturnType<typeof getProjectOverview>> | null = null;
  try {
    overview = await getProjectOverview(projectId, session.userId, groupId);
  } catch (err) {
    if (err instanceof AppError && (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")) {
      return <PermissionDeniedState backHref="/dashboard" />;
    }
    throw err;
  }

  const { project, myRole, paperCount, threadCount } = overview;
  const isAdminOrOwner = myRole === "owner" || myRole === "admin";
  const isCreator = project.createdByUserId === session.userId;
  const isEmpty = paperCount === 0 && threadCount === 0;
  const canDelete = isAdminOrOwner || (isCreator && isEmpty);

  return (
    <div className="space-y-6">
      <ProjectHeaderNav project={project} activeTab="settings" />

      <Card>
        <CardHeader>
          <CardTitle>Project details &amp; status</CardTitle>
          <CardDescription>
            Update title, objectives, and stage.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EditProjectForm project={project} />
        </CardContent>
      </Card>

      <Card className="border-red-200">
        <CardHeader>
          <CardTitle>Delete project</CardTitle>
          <CardDescription>
            Group owners and admins can delete any project. Regular members can
            only delete empty projects they created.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {canDelete ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted">
                Permanently remove &ldquo;{project.title}&rdquo; and its activity
                history from this group.
              </p>
              <ConfirmActionForm
                triggerLabel="Delete project"
                triggerVariant="danger"
                triggerSize="sm"
                title={`Delete "${project.title}"?`}
                description="This permanently deletes the project from the group. This action cannot be undone."
                confirmLabel="Delete project"
                confirmPendingLabel="Deleting..."
                action={deleteProjectAction}
                hiddenFields={{
                  groupId: project.groupId,
                  projectId: project.id,
                }}
              />
            </div>
          ) : (
            <p className="text-sm text-muted">
              {isCreator
                ? "This project already contains papers or discussion threads. Ask a group admin or owner to delete it."
                : "Only the project creator (when empty) or a group admin/owner can delete this project."}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
