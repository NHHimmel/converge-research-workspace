"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { NotificationTitleText } from "@/components/layout/activity-text";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { ChevronRightIcon } from "@/components/ui/icons";
import {
  acceptInvitationFromTrayAction,
  declineInvitationFromTrayAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/modules/notifications/actions";
import type { NotificationTrayData } from "@/modules/notifications/types";

export interface NotificationTrayProps {
  initialData: NotificationTrayData;
}

type TrayTab = "notifications" | "invitations";

function formatBadgeCount(count: number): string {
  return count > 99 ? "99+" : String(count);
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(date);
}

export function NotificationTray({ initialData }: NotificationTrayProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TrayTab>("notifications");
  const [data, setData] = useState<NotificationTrayData>(initialData);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingNotificationId, setPendingNotificationId] = useState<
    string | null
  >(null);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [pendingInvite, setPendingInvite] = useState<{
    id: string;
    action: "accept" | "decline";
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const fetchSeqRef = useRef(0);

  const dialogId = useId();
  const notificationsTabId = useId();
  const invitationsTabId = useId();
  const notificationsPanelId = useId();
  const invitationsPanelId = useId();

  useEffect(() => {
    setData(initialData);
  }, [initialData]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    }

    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [open]);

  async function refreshTray() {
    const seq = ++fetchSeqRef.current;
    setIsRefreshing(true);
    setFetchError(null);

    try {
      const response = await fetch("/api/v1/notifications/tray", {
        method: "GET",
        cache: "no-store",
        headers: {
          Accept: "application/json",
        },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const nextData = (await response.json()) as NotificationTrayData;
      if (seq === fetchSeqRef.current) {
        setData(nextData);
      }
    } catch {
      if (seq === fetchSeqRef.current) {
        setFetchError("Unable to refresh notifications right now.");
      }
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsRefreshing(false);
      }
    }
  }

  function handleToggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setActionError(null);
    setOpen(true);
    void refreshTray();
  }

  async function handleMarkRead(notificationId: string) {
    setActionError(null);
    setPendingNotificationId(notificationId);
    try {
      const formData = new FormData();
      formData.set("notificationId", notificationId);
      const res = await markNotificationReadAction(formData);
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      const readAt = res.data?.readAt ?? new Date().toISOString();
      setData((prev) => {
        const target = prev.notifications.find((n) => n.id === notificationId);
        const wasUnread = target ? !target.isRead : false;
        const nextUnreadCount = wasUnread
          ? Math.max(0, prev.unreadNotificationCount - 1)
          : prev.unreadNotificationCount;
        return {
          ...prev,
          unreadNotificationCount: nextUnreadCount,
          totalBadgeCount: nextUnreadCount + prev.pendingInvitationsCount,
          notifications: prev.notifications.map((n) =>
            n.id === notificationId ? { ...n, isRead: true, readAt } : n,
          ),
        };
      });
      router.refresh();
    } catch {
      setActionError("Unable to mark notification as read.");
    } finally {
      setPendingNotificationId(null);
    }
  }

  async function handleMarkAllRead() {
    setActionError(null);
    setIsMarkingAll(true);
    try {
      const res = await markAllNotificationsReadAction();
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      const nowIso = new Date().toISOString();
      setData((prev) => ({
        ...prev,
        unreadNotificationCount: 0,
        totalBadgeCount: prev.pendingInvitationsCount,
        notifications: prev.notifications.map((n) =>
          n.isRead ? n : { ...n, isRead: true, readAt: n.readAt ?? nowIso },
        ),
      }));
      router.refresh();
    } catch {
      setActionError("Unable to mark all notifications as read.");
    } finally {
      setIsMarkingAll(false);
    }
  }

  async function handleAcceptInvite(invitationId: string, groupId: string) {
    setActionError(null);
    setPendingInvite({ id: invitationId, action: "accept" });
    try {
      const formData = new FormData();
      formData.set("invitationId", invitationId);
      const res = await acceptInvitationFromTrayAction(formData);
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      const destinationGroupId = res.data?.groupId ?? groupId;
      setOpen(false);
      router.push(`/groups/${destinationGroupId}`);
      router.refresh();
    } catch {
      setActionError("Unable to accept invitation right now.");
    } finally {
      setPendingInvite(null);
    }
  }

  async function handleDeclineInvite(invitationId: string) {
    setActionError(null);
    setPendingInvite({ id: invitationId, action: "decline" });
    try {
      const formData = new FormData();
      formData.set("invitationId", invitationId);
      const res = await declineInvitationFromTrayAction(formData);
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      setData((prev) => {
        const remaining = prev.pendingInvitations.filter(
          (inv) => inv.id !== invitationId,
        );
        const nextPendingCount = Math.max(
          0,
          prev.pendingInvitationsCount - 1,
        );
        return {
          ...prev,
          pendingInvitationsCount: nextPendingCount,
          totalBadgeCount: prev.unreadNotificationCount + nextPendingCount,
          pendingInvitations: remaining,
        };
      });
      router.refresh();
    } catch {
      setActionError("Unable to decline invitation right now.");
    } finally {
      setPendingInvite(null);
    }
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      setActiveTab((prev) =>
        prev === "notifications" ? "invitations" : "notifications",
      );
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label="Notifications and invitations"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? dialogId : undefined}
        onClick={handleToggle}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface text-ink-secondary transition-all duration-150 hover:border-border-strong hover:bg-surface-subtle hover:text-ink active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson cursor-pointer"
      >
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>

        {data.totalBadgeCount > 0 ? (
          <span
            aria-label={`${data.totalBadgeCount} unread items`}
            className="absolute -top-1.5 -right-1.5 inline-flex min-w-[1.125rem] items-center justify-center rounded-full bg-crimson px-1 py-0.5 text-[10px] font-semibold leading-none text-white tabular-nums"
          >
            {formatBadgeCount(data.totalBadgeCount)}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          id={dialogId}
          role="dialog"
          aria-label="Notifications and invitations"
          className="fixed inset-x-3 top-16 z-40 overflow-hidden rounded-lg border border-border bg-surface shadow-lg sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96"
        >
          <div className="flex items-center justify-between border-b border-border px-3 pt-2">
            <div
              role="tablist"
              aria-label="Tray sections"
              className="flex items-center gap-1"
            >
              <button
                id={notificationsTabId}
                type="button"
                role="tab"
                aria-selected={activeTab === "notifications"}
                aria-controls={notificationsPanelId}
                onClick={() => setActiveTab("notifications")}
                onKeyDown={handleTabKeyDown}
                className={[
                  "-mb-px border-b-2 px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer",
                  activeTab === "notifications"
                    ? "border-crimson text-crimson"
                    : "border-transparent text-muted hover:text-ink",
                ].join(" ")}
              >
                Notifications
                {data.unreadNotificationCount > 0 ? (
                  <span className="ml-1.5 rounded-full bg-crimson-tint px-1.5 py-0.5 text-[11px] font-semibold text-crimson-ink tabular-nums">
                    {formatBadgeCount(data.unreadNotificationCount)}
                  </span>
                ) : null}
              </button>

              <button
                id={invitationsTabId}
                type="button"
                role="tab"
                aria-selected={activeTab === "invitations"}
                aria-controls={invitationsPanelId}
                onClick={() => setActiveTab("invitations")}
                onKeyDown={handleTabKeyDown}
                className={[
                  "-mb-px border-b-2 px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer",
                  activeTab === "invitations"
                    ? "border-crimson text-crimson"
                    : "border-transparent text-muted hover:text-ink",
                ].join(" ")}
              >
                Invitations
                {data.pendingInvitationsCount > 0 ? (
                  <span className="ml-1.5 rounded-full bg-crimson-tint px-1.5 py-0.5 text-[11px] font-semibold text-crimson-ink tabular-nums">
                    {formatBadgeCount(data.pendingInvitationsCount)}
                  </span>
                ) : null}
              </button>
            </div>

            {isRefreshing ? (
              <span className="pb-1.5 text-[11px] text-muted">
                Updating...
              </span>
            ) : null}
          </div>

          {fetchError ? (
            <div className="border-b border-border p-3">
              <Alert variant="error">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs">{fetchError}</span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void refreshTray()}
                  >
                    Retry
                  </Button>
                </div>
              </Alert>
            </div>
          ) : null}

          {actionError ? (
            <div className="border-b border-border p-3">
              <Alert variant="error">
                <span className="text-xs">{actionError}</span>
              </Alert>
            </div>
          ) : null}

          {activeTab === "notifications" ? (
            <div
              id={notificationsPanelId}
              role="tabpanel"
              aria-labelledby={notificationsTabId}
            >
              <div className="flex items-center justify-between border-b border-border bg-canvas/70 px-3 py-2">
                <span className="text-xs font-medium text-muted">
                  {data.unreadNotificationCount > 0
                    ? `${data.unreadNotificationCount} unread`
                    : "All caught up"}
                </span>
                <button
                  type="button"
                  disabled={isMarkingAll || data.unreadNotificationCount === 0}
                  onClick={() => void handleMarkAllRead()}
                  className="text-xs font-medium text-crimson hover:text-crimson-hover hover:underline disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
                >
                  {isMarkingAll ? "Marking..." : "Mark all read"}
                </button>
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-border/70">
                {data.notifications.length === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <p className="text-sm font-medium text-ink">
                      No notifications yet
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Updates from your groups appear here.
                    </p>
                  </div>
                ) : (
                  data.notifications.map((item) => {
                    const isMarkingThis = pendingNotificationId === item.id;
                    return (
                      <div
                        key={item.id}
                        className={[
                          "flex items-start gap-2.5 px-3 py-2.5 transition-colors",
                          item.isRead ? "bg-surface" : "bg-crimson-tint/60",
                        ].join(" ")}
                      >
                        <span
                          aria-hidden="true"
                          className={[
                            "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                            item.isRead ? "bg-transparent" : "bg-crimson",
                          ].join(" ")}
                        />
                        <div className="min-w-0 flex-1">
                          <Link
                            href={item.targetHref}
                            onClick={() => setOpen(false)}
                            className="group line-clamp-2 text-xs font-normal leading-normal text-ink hover:text-crimson hover:underline"
                          >
                            <NotificationTitleText
                              title={item.title}
                              actorDisplayName={item.actorDisplayName}
                              eventType={item.eventType}
                            />
                          </Link>
                          <p className="mt-0.5 truncate text-[11px] text-muted">
                            {item.groupName}
                            {item.createdAt
                              ? ` · ${formatShortDate(item.createdAt)}`
                              : ""}
                          </p>
                        </div>

                        {!item.isRead ? (
                          <button
                            type="button"
                            disabled={isMarkingThis || isMarkingAll}
                            onClick={() => void handleMarkRead(item.id)}
                            className="shrink-0 rounded px-1.5 py-1 text-[11px] font-medium text-muted hover:bg-surface-subtle hover:text-ink disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
                          >
                            {isMarkingThis ? "..." : "Mark read"}
                          </button>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-end border-t border-border bg-canvas px-3 py-2">
                <Link
                  href="/notifications"
                  onClick={() => setOpen(false)}
                  className={buttonClasses({ variant: "ghost", size: "sm" })}
                >
                  <span>View all notifications</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ) : (
            <div
              id={invitationsPanelId}
              role="tabpanel"
              aria-labelledby={invitationsTabId}
            >
              <div className="max-h-80 overflow-y-auto divide-y divide-border/70">
                {data.pendingInvitations.length === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <p className="text-sm font-medium text-ink">
                      No pending invitations
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Group invitations appear here.
                    </p>
                  </div>
                ) : (
                  data.pendingInvitations.map((invite) => {
                    const isBusy = pendingInvite?.id === invite.id;
                    const isAccepting =
                      isBusy && pendingInvite?.action === "accept";
                    const isDeclining =
                      isBusy && pendingInvite?.action === "decline";

                    return (
                      <div key={invite.id} className="space-y-2 px-3 py-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-ink">
                              {invite.groupName}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted">
                              Invited by{" "}
                              <strong className="font-semibold text-ink">
                                {invite.inviterDisplayName}
                              </strong>{" "}
                              · Expires{" "}
                              <span className="tabular-nums">
                                {formatShortDate(invite.expiresAt)}
                              </span>
                            </p>
                          </div>
                          <Badge
                            variant={
                              invite.role === "admin" ? "accent" : "neutral"
                            }
                          >
                            {invite.role === "admin" ? "Admin" : "Member"}
                          </Badge>
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            isLoading={isAccepting}
                            loadingLabel="Accepting..."
                            disabled={isBusy}
                            onClick={() =>
                              void handleAcceptInvite(invite.id, invite.groupId)
                            }
                          >
                            Accept
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            isLoading={isDeclining}
                            loadingLabel="Declining..."
                            disabled={isBusy}
                            onClick={() => void handleDeclineInvite(invite.id)}
                          >
                            Decline
                          </Button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-end border-t border-border bg-canvas px-3 py-2">
                <Link
                  href="/notifications"
                  onClick={() => setOpen(false)}
                  className={buttonClasses({ variant: "ghost", size: "sm" })}
                >
                  <span>View all in Notifications</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
