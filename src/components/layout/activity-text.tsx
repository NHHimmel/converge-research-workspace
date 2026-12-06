import type { GroupActivityItem } from "@/modules/groups/types";
import { LazyInlineMarkdownMath } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/lazy-markdown-content";

export type ActivityScope = "dashboard" | "group" | "project";

interface ActivityActionParts {
  prefix: string;
  richTitle?: string;
}

function getActivityActionParts(
  event: GroupActivityItem,
  scope: ActivityScope = "dashboard",
): ActivityActionParts {
  const title =
    typeof event.metadata.title === "string" &&
    event.metadata.title.trim().length > 0
      ? event.metadata.title.trim()
      : null;
  const verb =
    typeof event.metadata.verb === "string" ? event.metadata.verb : null;

  switch (event.eventType) {
    case "member_joined":
      return { prefix: "joined the group" };
    case "paper_added":
      return title
        ? { prefix: "added paper ", richTitle: title }
        : { prefix: "added a paper" };
    case "thread_created":
      return title
        ? { prefix: "started thread ", richTitle: title }
        : { prefix: "started a discussion thread" };
    case "contribution_posted": {
      const threadTitle =
        typeof event.metadata.thread_title === "string" &&
        event.metadata.thread_title.trim().length > 0
          ? event.metadata.thread_title.trim()
          : null;
      if (threadTitle) {
        return {
          prefix:
            scope === "dashboard"
              ? "posted a note in "
              : "posted a contribution in ",
          richTitle: threadTitle,
        };
      }
      return {
        prefix:
          scope === "dashboard" ? "posted a note" : "posted a contribution",
      };
    }
    case "project_updated":
      if (verb === "created") {
        if (title) {
          return { prefix: `created project "${title}"` };
        }
        return {
          prefix:
            scope === "project" ? "created this project" : "created a project",
        };
      }
      if (title) {
        return {
          prefix:
            scope === "project"
              ? `updated "${title}"`
              : `updated project "${title}"`,
        };
      }
      return {
        prefix:
          scope === "project" ? "updated project details" : "updated a project",
      };
  }
}

export function formatActivityAction(
  event: GroupActivityItem,
  scope: ActivityScope = "dashboard",
): string {
  const parts = getActivityActionParts(event, scope);
  return parts.richTitle ? `${parts.prefix}"${parts.richTitle}"` : parts.prefix;
}

export function ActivityEventText({
  event,
  scope = "dashboard",
}: {
  event: GroupActivityItem;
  scope?: ActivityScope;
}) {
  const { prefix, richTitle } = getActivityActionParts(event, scope);
  return (
    <>
      <strong className="font-semibold text-ink">
        {event.actorDisplayName}
      </strong>{" "}
      {prefix}
      {richTitle ? (
        <>
          &ldquo;
          <LazyInlineMarkdownMath content={richTitle} />
          &rdquo;
        </>
      ) : null}
    </>
  );
}

export function NotificationTitleText({
  title,
  actorDisplayName,
  eventType,
}: {
  title: string;
  actorDisplayName: string;
  eventType?: GroupActivityItem["eventType"];
}) {
  const trimmedActor = actorDisplayName.trim();
  const hasActorPrefix =
    trimmedActor.length > 0 &&
    title.startsWith(trimmedActor) &&
    (title.length === trimmedActor.length ||
      /\s/.test(title[trimmedActor.length]!));

  const rest = hasActorPrefix ? title.slice(trimmedActor.length) : title;
  const shouldRenderQuotedTitle =
    !eventType ||
    eventType === "thread_created" ||
    eventType === "contribution_posted" ||
    eventType === "paper_added";

  const quoteStart = shouldRenderQuotedTitle ? rest.indexOf('"') : -1;
  const quoteEnd = shouldRenderQuotedTitle ? rest.lastIndexOf('"') : -1;
  const hasQuotedSegment = quoteStart !== -1 && quoteEnd > quoteStart;

  const renderedRest = hasQuotedSegment ? (
    <>
      {rest.slice(0, quoteStart)}
      &ldquo;
      <LazyInlineMarkdownMath content={rest.slice(quoteStart + 1, quoteEnd)} />
      &rdquo;
      {rest.slice(quoteEnd + 1)}
    </>
  ) : (
    rest
  );

  if (hasActorPrefix) {
    return (
      <>
        <strong className="font-semibold text-ink group-hover:text-crimson">
          {trimmedActor}
        </strong>
        {renderedRest}
      </>
    );
  }
  return <>{renderedRest}</>;
}
