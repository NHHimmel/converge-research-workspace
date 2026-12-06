import type { ErrorCode } from "@/lib/errors";

export interface SessionUser {
  userId: string;
  email: string | null;
  emailVerifiedAt: string | null;
}

export interface UserProfile {
  id: string;
  email: string;
  emailVerifiedAt: string | null;
  displayName: string;
  avatarUrl: string | null;
  shortBio: string | null;
  institution: string | null;
  academicLevel: string | null;
  researchInterests: string[];
  createdAt: string;
  updatedAt: string;
}

export type ActionResult<T = void> =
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
