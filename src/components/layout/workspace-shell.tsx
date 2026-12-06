import Link from "next/link";
import type { ReactNode } from "react";
import { AvatarInitials } from "@/components/layout/avatar-initials";
import { BrandMark } from "@/components/layout/brand-mark";
import { MobileNavDrawer } from "@/components/layout/mobile-nav-drawer";
import { NavigationProgress } from "@/components/layout/navigation-progress";
import { WorkspaceNav } from "@/components/layout/workspace-nav";

export interface WorkspaceNavItem {
  label: string;
  href:
    | "/dashboard"
    | "/groups"
    | "/projects"
    | "/papers"
    | "/saved"
    | "/notifications"
    | "/settings";
}

export const WORKSPACE_NAV_ITEMS: readonly WorkspaceNavItem[] = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Groups", href: "/groups" },
  { label: "Projects", href: "/projects" },
  { label: "Papers", href: "/papers" },
  { label: "Saved", href: "/saved" },
  { label: "Notifications", href: "/notifications" },
  { label: "Settings", href: "/settings" },
];

export interface WorkspaceShellUser {
  displayName: string;
  email?: string | null;
  avatarUrl?: string | null;
}

export interface WorkspaceShellProps {
  user: WorkspaceShellUser;
  currentPath?: string;
  signOutSlot: ReactNode;
  headerActionsSlot?: ReactNode;
  children: ReactNode;
}

export function WorkspaceShell({
  user,
  currentPath,
  signOutSlot,
  headerActionsSlot,
  children,
}: WorkspaceShellProps) {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <NavigationProgress />

      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-60 lg:flex-col lg:border-r lg:border-border lg:bg-surface">
        <div className="flex h-14 items-center border-b border-border px-4">
          <Link
            href="/dashboard"
            className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
          >
            <BrandMark size="sm" />
          </Link>
        </div>

        <WorkspaceNav
          items={WORKSPACE_NAV_ITEMS}
          currentPath={currentPath}
          ariaLabel="Workspace navigation"
          showIcons
        />

        <div className="border-t border-border p-4">
          <div className="flex items-center gap-3">
            <AvatarInitials
              displayName={user.displayName}
              avatarUrl={user.avatarUrl}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink">
                {user.displayName}
              </p>
              {user.email ? (
                <p className="truncate text-xs text-muted">{user.email}</p>
              ) : null}
            </div>
          </div>
          <div className="mt-3">{signOutSlot}</div>
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-surface px-4 lg:hidden">
        <div className="flex items-center gap-3">
          <MobileNavDrawer
            navItems={WORKSPACE_NAV_ITEMS}
            currentPath={currentPath}
            user={user}
            signOutSlot={signOutSlot}
          />
          <Link
            href="/dashboard"
            className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
          >
            <BrandMark size="sm" />
          </Link>
        </div>
        <div className="flex items-center gap-2.5">
          {headerActionsSlot}
          <AvatarInitials
            displayName={user.displayName}
            avatarUrl={user.avatarUrl}
            size="sm"
          />
        </div>
      </header>

      <div className="lg:pl-60">
        {headerActionsSlot ? (
          <div className="hidden lg:flex lg:sticky lg:top-0 lg:z-20 lg:h-14 lg:items-center lg:justify-end lg:border-b lg:border-border lg:bg-surface/95 lg:px-8 lg:backdrop-blur-xs">
            {headerActionsSlot}
          </div>
        ) : null}
        <main id="main-content" className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
