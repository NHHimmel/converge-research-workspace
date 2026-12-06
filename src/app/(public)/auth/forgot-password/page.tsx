import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { AuthShell } from "@/app/(public)/auth/_components/auth-shell";
import { ForgotPasswordForm } from "@/app/(public)/auth/_components/forgot-password-form";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      title="Reset your password"
      description="Enter your email to receive a password recovery link."
    >
      <Card>
        <CardContent className="flex flex-col gap-4">
          <ForgotPasswordForm />

          <p className="border-t border-border pt-4 text-center text-sm text-muted">
            Remembered your password?{" "}
            <Link
              href="/auth/signin"
              className="font-medium text-crimson underline-offset-4 hover:text-crimson-hover hover:underline"
            >
              Back to sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
