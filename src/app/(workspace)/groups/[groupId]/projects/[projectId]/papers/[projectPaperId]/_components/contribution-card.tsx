"use client";

import { lazy, Suspense, useId, useState } from "react";
import { AvatarInitials } from "@/components/layout/avatar-initials";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmActionForm } from "@/components/ui/confirm-action-form";
import { FormField, Textarea } from "@/components/ui/field";
import type { GroupRole } from "@/lib/validation/primitives";
import { softDeleteContributionAction } from "@/modules/discussions/actions";
import type {
  ContributionAnchorDTO,
  ContributionItemDTO,
  RootContributionDTO,
} from "@/modules/discussions/types";
import { ContributionComposer } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/contribution-composer";
import {
  CandidateTypeBadge,
  ContributionTypeBadge,
  EpistemicRoleBadge,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/discussion-badges";
import { LazyMarkdownMathContent } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/lazy-markdown-content";

const LazyEditContributionForm = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/contribution-forms"
  ).then((mod) => ({ default: mod.EditContributionForm })),
);

const LazyPromoteContributionForm = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/contribution-forms"
  ).then((mod) => ({ default: mod.PromoteContributionForm })),
);

export interface ContributionCardProps {
  contribution: RootContributionDTO;
  groupId: string;
  projectId: string;
  projectPaperId: string;
  currentUserId: string;
  myRole: GroupRole;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatAnchorParts(anchor: ContributionAnchorDTO): string[] {
  const parts: string[] = [];
  if (anchor.pageNumber !== null) {
    parts.push(`p. ${anchor.pageNumber}`);
  }
  if (anchor.sectionLabel) {
    const trimmed = anchor.sectionLabel.trim();
    parts.push(
      /^sec(tion)?\b/i.test(trimmed) ? trimmed : `Sec ${trimmed}`,
    );
  }
  if (anchor.figureOrTableLabel) {
    parts.push(anchor.figureOrTableLabel.trim());
  }
  return parts;
}

interface ContributionEntryProps {
  item: ContributionItemDTO;
  isRoot: boolean;
  groupId: string;
  projectId: string;
  projectPaperId: string;
  currentUserId: string;
  myRole: GroupRole;
  isReplying?: boolean;
  onToggleReply?: () => void;
}

function ContributionEntry({
  item,
  isRoot,
  groupId,
  projectId,
  projectPaperId,
  currentUserId,
  myRole,
  isReplying = false,
  onToggleReply,
}: ContributionEntryProps) {
  const [mode, setMode] = useState<"view" | "edit" | "promote">("view");
  const deleteReasonId = useId();

  const isAuthor = item.author.id === currentUserId;
  const isModerator = myRole === "owner" || myRole === "admin";
  const canDelete = !item.isDeleted && (isAuthor || isModerator);
  const isModeratingPeer = isModerator && !isAuthor;

  if (item.isDeleted) {
    return (
      <div
        id={`contribution-${item.id}`}
        className="rounded-md border border-border bg-canvas px-3.5 py-2.5 text-xs text-muted italic"
      >
        <span>Note removed.</span>
        {item.deletedAt ? (
          <span className="ml-2 not-italic text-muted/80">
            ({formatTimestamp(item.deletedAt)})
          </span>
        ) : null}
      </div>
    );
  }

  const anchorParts = formatAnchorParts(item.anchor);

  return (
    <div id={`contribution-${item.id}`} className="space-y-2.5 scroll-mt-20">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <AvatarInitials
            displayName={item.author.displayName}
            avatarUrl={item.author.avatarUrl}
            size="sm"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-medium text-ink">
                {item.author.displayName}
              </span>
              <span className="text-xs text-muted tabular-nums">
                {formatTimestamp(item.createdAt)}
              </span>
              {item.isEdited ? (
                <Badge variant="neutral">Edited</Badge>
              ) : null}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <ContributionTypeBadge type={item.contributionType} />
              <EpistemicRoleBadge role={item.epistemicRole} />
            </div>
          </div>
        </div>
      </div>

      {anchorParts.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-muted">
          <span className="rounded bg-surface-subtle px-2 py-0.5 font-mono text-ink-secondary">
            {anchorParts.join(" · ")}
          </span>
        </div>
      ) : null}

      {item.anchor.passageQuote ? (
        <blockquote className="border-l-2 border-border-strong bg-canvas px-3 py-2 text-xs leading-relaxed text-ink-secondary whitespace-pre-line">
          {item.anchor.passageQuote}
        </blockquote>
      ) : null}

      <LazyMarkdownMathContent content={item.body} />

      {item.promotions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {item.promotions.map((promotion) => (
            <span
              key={promotion.id}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2 py-1 text-xs text-ink"
            >
              <CandidateTypeBadge type={promotion.candidateType} />
              <span className="font-medium">{promotion.title}</span>
            </span>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {isRoot && onToggleReply ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onToggleReply}
          >
            {isReplying ? "Close reply" : "Reply"}
          </Button>
        ) : null}

        {isAuthor ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setMode((prev) => (prev === "edit" ? "view" : "edit"))}
          >
            {mode === "edit" ? "Close edit" : "Edit"}
          </Button>
        ) : null}

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() =>
            setMode((prev) => (prev === "promote" ? "view" : "promote"))
          }
        >
          {mode === "promote" ? "Close" : "Save Gap/Idea"}
        </Button>

