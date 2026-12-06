import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { sanitizeNextPath } from "@/modules/auth/schemas";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { AuthShell } from "@/app/(public)/auth/_components/auth-shell";
import {
  buildAuthQueryString,
  readSearchParam,
  sanitizeInviteToken,
  type PageSearchParams,
} from "@/app/(public)/auth/_components/params";
import { SignUpForm } from "@/app/(public)/auth/_components/sign-up-form";

export const dynamic = "force-dynamic";

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: PageSearchParams;
}) {
  const resolvedParams = await searchParams;
  const invite = sanitizeInviteToken(readSearchParam(resolvedParams, "invite"));
  const rawNext = readSearchParam(resolvedParams, "next");
  const nextPath = rawNext ? sanitizeNextPath(rawNext, "/dashboard") : undefined;

  const session = await getOptionalSessionUser();
  if (session && session.emailVerifiedAt) {
    if (invite) {
      redirect(`/invitations/${encodeURIComponent(invite)}`);
    }
    redirect(nextPath ?? "/dashboard");
  }

  const signInHref = `/auth/signin${buildAuthQueryString({ invite, next: nextPath })}`;

  return (
    <AuthShell
      title="Create your account"
      description="Register with your email to join private research groups."
    >
      <Card>
        <CardContent className="flex flex-col gap-4">
          {invite ? (
            <Alert variant="info">
              Create your account and verify your email to accept your group
              invitation.
            </Alert>
          ) : null}

          <SignUpForm invite={invite} />

          <p className="border-t border-border pt-4 text-center text-sm text-muted">
            Already have an account?{" "}
            <Link
              href={signInHref}
              className="font-medium text-crimson underline-offset-4 hover:text-crimson-hover hover:underline"
            >
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
