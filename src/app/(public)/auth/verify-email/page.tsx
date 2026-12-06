import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { AuthShell } from "@/app/(public)/auth/_components/auth-shell";
import {
  buildAuthQueryString,
  readSearchParam,
  sanitizeInviteToken,
  type PageSearchParams,
} from "@/app/(public)/auth/_components/params";
import { ResendVerificationForm } from "@/app/(public)/auth/_components/resend-verification-form";

export const dynamic = "force-dynamic";

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: PageSearchParams;
}) {
  const resolvedParams = await searchParams;
  const email = readSearchParam(resolvedParams, "email")?.trim() ?? "";
  const invite = sanitizeInviteToken(readSearchParam(resolvedParams, "invite"));

  const signInHref = `/auth/signin${buildAuthQueryString({ invite, email: email || undefined })}`;

  return (
    <AuthShell
      title="Verify your email"
      description="Email verification is required before joining groups."
    >
      <Card>
        <CardContent className="flex flex-col gap-4">
          <Alert variant="info" title="Check your inbox">
            {email ? (
              <>
                We sent a verification link to{" "}
                <span className="font-medium">{email}</span>. Open the link in
                your email to verify your account and continue to onboarding.
              </>
            ) : (
              <>
                Open the verification link sent to your email address to verify
                your account and continue to onboarding.
              </>
            )}
          </Alert>

          <ResendVerificationForm defaultEmail={email} invite={invite} />

          <p className="border-t border-border pt-4 text-center text-sm text-muted">
            Already verified?{" "}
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
