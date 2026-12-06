import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/layout/brand-mark";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { SubmitButton } from "@/components/ui/submit-button";
import { signOutAction } from "@/modules/auth/actions";
import { sanitizeNextPath } from "@/modules/auth/schemas";
import {
  getCurrentUserProfile,
  getOptionalSessionUser,
} from "@/modules/auth/service";
import {
  buildAuthQueryString,
  readSearchParam,
  sanitizeInviteToken,
  type PageSearchParams,
} from "@/app/(public)/auth/_components/params";
import { OnboardingForm } from "@/app/onboarding/_components/onboarding-form";

export const dynamic = "force-dynamic";

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: PageSearchParams;
}) {
  const resolvedParams = await searchParams;
  const invite = sanitizeInviteToken(readSearchParam(resolvedParams, "invite"));
  const rawNext = readSearchParam(resolvedParams, "next");
  const nextPath = rawNext ? sanitizeNextPath(rawNext, "/dashboard") : undefined;

  const session = await getOptionalSessionUser();
  if (!session) {
    redirect(
      `/auth/signin${buildAuthQueryString({
        invite,
        next: nextPath ?? "/onboarding",
      })}`,
    );
  }

  const profile = await getCurrentUserProfile(session.userId);
  const fallbackDisplayName = session.email?.split("@")[0] ?? "Researcher";

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/dashboard"
            className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
          >
            <BrandMark size="sm" />
          </Link>
          <form action={signOutAction}>
            <SubmitButton
              variant="ghost"
              size="sm"
              pendingLabel="Signing out..."
            >
              Sign out
            </SubmitButton>
          </form>
        </div>
      </header>

      <main
        id="main-content"
        className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6"
      >
        <div className="w-full max-w-lg">
          <div className="mb-6 text-center">
            <h1 className="font-serif text-2xl font-semibold tracking-tight text-ink">
              Complete your researcher profile
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">
              Set your display name and optional academic details.
            </p>
          </div>

          <Card>
            <CardContent className="flex flex-col gap-4">
              {invite ? (
                <Alert variant="info">
                  Finish onboarding to continue to your group invitation.
                </Alert>
              ) : null}

              <OnboardingForm
                initialProfile={profile}
                fallbackDisplayName={fallbackDisplayName}
                invite={invite}
                nextPath={nextPath}
              />
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
