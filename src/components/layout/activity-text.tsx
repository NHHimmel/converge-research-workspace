import type { GroupActivityItem } from "@/modules/groups/types";

export type ActivityScope = "dashboard" | "group" | "project";

export function formatActivityAction(
  event: GroupActivityItem,
  scope: ActivityScope = "dashboard",
): string {
  const title =
    typeof event.metadata.title === "string" &&
    event.metadata.title.trim().length > 0
      ? event.metadata.title.trim()
      : null;
  const verb =
    typeof event.metadata.verb === "string" ? event.metadata.verb : null;

  switch (event.eventType) {
    case "member_joined":
      return "joined the group";
    case "paper_added":
      return title ? `added paper "${title}"` : "added a paper";
    case "thread_created":
      return title ? `started thread "${title}"` : "started a discussion thread";
    case "contribution_posted": {
      const threadTitle =
        typeof event.metadata.thread_title === "string" &&
        event.metadata.thread_title.trim().length > 0
          ? event.metadata.thread_title.trim()
          : null;
      if (threadTitle) {
        return scope === "dashboard"
          ? `posted a note in "${threadTitle}"`
          : `posted a contribution in "${threadTitle}"`;
      }
      return scope === "dashboard" ? "posted a note" : "posted a contribution";
    }
    case "project_updated":
      if (verb === "created") {
        if (title) {
          return `created project "${title}"`;
        }
        return scope === "project" ? "created this project" : "created a project";
      }
      if (title) {
        return scope === "project"
          ? `updated "${title}"`
          : `updated project "${title}"`;
      }
      return scope === "project"
        ? "updated project details"
        : "updated a project";
  }
}

export function ActivityEventText({
  event,
  scope = "dashboard",
}: {
  event: GroupActivityItem;
  scope?: ActivityScope;
}) {
  const action = formatActivityAction(event, scope);
  return (
    <>
      <strong className="font-semibold text-ink">
        {event.actorDisplayName}
      </strong>{" "}
      {action}
    </>
  );
}

export function NotificationTitleText({
  title,
  actorDisplayName,
}: {
  title: string;
  actorDisplayName: string;
}) {
  const trimmedActor = actorDisplayName.trim();
  if (
    trimmedActor.length > 0 &&
    title.startsWith(trimmedActor) &&
    (title.length === trimmedActor.length || /\s/.test(title[trimmedActor.length]!))
  ) {
    return (
      <>
        <strong className="font-semibold text-ink group-hover:text-crimson">
          {trimmedActor}
        </strong>
        {title.slice(trimmedActor.length)}
      </>
    );
  }
  return <>{title}</>;
}
