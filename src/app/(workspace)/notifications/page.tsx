import Link from "next/link";
import { redirect } from "next/navigation";
import { NotificationTitleText } from "@/components/layout/activity-text";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, ErrorState } from "@/components/layout/states";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";
import {
  segmentedContainerClasses,
  segmentedItemClasses,
} from "@/components/ui/segmented-control";
import { SubmitButton } from "@/components/ui/submit-button";
import { getOptionalSessionUser } from "@/modules/auth/service";
import { listPendingInvitesForVerifiedUser } from "@/modules/groups/service";
import type { UserPendingInviteItem } from "@/modules/groups/types";
import {
  acceptInvitationFromTrayAction,
  declineInvitationFromTrayAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/modules/notifications/actions";
import {
  countUnreadNotifications,
  listNotifications,
} from "@/modules/notifications/service";

export const dynamic = "force-dynamic";

interface NotificationsPageProps {
  searchParams: Promise<{
    unread?: string;
    cursor?: string;
    error?: string;
  }>;
}

function buildNotificationsHref(params: {
  unreadOnly?: boolean;
  cursor?: string;
}): string {
  const search = new URLSearchParams();
  if (params.unreadOnly) {
    search.set("unread", "1");
  }
  if (params.cursor) {
    search.set("cursor", params.cursor);
  }
  const qs = search.toString();
  return qs ? `/notifications?${qs}` : "/notifications";
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export default async function NotificationsPage({
  searchParams,
}: NotificationsPageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin?next=%2Fnotifications");
  }

  const { unread: rawUnread, cursor, error: queryError } = await searchParams;
  const unreadOnly = rawUnread === "1" || rawUnread === "true";

  const [notificationsResult, unreadCountResult, invitesResult] =
    await Promise.allSettled([
      listNotifications(session.userId, {
        unreadOnly,
        ...(cursor ? { cursor } : {}),
        limit: 20,
      }),
      countUnreadNotifications(session.userId),
      listPendingInvitesForVerifiedUser(
        session.userId,
        session.email,
        session.emailVerifiedAt,
      ),
    ]);

  const notificationsPage =
    notificationsResult.status === "fulfilled"
      ? notificationsResult.value
      : null;
  const notificationsLoadError = notificationsResult.status === "rejected";
  const unreadCount =
    unreadCountResult.status === "fulfilled" ? unreadCountResult.value : 0;
  const pendingInvites: UserPendingInviteItem[] =
    invitesResult.status === "fulfilled" ? invitesResult.value : [];

  const currentListHref = buildNotificationsHref({
    unreadOnly,
    cursor,
  });

  async function markReadFormAction(formData: FormData) {
    "use server";
    const res = await markNotificationReadAction(formData);
    if (!res.ok) {
      redirect(
        `${currentListHref}${currentListHref.includes("?") ? "&" : "?"}error=${encodeURIComponent(res.error)}`,
      );
    }
  }

  async function markAllReadFormAction() {
    "use server";
    const res = await markAllNotificationsReadAction();
    if (!res.ok) {
      redirect(
        `${currentListHref}${currentListHref.includes("?") ? "&" : "?"}error=${encodeURIComponent(res.error)}`,
      );
    }
  }

  async function acceptInviteFormAction(formData: FormData) {
    "use server";
    const res = await acceptInvitationFromTrayAction(formData);
    if (!res.ok) {
      redirect(
        `${currentListHref}${currentListHref.includes("?") ? "&" : "?"}error=${encodeURIComponent(res.error)}`,
      );
    }
    if (res.data?.groupId) {
      redirect(`/groups/${res.data.groupId}`);
    }
  }

  async function declineInviteFormAction(formData: FormData) {
    "use server";
    const res = await declineInvitationFromTrayAction(formData);
    if (!res.ok) {
      redirect(
        `${currentListHref}${currentListHref.includes("?") ? "&" : "?"}error=${encodeURIComponent(res.error)}`,
      );
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Group updates and pending invitations."
        badge={
          unreadCount > 0 ? (
            <Badge variant="accent" dot>
              {unreadCount} unread
            </Badge>
          ) : undefined
        }
        actions={
          unreadCount > 0 ? (
            <form action={markAllReadFormAction}>
              <SubmitButton
                variant="secondary"
                size="sm"
                pendingLabel="Marking all read..."
              >
                Mark all read
              </SubmitButton>
            </form>
          ) : undefined
        }
      />

      {queryError ? (
        <Alert variant="error" title="Action could not be completed">
          {queryError}
        </Alert>
      ) : null}

      {pendingInvites.length > 0 ? (
        <section aria-labelledby="pending-invitations-heading">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle id="pending-invitations-heading" as="h2">
                Pending group invitations ({pendingInvites.length})
              </CardTitle>
              <CardDescription>
                Private group invitations sent to your verified account email.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              <ul className="divide-y divide-border rounded-md border border-border bg-canvas/60">
                {pendingInvites.map((invite) => (
                  <li
                    key={invite.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-ink">
                          {invite.groupName}
                        </p>
                        <Badge
                          variant={
                            invite.role === "admin" ? "accent" : "neutral"
                          }
                          dot
                        >
                          {invite.role === "admin" ? "Admin" : "Member"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        Invited by{" "}
                        <strong className="font-semibold text-ink">
                          {invite.inviterDisplayName}
                        </strong>{" "}
                        · Expires{" "}
                        <span className="tabular-nums">
                          {formatDate(invite.expiresAt)}
                        </span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <form action={acceptInviteFormAction}>
                        <input
                          type="hidden"
                          name="invitationId"
                          value={invite.id}
                        />
                        <SubmitButton
                          variant="primary"
                          size="sm"
                          pendingLabel="Accepting..."
                        >
                          Accept
                        </SubmitButton>
                      </form>
                      <form action={declineInviteFormAction}>
                        <input
                          type="hidden"
                          name="invitationId"
                          value={invite.id}
                        />
                        <SubmitButton
                          variant="secondary"
                          size="sm"
                          pendingLabel="Declining..."
                        >
                          Decline
                        </SubmitButton>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </section>
      ) : null}

      <section aria-label="Notification history" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div
            role="navigation"
            aria-label="Filter notifications"
            className={segmentedContainerClasses()}
          >
            <Link
              href={buildNotificationsHref({ unreadOnly: false })}
              aria-current={!unreadOnly ? "page" : undefined}
              className={segmentedItemClasses(!unreadOnly)}
            >
              All
            </Link>
            <Link
              href={buildNotificationsHref({ unreadOnly: true })}
              aria-current={unreadOnly ? "page" : undefined}
              className={segmentedItemClasses(unreadOnly)}
            >
              Unread{unreadCount > 0 ? ` (${unreadCount})` : ""}
            </Link>
          </div>
        </div>

        {notificationsLoadError || !notificationsPage ? (
          <ErrorState
            title="Unable to load notifications"
            description="Something went wrong while loading your notification history. Please refresh and try again."
          />
        ) : notificationsPage.items.length === 0 ? (
          <EmptyState
            title={
              unreadOnly
                ? "No unread notifications"
                : "No notifications yet"
            }
            description={
              unreadOnly
                ? "You have read all recent updates across your research groups."
                : "New member joins, project updates, paper additions, and discussion activity will appear here."
            }
            action={
              unreadOnly ? (
                <Link
                  href="/notifications"
                  className={buttonClasses({
                    variant: "secondary",
                    size: "sm",
                  })}
                >
                  View all notifications
                </Link>
              ) : (
                <Link
                  href="/dashboard"
                  className={buttonClasses({
                    variant: "secondary",
                    size: "sm",
                  })}
                >
                  Back to Dashboard
                </Link>
              )
            }
          />
        ) : (
          <div className="space-y-4">
            <div className="space-y-2.5">
              {notificationsPage.items.map((item) => (
                <Card
                  key={item.id}
                  className={[
                    "transition-all duration-150 hover:border-crimson-border hover:shadow-sm",
                    item.isRead
                      ? "bg-surface"
                      : "border-crimson-border bg-crimson-tint/50",
                  ].join(" ")}
                >
                  <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        aria-hidden="true"
                        className={[
                          "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                          item.isRead ? "bg-border-strong" : "bg-crimson",
                        ].join(" ")}
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={item.targetHref}
                            className="group line-clamp-2 text-sm font-normal leading-normal text-ink transition-colors hover:text-crimson hover:underline"
                          >
                            <NotificationTitleText
                              title={item.title}
                              actorDisplayName={item.actorDisplayName}
                              eventType={item.eventType}
                            />
                          </Link>
                          {!item.isRead ? (
                            <Badge variant="accent">Unread</Badge>
                          ) : null}
                        </div>
                        <p className="text-xs text-muted">
                          {item.groupName}
                          {item.createdAt ? (
                            <>
                              {" · "}
                              <span className="tabular-nums">
                                {formatDate(item.createdAt)}
                              </span>
                            </>
                          ) : null}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 pl-5 sm:pl-0">
                      {!item.isRead ? (
                        <form action={markReadFormAction}>
                          <input
                            type="hidden"
                            name="notificationId"
                            value={item.id}
                          />
                          <SubmitButton
                            variant="ghost"
                            size="sm"
                            pendingLabel="Marking..."
                          >
                            Mark read
                          </SubmitButton>
                        </form>
                      ) : null}
                      <Link
                        href={item.targetHref}
                        className={buttonClasses({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        <span>Open</span>
                        <ChevronRightIcon className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

            {cursor || notificationsPage.hasMore ? (
              <div className="flex items-center justify-between border-t border-border pt-4">
                {cursor ? (
                  <Link
                    href={buildNotificationsHref({ unreadOnly })}
                    className={buttonClasses({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    <ChevronLeftIcon className="h-3.5 w-3.5" />
                    <span>Previous</span>
                  </Link>
                ) : (
                  <span />
                )}
                {notificationsPage.hasMore && notificationsPage.nextCursor ? (
                  <Link
                    href={buildNotificationsHref({
                      unreadOnly,
                      cursor: notificationsPage.nextCursor,
                    })}
                    className={buttonClasses({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    <span>Next</span>
                    <ChevronRightIcon className="h-3.5 w-3.5" />
                  </Link>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
