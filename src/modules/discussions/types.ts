import type { ErrorCode } from "@/lib/errors";
import type {
  CandidateType,
  ContributionType,
  EpistemicRole,
} from "@/lib/validation/primitives";

export const THREAD_EDIT_WINDOW_MS = 15 * 60 * 1000;

export function isWithinThreadEditWindow(
  createdAtIso: string,
  nowMs: number = Date.now(),
): boolean {
  const createdMs = Date.parse(createdAtIso);
  if (Number.isNaN(createdMs)) {
    return false;
  }
  return nowMs - createdMs <= THREAD_EDIT_WINDOW_MS;
}

export interface DiscussionAuthorDTO {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface ThreadListItemDTO {
  id: string;
  projectId: string;
  projectPaperId: string;
  title: string;
  isResolved: boolean;
  createdBy: DiscussionAuthorDTO;
  contributionCount: number;
  hasPeerContribution: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectThreadListItemDTO extends ThreadListItemDTO {
  paperTitle: string;
  paperYear: number | null;
}

export interface ContributionAnchorDTO {
  pageNumber: number | null;
  sectionLabel: string | null;
  figureOrTableLabel: string | null;
  passageQuote: string | null;
}

export interface ContributionPromotionSummaryDTO {
  id: string;
  candidateType: CandidateType;
  title: string;
}

export interface ContributionItemDTO {
  id: string;
  threadId: string;
  parentId: string | null;
  author: DiscussionAuthorDTO;
  contributionType: ContributionType;
  epistemicRole: EpistemicRole;
  body: string;
  anchor: ContributionAnchorDTO;
  isEdited: boolean;
  editedAt: string | null;
  isDeleted: boolean;
  deletedAt: string | null;
  createdAt: string;
  promotions: ContributionPromotionSummaryDTO[];
}

export interface RootContributionDTO extends ContributionItemDTO {
  parentId: null;
  replies: ContributionItemDTO[];
}

export interface PromotedCandidateDTO {
  id: string;
  projectId: string;
  sourceContributionId: string;
  threadId: string;
  threadTitle: string;
  projectPaperId: string;
  paperTitle: string;
  candidateType: CandidateType;
  title: string;
  summary: string;
  createdBy: DiscussionAuthorDTO;
  sourceAuthorDisplayName: string;
  sourceContributionType: ContributionType;
  sourceEpistemicRole: EpistemicRole;
  sourceAnchor: {
    pageNumber: number | null;
    sectionLabel: string | null;
    figureOrTableLabel: string | null;
  };
  createdAt: string;
  updatedAt: string;
}

export interface DeletePromotedCandidateResult {
  deleted: true;
  candidateId: string;
  projectId: string;
  groupId: string;
}

export type DiscussionActionResult<T = void> =
  | {
      ok: true;
      data?: T;
      message?: string;
    }
  | {
      ok: false;
      error: string;
      fieldErrors?: Record<string, string[]>;
      code?: ErrorCode;
    };