        {canDelete ? (
          <ConfirmActionForm
            triggerLabel="Delete"
            triggerVariant="ghost"
            triggerSize="sm"
            triggerClassName="text-red-700 hover:bg-red-50 hover:text-red-800"
            title="Delete note?"
            description={
              isModeratingPeer
                ? "Removes this note's content while keeping any replies."
                : "Removes your note's content while keeping any replies."
            }
            confirmLabel="Delete note"
            confirmPendingLabel="Deleting..."
            action={softDeleteContributionAction}
            hiddenFields={{
              groupId,
              projectId,
              projectPaperId,
              contributionId: item.id,
            }}
          >
            {isModeratingPeer ? (
              <div className="space-y-2">
                <Alert variant="warning">
                  Moderator deletion: this action is recorded in the group audit
                  log.
                </Alert>
                <FormField
                  htmlFor={deleteReasonId}
                  label="Moderation reason (optional)"
                >
                  <Textarea
                    id={deleteReasonId}
                    name="reason"
                    rows={2}
                    maxLength={500}
                    placeholder="Optional note for the audit log..."
                  />
                </FormField>
              </div>
            ) : null}
          </ConfirmActionForm>
        ) : null}
      </div>

      {mode === "edit" ? (
        <Suspense
          fallback={
            <div className="mt-3 rounded-md border border-border bg-canvas p-3.5 text-xs text-muted">
              Loading editor...
            </div>
          }
        >
          <LazyEditContributionForm
            item={item}
            groupId={groupId}
            projectId={projectId}
            projectPaperId={projectPaperId}
            onCancel={() => setMode("view")}
            onSuccess={() => setMode("view")}
          />
        </Suspense>
      ) : null}

      {mode === "promote" ? (
        <Suspense
          fallback={
            <div className="mt-3 rounded-md border border-border bg-canvas p-3.5 text-xs text-muted">
              Loading form...
            </div>
          }
        >
          <LazyPromoteContributionForm
            item={item}
            groupId={groupId}
            projectId={projectId}
            onCancel={() => setMode("view")}
            onSuccess={() => setMode("view")}
          />
        </Suspense>
      ) : null}
    </div>
  );
}

export function ContributionCard({
  contribution,
  groupId,
  projectId,
  projectPaperId,
  currentUserId,
  myRole,
}: ContributionCardProps) {
  const [isReplying, setIsReplying] = useState(false);

  return (
    <article className="rounded-lg border border-border bg-surface p-5 shadow-2xs space-y-4">
      <ContributionEntry
        item={contribution}
        isRoot
        groupId={groupId}
        projectId={projectId}
        projectPaperId={projectPaperId}
        currentUserId={currentUserId}
        myRole={myRole}
        isReplying={isReplying}
        onToggleReply={() => setIsReplying((prev) => !prev)}
      />

      {isReplying && !contribution.isDeleted ? (
        <div className="border-l-2 border-border pl-4">
          <ContributionComposer
            groupId={groupId}
            projectId={projectId}
            projectPaperId={projectPaperId}
            threadId={contribution.threadId}
            parentId={contribution.id}
            onCancel={() => setIsReplying(false)}
            onSuccess={() => setIsReplying(false)}
          />
        </div>
      ) : null}

      {contribution.replies.length > 0 ? (
        <div className="space-y-3 border-l-2 border-border pl-4 pt-1">
          {contribution.replies.map((reply) => (
            <div
              key={reply.id}
              className="rounded-md border border-border bg-canvas/70 p-3.5"
            >
              <ContributionEntry
                item={reply}
                isRoot={false}
                groupId={groupId}
                projectId={projectId}
                projectPaperId={projectPaperId}
                currentUserId={currentUserId}
                myRole={myRole}
              />
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}
