import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { AuthShell } from "@/app/(public)/auth/_components/auth-shell";
import { ResetPasswordForm } from "@/app/(public)/auth/_components/reset-password-form";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
  const session = await getOptionalSessionUser();

  return (
    <AuthShell
      title="Choose a new password"
      description="Enter a new password of at least 8 characters for your account."
    >
      <Card>
        <CardContent className="flex flex-col gap-4">
          {!session ? (
            <>
              <Alert variant="warning" title="Reset link expired or missing">
                Your password recovery session is missing or has expired.
                Request a fresh password reset link to continue.
              </Alert>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Link
                  href="/auth/forgot-password"
                  className={buttonClasses({
                    variant: "primary",
                    className: "flex-1",
                  })}
                >
                  Request a new reset link
                </Link>
                <Link
                  href="/auth/signin"
                  className={buttonClasses({
                    variant: "secondary",
                    className: "flex-1",
                  })}
                >
                  Back to sign in
                </Link>
              </div>
            </>
          ) : (
            <ResetPasswordForm />
          )}
        </CardContent>
      </Card>
    </AuthShell>
  );
}
