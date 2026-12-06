import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { NotificationTray } from "@/components/layout/notification-tray";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { SubmitButton } from "@/components/ui/submit-button";
import { signOutAction } from "@/modules/auth/actions";
import {
  getCurrentUserProfile,
  getOptionalSessionUser,
} from "@/modules/auth/service";
import { getNotificationTraySummary } from "@/modules/notifications/service";
import type { NotificationTrayData } from "@/modules/notifications/types";

export const dynamic = "force-dynamic";

const EMPTY_TRAY_DATA: NotificationTrayData = {
  unreadNotificationCount: 0,
  pendingInvitationsCount: 0,
  totalBadgeCount: 0,
  notifications: [],
  pendingInvitations: [],
};

export default async function WorkspaceLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin");
  }

  const [profileResult, trayResult] = await Promise.allSettled([
    getCurrentUserProfile(session.userId),
    getNotificationTraySummary(
      session.userId,
      session.email,
      session.emailVerifiedAt,
    ),
  ]);

  const profile =
    profileResult.status === "fulfilled" ? profileResult.value : null;
  const trayData =
    trayResult.status === "fulfilled" ? trayResult.value : EMPTY_TRAY_DATA;

  const fallbackName = session.email?.split("@")[0]?.trim() || "Researcher";
  const displayName =
    profile?.displayName && profile.displayName.trim().length > 0
      ? profile.displayName
      : fallbackName;

  const signOutSlot = (
    <form action={signOutAction}>
      <SubmitButton
        variant="ghost"
        size="sm"
        pendingLabel="Signing out..."
        className="w-full justify-start"
      >
        Sign out
      </SubmitButton>
    </form>
  );

  return (
    <WorkspaceShell
      user={{
        displayName,
        email: profile?.email ?? session.email,
        avatarUrl: profile?.avatarUrl ?? null,
      }}
      signOutSlot={signOutSlot}
      headerActionsSlot={<NotificationTray initialData={trayData} />}
    >
      {children}
    </WorkspaceShell>
  );
}
