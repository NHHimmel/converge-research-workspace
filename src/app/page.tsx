import Link from "next/link";
import { BrandMark } from "@/components/layout/brand-mark";
import { buttonClasses } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChevronRightIcon } from "@/components/ui/icons";
import { BRAND } from "@/lib/brand";
import { isSupabaseConfigured } from "@/lib/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const WORKFLOW_STEPS = [
  {
    step: "1",
    label: "Add Papers",
    detail: "Look up by DOI, arXiv ID, URL, or enter details manually.",
  },
  {
    step: "2",
    label: "Read",
    detail: "Track personal reading status across every group project.",
  },
  {
    step: "3",
    label: "Discuss",
    detail: "Post critiques, questions, and notes anchored to sections.",
  },
  {
    step: "4",
    label: "Gaps & Ideas",
    detail: "Separate evidence from ideas and capture next research steps.",
  },
] as const;

const PILLARS = [
  {
    title: "Private Research Groups",
    description:
      "Invite-only spaces for labs and reading groups with role-based access control.",
  },
  {
    title: "Shared Paper Library",
    description:
      "Organize verified paper metadata across projects while keeping reading progress personal.",
  },
  {
    title: "Evidence-Anchored Threads",
    description:
      "Separate reported evidence from hypotheses, anchored directly to pages and quotes.",
  },
] as const;

async function checkSignedIn(): Promise<boolean> {
  if (!isSupabaseConfigured()) {
    return false;
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      return false;
    }
    return Boolean(data.user);
  } catch {
    return false;
  }
}

export default async function HomePage() {
  const isSignedIn = await checkSignedIn();

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
          >
            <BrandMark size="sm" />
          </Link>

          <nav aria-label="Primary" className="flex items-center gap-2.5">
            {isSignedIn ? (
              <Link
                href="/dashboard"
                className={buttonClasses({ variant: "primary", size: "sm" })}
              >
                <span>Go to Dashboard</span>
                <ChevronRightIcon className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  href="/auth/signin"
                  className={buttonClasses({ variant: "ghost", size: "sm" })}
                >
                  Sign in
                </Link>
                <Link
                  href="/auth/signup"
                  className={buttonClasses({ variant: "primary", size: "sm" })}
                >
                  Get started
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main id="main-content" className="flex-1">
        <section className="mx-auto max-w-5xl px-4 pt-12 pb-10 sm:px-6 sm:pt-16 sm:pb-14">
          <p className="text-xs font-semibold tracking-[0.12em] text-crimson uppercase sm:text-[13px]">
            {BRAND.headline}
          </p>
          <h1 className="mt-3 max-w-3xl font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            {BRAND.tagline}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted">
            {BRAND.description}
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            {isSignedIn ? (
              <Link
                href="/dashboard"
                className={buttonClasses({ variant: "primary", size: "md" })}
              >
                <span>Go to Dashboard</span>
                <ChevronRightIcon className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  href="/auth/signup"
                  className={buttonClasses({ variant: "primary", size: "md" })}
                >
                  Get started
                </Link>
                <Link
                  href="/auth/signin"
                  className={buttonClasses({ variant: "secondary", size: "md" })}
                >
                  Sign in
                </Link>
              </>
            )}
          </div>
        </section>

        <section
          aria-labelledby="workflow-heading"
          className="mx-auto max-w-5xl px-4 pb-10 sm:px-6"
        >
          <div className="rounded-lg border border-border bg-surface p-5 shadow-2xs sm:p-6">
            <h2
              id="workflow-heading"
              className="text-xs font-semibold tracking-wider text-muted uppercase"
            >
              Research Workflow
            </h2>
            <ol className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {WORKFLOW_STEPS.map((item, idx) => (
                <li
                  key={item.step}
                  className="relative flex flex-col gap-1.5 rounded-md border border-border bg-canvas/80 p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-crimson text-xs font-semibold text-white tabular-nums">
                      {item.step}
                    </span>
                    {idx < WORKFLOW_STEPS.length - 1 ? (
                      <ChevronRightIcon className="hidden h-4 w-4 text-muted/80 lg:block" />
                    ) : null}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-ink">
                    {item.label}
                  </p>
                  <p className="text-xs leading-relaxed text-muted">
                    {item.detail}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section
          aria-labelledby="pillars-heading"
          className="mx-auto max-w-5xl px-4 pb-16 sm:px-6"
        >
          <h2 id="pillars-heading" className="sr-only">
            Core capabilities
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PILLARS.map((pillar) => (
              <Card key={pillar.title}>
                <CardHeader>
                  <CardTitle as="h3">{pillar.title}</CardTitle>
                </CardHeader>
                <CardContent className="pt-3">
                  <CardDescription>{pillar.description}</CardDescription>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-surface">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="font-medium text-ink">Private by default</p>
          <p>
            {BRAND.name} — {BRAND.shortTagline}
          </p>
        </div>
      </footer>
    </div>
  );
}
