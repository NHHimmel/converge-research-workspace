import Link from "next/link";
import type { ReactNode } from "react";
import { BrandLogoSlot, BrandMark } from "@/components/layout/brand-mark";
import { buttonClasses } from "@/components/ui/button";
import { ChevronLeftIcon } from "@/components/ui/icons";

export interface AuthShellProps {
  title: string;
  description?: string;
  headerAction?: ReactNode;
  children: ReactNode;
}

export function AuthShell({
  title,
  description,
  headerAction,
  children,
}: AuthShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
          >
            <BrandMark size="sm" />
          </Link>
          {headerAction ?? (
            <Link
              href="/"
              className={buttonClasses({ variant: "ghost", size: "sm" })}
            >
              <ChevronLeftIcon className="h-3.5 w-3.5" />
              <span>Home</span>
            </Link>
          )}
        </div>
      </header>

      <main
        id="main-content"
        className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6"
      >
        <div className="w-full max-w-md">
          <div className="mb-6 text-center">
            <BrandLogoSlot size="md" className="mx-auto mb-3" />
            <h1 className="font-serif text-2xl font-semibold tracking-tight text-ink">
              {title}
            </h1>
            {description ? (
              <p className="mt-1.5 text-sm leading-relaxed text-muted">
                {description}
              </p>
            ) : null}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
