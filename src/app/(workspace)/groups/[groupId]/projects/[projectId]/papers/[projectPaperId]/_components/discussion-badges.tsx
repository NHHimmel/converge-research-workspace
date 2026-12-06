import type { ReactNode } from "react";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import type {
  ContributionType,
  EpistemicRole,
} from "@/lib/validation/primitives";

export const CONTRIBUTION_TYPE_LABELS: Record<ContributionType, string> = {
  question: "Question",
  insight: "Insight",
  observation: "Observation",
  critique: "Critique",
  limitation: "Limitation",
  research_gap_candidate: "Research Gap",
  resource: "Resource",
};

export const CONTRIBUTION_TYPE_OPTIONS: ReadonlyArray<{
  value: ContributionType;
  label: string;
}> = [
  { value: "question", label: "Question" },
  { value: "insight", label: "Insight" },
  { value: "observation", label: "Observation" },
  { value: "critique", label: "Critique" },
  { value: "limitation", label: "Limitation" },
  { value: "research_gap_candidate", label: "Research Gap" },
  { value: "resource", label: "Resource" },
];

const CONTRIBUTION_TYPE_VARIANTS: Record<ContributionType, BadgeVariant> = {
  question: "accent",
  insight: "success",
  observation: "neutral",
  critique: "warning",
  limitation: "danger",
  research_gap_candidate: "accent",
  resource: "neutral",
};

export const EPISTEMIC_ROLE_LABELS: Record<EpistemicRole, string> = {
  evidence: "Evidence",
  interpretation: "Interpretation",
  hypothesis: "Hypothesis",
};

export const EPISTEMIC_ROLE_DESCRIPTIONS: Record<EpistemicRole, string> = {
  evidence: "Reported data, table, or quote",
  interpretation: "Analysis of what findings mean",
  hypothesis: "Testable idea or next step",
};

export const EPISTEMIC_ROLE_OPTIONS: ReadonlyArray<{
  value: EpistemicRole;
  label: string;
  description: string;
}> = [
  {
    value: "evidence",
    label: EPISTEMIC_ROLE_LABELS.evidence,
    description: EPISTEMIC_ROLE_DESCRIPTIONS.evidence,
  },
  {
    value: "interpretation",
    label: EPISTEMIC_ROLE_LABELS.interpretation,
    description: EPISTEMIC_ROLE_DESCRIPTIONS.interpretation,
  },
  {
    value: "hypothesis",
    label: EPISTEMIC_ROLE_LABELS.hypothesis,
    description: EPISTEMIC_ROLE_DESCRIPTIONS.hypothesis,
  },
];

const EPISTEMIC_ROLE_CLASSES: Record<EpistemicRole, string> = {
  evidence: "border-emerald-300 bg-emerald-50 text-emerald-950",
  interpretation: "border-crimson-border bg-crimson-tint text-crimson-ink",
  hypothesis: "border-amber-300 bg-amber-50 text-amber-950",
};

function ContributionTypeIcon({ type }: { type: ContributionType }): ReactNode {
  const common = {
    className: "h-3 w-3",
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.5",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  switch (type) {
    case "question":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6" />
          <path d="M6.4 6.2a1.7 1.7 0 0 1 3.2.6c0 1.1-1.6 1.4-1.6 2.5" />
          <circle cx="8" cy="11.8" r="0.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case "insight":
      return (
        <svg {...common}>
          <path d="M8 2v2M8 12v2M3.8 3.8l1.4 1.4M10.8 10.8l1.4 1.4M2 8h2M12 8h2M3.8 12.2l1.4-1.4M10.8 5.2l1.4-1.4" />
          <circle cx="8" cy="8" r="2.2" />
        </svg>
      );
    case "observation":
      return (
        <svg {...common}>
          <path d="M1.8 8s2.4-4 6.2-4 6.2 4 6.2 4-2.4 4-6.2 4-6.2-4-6.2-4Z" />
          <circle cx="8" cy="8" r="1.8" />
        </svg>
      );
    case "critique":
      return (
        <svg {...common}>
          <path d="M8 2v12M3 5h10M4.5 5l-1.5 4h3l-1.5-4ZM11.5 5l-1.5 4h3l-1.5-4Z" />
        </svg>
      );
    case "limitation":
      return (
        <svg {...common}>
          <path d="M8 2.2 14 13H2L8 2.2Z" />
          <path d="M8 6.5v3" />
          <circle cx="8" cy="11.2" r="0.6" fill="currentColor" stroke="none" />
        </svg>
      );
    case "research_gap_candidate":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.5" />
          <path d="M8 5v6M5 8h6" />
        </svg>
      );
    case "resource":
      return (
        <svg {...common}>
          <path d="M4 2.5h5.5L13 6v7.5H4v-11Z" />
          <path d="M9.5 2.5V6H13" />
        </svg>
      );
  }
}

function EpistemicRoleIcon({ role }: { role: EpistemicRole }): ReactNode {
  const common = {
    className: "h-3 w-3",
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.5",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  switch (role) {
    case "evidence":
      return (
        <svg {...common}>
          <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
          <path d="m5.3 8.2 1.9 1.9 3.6-4" />
        </svg>
      );
    case "interpretation":
      return (
        <svg {...common}>
          <path d="M3 4.5h10M3 8h7M3 11.5h5" />
          <circle cx="12" cy="11" r="1.5" />
        </svg>
      );
    case "hypothesis":
      return (
        <svg {...common}>
          <path d="M6 2.5h4M7 2.5v3.2l-3.4 6.1A1.2 1.2 0 0 0 4.6 13.5h6.8a1.2 1.2 0 0 0 1-1.7L9 5.7V2.5" />
        </svg>
      );
  }
}

export function ContributionTypeBadge({ type }: { type: ContributionType }) {
  return (
    <Badge
      variant={CONTRIBUTION_TYPE_VARIANTS[type]}
      icon={<ContributionTypeIcon type={type} />}
    >
      {CONTRIBUTION_TYPE_LABELS[type]}
    </Badge>
  );
}

export function EpistemicRoleBadge({ role }: { role: EpistemicRole }) {
  return (
    <Badge
      variant="neutral"
      className={EPISTEMIC_ROLE_CLASSES[role]}
      icon={<EpistemicRoleIcon role={role} />}
    >
      {EPISTEMIC_ROLE_LABELS[role]}
    </Badge>
  );
}

export function ThreadStatusBadge({ isResolved }: { isResolved: boolean }) {
  return (
    <Badge
      variant={isResolved ? "success" : "neutral"}
      icon={
        isResolved ? (
          <svg
            className="h-3 w-3"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="8" cy="8" r="6" />
            <path d="m5.5 8.2 1.7 1.7 3.3-3.6" />
          </svg>
        ) : (
          <svg
            className="h-3 w-3"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="8" cy="8" r="6" />
            <circle cx="8" cy="8" r="1.5" fill="currentColor" stroke="none" />
          </svg>
        )
      }
    >
      {isResolved ? "Resolved" : "Open"}
    </Badge>
  );
}
