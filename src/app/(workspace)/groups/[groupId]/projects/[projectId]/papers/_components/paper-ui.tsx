import Link from "next/link";
import type { ReactNode } from "react";
import { ReadingStatusSelect } from "@/components/papers/reading-status-select";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ExternalLinkIcon, MessageSquareIcon } from "@/components/ui/icons";
import type { VerificationState } from "@/lib/validation/primitives";
import type {
  PaperListItemDTO,
  PaperMetadataSource,
} from "@/modules/papers/types";

export const VERIFICATION_LABELS: Record<VerificationState, string> = {
  provider_verified: "Verified",
  partial_unverified: "Partial",
  manual_unverified: "Manual",
  stale: "Outdated",
};

export const VERIFICATION_VARIANTS: Record<VerificationState, BadgeVariant> = {
  provider_verified: "success",
  partial_unverified: "warning",
  manual_unverified: "neutral",
  stale: "warning",
};

export const METADATA_SOURCE_LABELS: Record<PaperMetadataSource, string> = {
  crossref: "Crossref",
  openalex: "OpenAlex",
  semantic_scholar: "Semantic Scholar",
  arxiv: "arXiv",
  manual: "Manual",
};

export function isSafeExternalHttpUrl(
  rawUrl: string | null | undefined,
): string | null {
  if (!rawUrl) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.hostname.length === 0
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function VerificationBadge({ state }: { state: VerificationState }) {
  return (
    <Badge variant={VERIFICATION_VARIANTS[state]}>
      {VERIFICATION_LABELS[state]}
    </Badge>
  );
}

export interface PaperRowCardProps {
  paper: PaperListItemDTO;
  showProjectBadge?: boolean;
  actions?: ReactNode;
}

export function PaperRowCard({
  paper,
  showProjectBadge = false,
  actions,
}: PaperRowCardProps) {
  const safeExternalUrl = isSafeExternalHttpUrl(paper.canonicalUrl);
  const sourceLabel = METADATA_SOURCE_LABELS[paper.metadataSource];
  const discussionHref = `/groups/${paper.groupId}/projects/${paper.projectId}/papers/${paper.projectPaperId}`;

  return (
    <Card className="transition-all duration-150 hover:border-crimson-border hover:shadow-sm">
      <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-serif text-base font-semibold leading-snug text-ink">
              <Link
                href={discussionHref}
                className="transition-colors hover:text-crimson hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson"
              >
                {paper.title}
              </Link>
            </h3>
            <VerificationBadge state={paper.verificationState} />
            <Badge variant="neutral">{sourceLabel}</Badge>
            {showProjectBadge ? (
              <Link
                href={`/groups/${paper.groupId}/projects/${paper.projectId}/papers`}
                className="inline-flex items-center rounded-full border border-crimson-border bg-crimson-tint px-2.5 py-0.5 text-xs font-medium text-crimson-ink transition-colors hover:bg-crimson-tint-hover"
              >
                {paper.groupName} / {paper.projectTitle}
              </Link>
            ) : null}
          </div>

          <p className="text-sm text-muted">
            {paper.authorsSummary || "Authors not listed"}
            {paper.year ? ` (${paper.year})` : ""}
            {paper.venue ? ` · ${paper.venue}` : ""}
          </p>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <Link
              href={discussionHref}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:border-crimson-border hover:bg-crimson-tint hover:text-crimson tabular-nums"
            >
              <MessageSquareIcon className="h-3.5 w-3.5" />
              <span>
                {paper.threadCount}{" "}
                {paper.threadCount === 1 ? "thread" : "threads"}
              </span>
            </Link>
            {paper.doi ? (
              <span className="rounded bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-ink-secondary">
                DOI: {paper.doi}
              </span>
            ) : null}
            {paper.arxivId ? (
              <span className="rounded bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-ink-secondary">
                arXiv: {paper.arxivId}
              </span>
            ) : null}
            {safeExternalUrl ? (
              <a
                href={safeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:border-crimson-border hover:bg-crimson-tint hover:text-crimson"
              >
                <span>Source</span>
                <ExternalLinkIcon className="h-3 w-3" />
              </a>
            ) : null}
          </div>

          {paper.localSummaryNote ? (
            <p className="text-xs leading-relaxed text-muted">
              <span className="font-medium text-ink-secondary">Note:</span>{" "}
              {paper.localSummaryNote}
            </p>
          ) : null}

          {paper.localTags.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {paper.localTags.map((tag) => (
                <Badge key={tag} variant="neutral">
                  {tag}
                </Badge>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <ReadingStatusSelect
            groupId={paper.groupId}
            projectId={paper.projectId}
            projectPaperId={paper.projectPaperId}
            initialStatus={paper.myReadingStatus}
            compact
          />
          {actions}
        </div>
      </CardContent>
    </Card>
  );
}
