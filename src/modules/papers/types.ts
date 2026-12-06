import type { ErrorCode } from "@/lib/errors";
import type {
  GroupRole,
  ReadingStatus,
  VerificationState,
} from "@/lib/validation/primitives";

export type PaperVisibilityScope = "public_cached" | "group_private";

export type PaperMetadataSource =
  | "crossref"
  | "openalex"
  | "semantic_scholar"
  | "arxiv"
  | "manual";

export type ReadingStatusBadgeVariant =
  | "neutral"
  | "accent"
  | "success"
  | "warning"
  | "danger";

export const READING_STATUS_LABELS: Record<ReadingStatus, string> = {
  unread: "Unread",
  reading: "Reading",
  read: "Read",
  reviewed: "Reviewed",
};

export const READING_STATUS_VARIANTS: Record<
  ReadingStatus,
  ReadingStatusBadgeVariant
> = {
  unread: "neutral",
  reading: "accent",
  read: "success",
  reviewed: "success",
};

export interface PaperListItemDTO {
  projectPaperId: string;
  paperId: string;
  projectId: string;
  projectTitle: string;
  groupId: string;
  groupName: string;
  title: string;
  authorsSummary: string;
  year: number | null;
  venue: string | null;
  doi: string | null;
  arxivId: string | null;
  canonicalUrl: string | null;
  visibilityScope: PaperVisibilityScope;
  metadataSource: PaperMetadataSource;
  verificationState: VerificationState;
  localTags: string[];
  localSummaryNote: string | null;
  myReadingStatus: ReadingStatus;
  threadCount: number;
  addedAt: string;
}

export interface ProjectPaperDetailDTO {
  projectPaperId: string;
  paperId: string;
  projectId: string;
  projectTitle: string;
  groupId: string;
  groupName: string;
  myRole: GroupRole;
  title: string;
  authors: string[];
  authorsSummary: string;
  abstract: string | null;
  year: number | null;
  venue: string | null;
  doi: string | null;
  arxivId: string | null;
  canonicalUrl: string | null;
  keywords: string[];
  visibilityScope: PaperVisibilityScope;
  metadataSource: PaperMetadataSource;
  verificationState: VerificationState;
  localSummaryNote: string | null;
  localTags: string[];
  myReadingStatus: ReadingStatus;
  threadCount: number;
  addedAt: string;
}

export interface UpdateReadingStatusResult {
  projectPaperId: string;
  projectId: string;
  groupId: string;
  status: ReadingStatus;
  updatedAt: string;
}

export interface WritableProjectOption {
  id: string;
  groupId: string;
  groupName: string;
  title: string;
}

export interface AddPaperResult {
  projectPaperId: string;
  paperId: string;
  projectId: string;
  groupId: string;
  title: string;
}

export interface RemovePaperResult {
  removed: true;
  projectPaperId: string;
  projectId: string;
  groupId: string;
}

export interface UpdateProjectPaperResult {
  projectPaperId: string;
  projectId: string;
  groupId: string;
  paperId: string;
  localSummaryNote: string | null;
  localTags: string[];
  updatedAt: string;
}

export type PaperActionResult<T = void> =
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
