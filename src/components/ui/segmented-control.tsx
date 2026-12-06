export function segmentedContainerClasses(className?: string): string {
  return [
    "inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-border bg-surface-subtle p-1",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

export function segmentedItemClasses(active: boolean, className?: string): string {
  return [
    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-crimson cursor-pointer",
    active
      ? "bg-crimson-tint font-semibold text-crimson-ink shadow-2xs ring-1 ring-crimson-border"
      : "font-medium text-muted hover:bg-surface/80 hover:text-ink active:scale-[0.98]",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}
