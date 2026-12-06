import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { BRAND } from "@/lib/brand";
import { sanitizeNextPath } from "@/modules/auth/schemas";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { AuthShell } from "@/app/(public)/auth/_components/auth-shell";
import {
  buildAuthQueryString,
  readSearchParam,
  sanitizeInviteToken,
  type PageSearchParams,
} from "@/app/(public)/auth/_components/params";
import { SignInForm } from "@/app/(public)/auth/_components/sign-in-form";

export const dynamic = "force-dynamic";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: PageSearchParams;
}) {
  const resolvedParams = await searchParams;
  const invite = sanitizeInviteToken(readSearchParam(resolvedParams, "invite"));
  const rawNext = readSearchParam(resolvedParams, "next");
  const nextPath = rawNext ? sanitizeNextPath(rawNext, "/dashboard") : undefined;
  const errorCode = readSearchParam(resolvedParams, "error");
  const verifiedFlag = readSearchParam(resolvedParams, "verified");
  const resetFlag = readSearchParam(resolvedParams, "reset");
  const defaultEmail = readSearchParam(resolvedParams, "email")?.trim() ?? "";

  const session = await getOptionalSessionUser();
  if (session && session.emailVerifiedAt) {
    if (invite) {
      redirect(`/invitations/${encodeURIComponent(invite)}`);
    }
    redirect(nextPath ?? "/dashboard");
  }

  const signUpHref = `/auth/signup${buildAuthQueryString({ invite, next: nextPath })}`;

  return (
    <AuthShell
      title={`Sign in to ${BRAND.name}`}
      description="Access your research groups, projects, and paper discussions."
    >
      <Card>
        <CardContent className="flex flex-col gap-4">
          {errorCode === "auth_callback_failed" ? (
            <Alert variant="error">
              Your verification or recovery link is invalid or has expired.
              Please sign in or request a new link.
            </Alert>
          ) : null}

          {verifiedFlag === "1" ? (
            <Alert variant="success">
              Your email has been verified. Sign in with your password to
              continue.
            </Alert>
          ) : null}

          {resetFlag === "1" ? (
            <Alert variant="success">
              Your password has been updated. Sign in with your new password.
            </Alert>
          ) : null}

          {invite ? (
            <Alert variant="info">
              Sign in to review and respond to your group invitation.
            </Alert>
          ) : null}

          <SignInForm
            defaultEmail={defaultEmail}
            invite={invite}
            nextPath={nextPath}
          />

          <p className="border-t border-border pt-4 text-center text-sm text-muted">
            New to {BRAND.name}?{" "}
            <Link
              href={signUpHref}
              className="font-medium text-crimson underline-offset-4 hover:text-crimson-hover hover:underline"
            >
              Create an account
            </Link>
          </p>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
