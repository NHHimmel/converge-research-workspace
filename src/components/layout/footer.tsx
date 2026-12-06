import Link from "next/link";
import { BrandMark } from "@/components/layout/brand-mark";
import { BRAND } from "@/lib/brand";

const GITHUB_REPO_URL = "https://github.com/NHHimmel/converge-research-workspace";
const GITHUB_ISSUES_URL = `${GITHUB_REPO_URL}/issues`;

export interface FooterProps {
  isSignedIn?: boolean;
  className?: string;
}

const LINK_CLASS =
  "inline-block rounded-xs text-sm text-ink-secondary transition-colors hover:text-crimson focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson";

export function Footer({ isSignedIn = false, className }: FooterProps) {
  const workspaceLinks = isSignedIn
    ? [
        { label: "Dashboard", href: "/dashboard" },
        { label: "Groups", href: "/groups" },
        { label: "Projects", href: "/projects" },
        { label: "Papers", href: "/papers" },
      ]
    : [
        { label: "Sign In", href: "/auth/signin" },
        { label: "Create Account", href: "/auth/signup" },
        { label: "Reset Password", href: "/auth/forgot-password" },
      ];

  return (
    <footer
      className={["border-t border-border bg-canvas text-ink", className]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-14">
        <div className="grid gap-10 md:grid-cols-12 md:gap-8">
          <div className="md:col-span-6 lg:col-span-7">
            <Link
              href="/"
              className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
            >
              <BrandMark size="sm" />
            </Link>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted">
              {BRAND.tagline}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 md:col-span-6 lg:col-span-5">
            <nav aria-label="Workspace links">
              <h2 className="text-xs font-semibold tracking-[0.12em] text-muted uppercase">
                Workspace
              </h2>
              <ul className="mt-3.5 space-y-2.5">
                {workspaceLinks.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} className={LINK_CLASS}>
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>

            <nav aria-label="Project links">
              <h2 className="text-xs font-semibold tracking-[0.12em] text-muted uppercase">
                Project
              </h2>
              <ul className="mt-3.5 space-y-2.5">
                <li>
                  <a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={LINK_CLASS}
                  >
                    GitHub Repository
                  </a>
                </li>
                <li>
                  <a
                    href={GITHUB_ISSUES_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={LINK_CLASS}
                  >
                    Report an Issue
                  </a>
                </li>
              </ul>
            </nav>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t border-border pt-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>&copy; 2026 {BRAND.name}. Built for collaborative research.</p>
          <p>Private by default · Collaborative paper review</p>
        </div>
      </div>
    </footer>
  );
}
