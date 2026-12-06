import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export function PageHeaderSkeleton({
  withAction = true,
  withBreadcrumbs = false,
}: {
  withAction?: boolean;
  withBreadcrumbs?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className="mb-6 animate-pulse border-b border-border pb-5"
    >
      {withBreadcrumbs ? (
        <div className="mb-2.5 h-3 w-36 rounded bg-border" />
      ) : null}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="h-7 w-44 rounded bg-border" />
          <div className="h-3.5 w-72 max-w-full rounded bg-surface-subtle" />
        </div>
        {withAction ? (
          <div className="h-9 w-28 shrink-0 rounded-md bg-border" />
        ) : null}
      </div>
    </div>
  );
}

export function TabsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div
      aria-hidden="true"
      className="mb-6 flex animate-pulse gap-4 border-b border-border pb-2.5"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="h-4 w-20 rounded bg-border" />
      ))}
    </div>
  );
}

export function FilterBarSkeleton({ fields = 3 }: { fields?: number }) {
  return (
    <div
      aria-hidden="true"
      className="mb-6 flex animate-pulse flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-2xs sm:flex-row sm:items-end"
    >
      {Array.from({ length: fields }).map((_, idx) => (
        <div key={idx} className="flex-1 space-y-1.5">
          <div className="h-3 w-16 rounded bg-border/80" />
          <div className="h-9 w-full rounded-md bg-surface-subtle" />
        </div>
      ))}
      <div className="h-9 w-20 shrink-0 rounded-md bg-border" />
    </div>
  );
}

export interface LoadingStateProps {
  variant?: "cards" | "list" | "detail" | "form";
  rows?: number;
  label?: string;
  className?: string;
}

export function LoadingState({
  variant = "cards",
  rows = 3,
  label = "Loading content",
  className,
}: LoadingStateProps) {
  const count = Math.max(1, Math.min(rows, 6));

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={className}
    >
      <span className="sr-only">{label}</span>

      {variant === "detail" ? (
        <div className="space-y-4">
          <div className="h-28 animate-pulse rounded-lg border border-border bg-surface p-5 shadow-2xs">
            <div className="h-4 w-48 rounded bg-border" />
            <div className="mt-3 h-3 w-full max-w-xl rounded bg-surface-subtle" />
            <div className="mt-2 h-3 w-2/3 rounded bg-surface-subtle" />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="h-56 animate-pulse rounded-lg border border-border bg-surface p-5 shadow-2xs lg:col-span-2">
              <div className="h-4 w-36 rounded bg-border" />
              <div className="mt-4 space-y-2.5">
                <div className="h-3 w-full rounded bg-surface-subtle" />
                <div className="h-3 w-5/6 rounded bg-surface-subtle" />
                <div className="h-3 w-3/4 rounded bg-surface-subtle" />
              </div>
            </div>
            <div className="h-56 animate-pulse rounded-lg border border-border bg-surface p-5 shadow-2xs">
              <div className="h-4 w-28 rounded bg-border" />
              <div className="mt-4 space-y-2.5">
                <div className="h-8 w-full rounded bg-surface-subtle" />
                <div className="h-8 w-full rounded bg-surface-subtle" />
              </div>
            </div>
          </div>
        </div>
      ) : variant === "form" ? (
        <div className="space-y-6">
          <div className="animate-pulse space-y-4 rounded-lg border border-border bg-surface p-6 shadow-2xs">
            <div className="h-4 w-36 rounded bg-border" />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="h-9 rounded-md bg-surface-subtle" />
              <div className="h-9 rounded-md bg-surface-subtle" />
            </div>
            <div className="h-20 rounded-md bg-surface-subtle" />
            <div className="flex justify-end">
              <div className="h-8 w-28 rounded-md bg-border" />
            </div>
          </div>
        </div>
      ) : variant === "list" ? (
        <div className="divide-y divide-border rounded-lg border border-border bg-surface shadow-2xs">
          {Array.from({ length: count }).map((_, idx) => (
            <div
              key={idx}
              className="flex h-20 animate-pulse items-center justify-between gap-4 px-5"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-4 w-2/3 max-w-md rounded bg-border" />
                <div className="h-3 w-1/3 max-w-xs rounded bg-surface-subtle" />
              </div>
              <div className="h-7 w-20 shrink-0 rounded-md bg-surface-subtle" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: count }).map((_, idx) => (
            <div
              key={idx}
              className="h-40 animate-pulse rounded-lg border border-border bg-surface p-5 shadow-2xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="h-4 w-1/2 rounded bg-border" />
                <div className="h-5 w-16 rounded-full bg-surface-subtle" />
              </div>
              <div className="mt-3 h-3 w-full rounded bg-surface-subtle" />
              <div className="mt-2 h-3 w-4/5 rounded bg-surface-subtle" />
              <div className="mt-6 flex items-center justify-between border-t border-border/60 pt-3">
                <div className="h-3 w-24 rounded bg-border/80" />
                <div className="h-3 w-12 rounded bg-crimson-tint" />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}

export function EmptyState({
  title,
  description,
  action,
  icon,
  className,
}: EmptyStateProps) {
  return (
    <Card className={className}>
      <CardContent className="flex flex-col items-center justify-center py-10 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-canvas text-muted">
          {icon ?? (
            <svg
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
            </svg>
          )}
        </div>
        <h2 className="mt-4 text-base font-semibold text-ink">{title}</h2>
        {description ? (
          <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">
            {description}
          </p>
        ) : null}
        {action ? (
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {action}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export interface ErrorStateProps {
  title?: string;
  description?: string;
  retryAction?: ReactNode;
  className?: string;
}

export function ErrorState({
  title = "Unable to load this section",
  description = "Something went wrong while retrieving this data. Please try again.",
  retryAction,
  className,
}: ErrorStateProps) {
  return (
    <Card
      role="alert"
      className={["border-red-200", className].filter(Boolean).join(" ")}
    >
      <CardContent className="flex flex-col items-start gap-3 py-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-700">
            <svg
              className="h-4 w-4"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 6a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 6Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
                clipRule="evenodd"
              />
            </svg>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-ink">{title}</h2>
            <p className="mt-1 text-sm text-muted">{description}</p>
          </div>
        </div>
        {retryAction ? <div className="shrink-0">{retryAction}</div> : null}
      </CardContent>
    </Card>
  );
}

export interface PermissionDeniedStateProps {
  backHref?: string;
  backLabel?: string;
  className?: string;
}

export const PERMISSION_DENIED_MESSAGE =
  "You do not have access to this resource, or it does not exist.";

export function PermissionDeniedState({
  backHref = "/dashboard",
  backLabel = "Back to Dashboard",
  className,
}: PermissionDeniedStateProps) {
  return (
    <Card className={className}>
      <CardContent className="flex flex-col items-center justify-center py-12 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface-subtle text-ink-secondary">
          <svg
            className="h-5 w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
        </div>
        <h1 className="mt-4 font-serif text-xl font-semibold text-ink">
          Access unavailable
        </h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
          {PERMISSION_DENIED_MESSAGE}
        </p>
        <div className="mt-6">
          <Link
            href={backHref}
            className={buttonClasses({ variant: "secondary", size: "md" })}
          >
            {backLabel}
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
