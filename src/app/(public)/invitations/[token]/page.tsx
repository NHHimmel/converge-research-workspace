import Link from "next/link";
import { BrandMark } from "@/components/layout/brand-mark";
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
import { AppError } from "@/lib/errors";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { previewInvitationByToken } from "@/modules/groups/service";
import type { InvitationPreview } from "@/modules/groups/types";
import { InviteResponseButtons } from "@/app/(public)/invitations/[token]/_components/invite-response-buttons";

export const dynamic = "force-dynamic";

interface InvitationPageProps {
  params: Promise<{ token: string }>;
}

function formatDateLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function statusMessage(preview: InvitationPreview): {
  title: string;
  body: string;
} | null {
  if (preview.status === "revoked") {
    return {
      title: "Invitation revoked",
      body: "This invitation was revoked by a group administrator and can no longer be used.",
    };
  }
  if (preview.status === "accepted") {
    return {
      title: "Invitation already used",
      body: "This single-use invitation has already been accepted.",
    };
  }
  if (preview.status === "declined") {
    return {
      title: "Invitation declined",
      body: "This invitation has already been declined.",
    };
  }
  if (preview.isExpired || preview.status === "expired") {
    return {
      title: "Invitation expired",
      body: "This invitation link has expired. Ask a group owner or admin for a new invitation.",
    };
  }
  return null;
}

export default async function InvitationLandingPage({
  params,
}: InvitationPageProps) {
  const { token } = await params;

  let preview: InvitationPreview | null = null;
  let previewFailed = false;

  try {
    preview = await previewInvitationByToken(token);
  } catch (err) {
    if (err instanceof AppError && (err.code === "NOT_FOUND" || err.code === "VALIDATION_ERROR")) {
      preview = null;
    } else {
      previewFailed = true;
    }
  }

  const session = await getOptionalSessionUser().catch(() => null);
  const encodedInvite = encodeURIComponent(token);

  return (
    <div className="min-h-screen bg-canvas px-4 py-10 sm:px-6">
      <div className="mx-auto max-w-lg">
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/"
            className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
          >
            <BrandMark size="sm" />
          </Link>
          {session ? (
            <Link
              href="/dashboard"
              className={buttonClasses({ variant: "secondary", size: "sm" })}
            >
              Dashboard
            </Link>
          ) : null}
        </div>

        {previewFailed ? (
          <Card>
            <CardHeader>
              <CardTitle as="h1" className="font-serif text-xl">
                Unable to load invitation
              </CardTitle>
              <CardDescription>
                We could not verify this invitation right now. Please try again shortly.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link
                href="/"
                className={buttonClasses({ variant: "secondary", size: "md" })}
              >
                Back to home
              </Link>
            </CardContent>
          </Card>
        ) : !preview ? (
          <Card>
            <CardHeader>
              <CardTitle as="h1" className="font-serif text-xl">
                Invitation not found
              </CardTitle>
              <CardDescription>
                This invitation link is invalid or no longer exists. Ask a group owner or
                administrator to send you a fresh link.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link
                href={session ? "/dashboard" : "/auth/signin"}
                className={buttonClasses({ variant: "secondary", size: "md" })}
              >
                {session ? "Go to Dashboard" : "Sign in"}
              </Link>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="neutral">Private Research Group</Badge>
                <Badge variant={preview.role === "admin" ? "accent" : "neutral"}>
                  {preview.role === "admin" ? "Admin" : "Member"}
                </Badge>
              </div>
              <CardTitle as="h1" className="mt-2 font-serif text-xl">
                Join {preview.groupName}
              </CardTitle>
              <CardDescription>
                Invited by <span className="font-medium text-ink">{preview.inviterDisplayName}</span>{" "}
                &middot; Expires{" "}
                <span className="tabular-nums">{formatDateLabel(preview.expiresAt)}</span>
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-5">
              {(() => {
                const inactive = statusMessage(preview);
                if (inactive) {
                  return (
                    <div className="space-y-4">
                      <Alert variant="warning" title={inactive.title}>
                        {inactive.body}
                      </Alert>
                      <Link
                        href={session ? "/dashboard" : "/"}
                        className={buttonClasses({ variant: "secondary", size: "md" })}
                      >
                        {session ? "Go to Dashboard" : "Return home"}
                      </Link>
                    </div>
                  );
                }

                if (!session) {
                  return (
                    <div className="space-y-4">
                      <Alert variant="info" title="Sign in or create an account">
                        Group invitations require an authenticated account with a verified
                        email address.
                        {preview.isEmailBound
                          ? " This invitation is tied to the invited email."
                          : ""}
                      </Alert>
                      <div className="flex flex-wrap items-center gap-3">
                        <Link
                          href={`/auth/signin?invite=${encodedInvite}`}
                          className={buttonClasses({ variant: "primary", size: "md" })}
                        >
                          Sign in to respond
                        </Link>
                        <Link
                          href={`/auth/signup?invite=${encodedInvite}`}
                          className={buttonClasses({ variant: "secondary", size: "md" })}
                        >
                          Create account
                        </Link>
                      </div>
                    </div>
                  );
                }

                if (!session.emailVerifiedAt) {
                  const verifyHref = session.email
                    ? `/auth/verify-email?email=${encodeURIComponent(session.email)}&invite=${encodedInvite}`
                    : `/auth/verify-email?invite=${encodedInvite}`;

                  return (
                    <div className="space-y-4">
                      <Alert variant="warning" title="Email verification required">
                        You must verify your email address before accepting or declining a
                        group invitation.
                      </Alert>
                      <div className="flex flex-wrap items-center gap-3">
                        <Link
                          href={verifyHref}
                          className={buttonClasses({ variant: "primary", size: "md" })}
                        >
                          Verify email
                        </Link>
                        <Link
                          href="/settings"
                          className={buttonClasses({ variant: "secondary", size: "md" })}
                        >
                          Account settings
                        </Link>
                      </div>
                    </div>
                  );
                }

                return (
                  <div className="space-y-4">
                    {preview.isEmailBound ? (
                      <Alert variant="info">
                        Signed in as{" "}
                        <span className="font-medium text-ink">
                          {session.email ?? "your account"}
                        </span>
                        . This invitation is tied to the invited email.
                      </Alert>
                    ) : (
                      <p className="text-sm text-muted">
                        Signed in as{" "}
                        <span className="font-medium text-ink">
                          {session.email ?? "verified researcher"}
                        </span>
                        . Accepting adds you immediately to this private workspace.
                      </p>
                    )}

                    <InviteResponseButtons token={token} />
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
