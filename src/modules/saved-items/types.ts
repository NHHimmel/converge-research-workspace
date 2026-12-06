import type { ErrorCode } from "@/lib/errors";
import type {
  ContributionType,
  EpistemicRole,
} from "@/lib/validation/primitives";

export { STARTER_SAVED_CATEGORY_NAMES } from "@/lib/supabase/database.types";
export type { StarterSavedCategoryName } from "@/lib/supabase/database.types";

export interface SavedCategoryDTO {
  id: string;
  name: string;
  isDefault: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SavedCategoryWithCountDTO extends SavedCategoryDTO {
  savedItemCount: number;
}

/**
 * Compact viewer-private saved item payload hydrated onto a discussion contribution.
 * Always strictly scoped to the currently authenticated viewer.
 */
export interface ContributionSavedItemDTO {
  id: string;
  categoryId: string;
  categoryName: string;
  title: string;
  summary: string;
  createdAt: string;
  updatedAt: string;
}

export interface SavedItemSourceAnchorDTO {
  pageNumber: number | null;
  sectionLabel: string | null;
  figureOrTableLabel: string | null;
}

/**
 * Full viewer-private saved item record returned by project overview and global /saved queries
 * as well as saveItem / updateSavedItem mutations.
 */
export interface SavedItemDTO {
  id: string;
  projectId: string;
  projectTitle: string;
  groupId: string;
  groupName: string;
  sourceContributionId: string;
  threadId: string;
  threadTitle: string;
  projectPaperId: string;
  paperId: string;
  paperTitle: string;
  categoryId: string;
  categoryName: string;
  title: string;
  summary: string;
  sourceAuthorDisplayName: string;
  sourceContributionType: ContributionType;
  sourceEpistemicRole: EpistemicRole;
  sourceAnchor: SavedItemSourceAnchorDTO;
  isSourceDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SavedItemProjectOptionDTO {
  projectId: string;
  projectTitle: string;
  groupId: string;
  groupName: string;
  savedItemCount: number;
}

export interface SavedItemFilterOptionsDTO {
  categories: SavedCategoryWithCountDTO[];
  projects: SavedItemProjectOptionDTO[];
  totalSavedCount: number;
}

export interface RemoveSavedItemResult {
  deleted: true;
  savedItemId: string;
  projectId: string;
  groupId: string;
  projectPaperId: string | null;
  sourceContributionId: string;
}

export type SavedItemActionResult<T = void> =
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
