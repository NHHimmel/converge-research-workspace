"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export interface WorkspaceNavItemProps {
  label: string;
  href: string;
}

export interface WorkspaceNavProps {
  items: readonly WorkspaceNavItemProps[];
  currentPath?: string;
  ariaLabel?: string;
  showIcons?: boolean;
  onNavigate?: () => void;
}

export function isWorkspaceNavItemActive(
  currentPath: string | undefined,
  href: string,
): boolean {
  if (!currentPath) {
    return false;
  }
  if (href === "/dashboard") {
    return currentPath === "/dashboard";
  }
  return currentPath === href || currentPath.startsWith(`${href}/`);
}

function NavIcon({ href, active }: { href: string; active: boolean }) {
  const baseProps = {
    className: [
      "h-4 w-4 shrink-0 transition-colors",
      active ? "text-crimson" : "text-muted group-hover:text-ink",
    ].join(" "),
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  if (href === "/dashboard") {
    return (
      <svg {...baseProps}>
        <rect x="3" y="3" width="7" height="9" rx="1" />
        <rect x="14" y="3" width="7" height="5" rx="1" />
        <rect x="14" y="12" width="7" height="9" rx="1" />
        <rect x="3" y="16" width="7" height="5" rx="1" />
      </svg>
    );
  }

  if (href === "/groups") {
    return (
      <svg {...baseProps}>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    );
  }

  if (href === "/projects") {
    return (
      <svg {...baseProps}>
        <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
      </svg>
    );
  }

  if (href === "/papers") {
    return (
      <svg {...baseProps}>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6" />
        <path d="M16 13H8" />
        <path d="M16 17H8" />
        <path d="M10 9H8" />
      </svg>
    );
  }

  if (href === "/saved") {
    return (
      <svg {...baseProps}>
        <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
      </svg>
    );
  }

  if (href === "/notifications") {
    return (
      <svg {...baseProps}>
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
    );
  }

  return (
    <svg {...baseProps}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

export function WorkspaceNav({
  items,
  currentPath,
  ariaLabel = "Workspace navigation",
  showIcons = true,
  onNavigate,
}: WorkspaceNavProps) {
  const pathname = usePathname();
  const resolvedPath = currentPath ?? pathname ?? undefined;
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  const effectivePath = pendingHref ?? resolvedPath;

  return (
    <nav
      aria-label={ariaLabel}
      className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
    >
      {items.map((item) => {
        const active = isWorkspaceNavItemActive(effectivePath, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => {
              if (item.href !== resolvedPath) {
                setPendingHref(item.href);
              }
              onNavigate?.();
            }}
            aria-current={
              isWorkspaceNavItemActive(resolvedPath, item.href)
                ? "page"
                : undefined
            }
            className={[
              "group flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-all duration-150 active:scale-[0.99]",
              active
                ? "bg-crimson-tint text-crimson-ink ring-1 ring-inset ring-crimson-border"
                : "text-ink-secondary hover:bg-surface-subtle hover:text-ink active:bg-border/70",
            ].join(" ")}
          >
            {showIcons ? <NavIcon href={item.href} active={active} /> : null}
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
