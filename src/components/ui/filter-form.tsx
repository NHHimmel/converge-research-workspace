"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition, type FormEvent, type ReactNode } from "react";
import { Button, buttonClasses } from "@/components/ui/button";

export interface FilterFormProps {
  action: string;
  submitLabel?: string;
  pendingLabel?: string;
  resetHref?: string;
  hasFilters?: boolean;
  className?: string;
  children: ReactNode;
}

export function FilterForm({
  action,
  submitLabel = "Filter",
  pendingLabel = "Filtering...",
  resetHref,
  hasFilters = false,
  className,
  children,
}: FilterFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    for (const [key, value] of formData.entries()) {
      if (typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed.length > 0) {
          params.set(key, trimmed);
        }
      }
    }
    const qs = params.toString();
    const targetUrl = qs ? `${action}?${qs}` : action;
    startTransition(() => {
      router.push(targetUrl);
    });
  }

  return (
    <form
      method="get"
      action={action}
      onSubmit={handleSubmit}
      className={className}
    >
      {children}
      <div className="flex shrink-0 items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          size="md"
          isLoading={isPending}
          loadingLabel={pendingLabel}
        >
          {submitLabel}
        </Button>
        {hasFilters && resetHref ? (
          <Link
            href={resetHref}
            className={buttonClasses({ variant: "ghost", size: "md" })}
          >
            Reset
          </Link>
        ) : null}
      </div>
    </form>
  );
}
