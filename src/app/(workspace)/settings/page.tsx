import Link from "next/link";
import { redirect } from "next/navigation";
import { AvatarInitials } from "@/components/layout/avatar-initials";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  getCurrentUserProfile,
  getOptionalSessionUser,
} from "@/modules/auth/service";
import { ProfileSettingsForm } from "@/app/(workspace)/settings/_components/profile-settings-form";
import { ResendVerificationInlineForm } from "@/app/(workspace)/settings/_components/resend-verification-inline-form";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin");
  }

  const profile = await getCurrentUserProfile(session.userId);
  const email = profile?.email ?? session.email ?? "";
  const isVerified = Boolean(
    profile?.emailVerifiedAt || session.emailVerifiedAt,
  );
  const displayName =
    profile?.displayName?.trim() || email.split("@")[0] || "Researcher";

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Settings"
        description="Manage your researcher profile and account security."
      />

      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-3">
              <AvatarInitials
                displayName={displayName}
                avatarUrl={profile?.avatarUrl}
                size="md"
              />
              <div className="min-w-0">
                <CardTitle>Academic profile</CardTitle>
                <CardDescription>
                  Visible to members of your research groups.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <ProfileSettingsForm
              initialProfile={profile}
              fallbackDisplayName={displayName}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Account &amp; security</CardTitle>
            <CardDescription>
              Your email stays private to you.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="flex flex-col gap-2 rounded-md border border-border bg-canvas p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-medium tracking-wide text-muted uppercase">
                  Email address
                </p>
                <p className="mt-0.5 truncate text-sm font-medium text-ink">
                  {email || "No email on record"}
                </p>
              </div>
              <Badge variant={isVerified ? "success" : "warning"} dot>
                {isVerified ? "Verified" : "Unverified"}
              </Badge>
            </div>

            {!isVerified && email ? (
              <div className="flex flex-col gap-3">
                <Alert variant="warning">
                  Email verification is required before accepting group
                  invitations.
                </Alert>
                <ResendVerificationInlineForm email={email} />
              </div>
            ) : null}

            <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-ink">Password</p>
                <p className="text-xs text-muted">
                  Request a secure password reset link via your account email.
                </p>
              </div>
              <Link
                href="/auth/forgot-password"
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                Reset password
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
