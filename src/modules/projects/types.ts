import type { ErrorCode } from "@/lib/errors";
import type { GroupRole, ProjectStatus } from "@/lib/validation/primitives";
import type {
  GroupActivityItem,
  PeerMemberProfile,
} from "@/modules/groups/types";

export interface ProjectListItem {
  id: string;
  groupId: string;
  groupName: string | null;
  createdByUserId: string;
  title: string;
  description: string | null;
  status: ProjectStatus;
  paperCount: number;
  threadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDetail {
  id: string;
  groupId: string;
  groupName: string;
  createdByUserId: string;
  title: string;
  description: string | null;
  researchObjectives: string | null;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectOverview {
  project: ProjectDetail;
  myRole: GroupRole;
  paperCount: number;
  threadCount: number;
  recentActivity: GroupActivityItem[];
  membersPreview: PeerMemberProfile[];
}

export type ProjectActionResult<T = void> =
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
