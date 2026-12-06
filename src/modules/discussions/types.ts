import type { ErrorCode } from "@/lib/errors";
import type {
  ContributionType,
  EpistemicRole,
} from "@/lib/validation/primitives";
import type { ContributionSavedItemDTO } from "@/modules/saved-items/types";

export type { ContributionSavedItemDTO };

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

export interface ToggleUpvoteResult {
  upvoted: boolean;
  upvoteCount: number;
  contributionId: string;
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
  upvoteCount: number;
  viewerHasUpvoted: boolean;
  /** Strictly private to the authenticated viewer; null when not saved by viewer. */
  viewerSavedItem: ContributionSavedItemDTO | null;
}

export interface RootContributionDTO extends ContributionItemDTO {
  parentId: null;
  replies: ContributionItemDTO[];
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
