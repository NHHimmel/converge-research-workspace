import "server-only";

import {
  requireSession,
  type AuthAndDbClientLike,
} from "@/lib/authz/guards";
import { isSupabaseConfigured } from "@/lib/env";
import {
  internalError,
  notFoundError,
  validationError,
} from "@/lib/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { formatZodErrors, uuidSchema } from "@/lib/validation/primitives";
import {
  updateProfileSchema,
  type UpdateProfileInput,
} from "@/modules/auth/schemas";
import type { SessionUser, UserProfile } from "@/modules/auth/types";

const USER_PROFILE_COLUMNS =
  "id, email, email_verified_at, display_name, avatar_url, short_bio, institution, academic_level, research_interests, created_at, updated_at";

export interface UserProfileQueryResult<T> {
  data: T | null;
  error: unknown;
}

export interface UserProfileSelectChain {
  eq(column: string, value: string): UserProfileSelectChain;
  maybeSingle(): PromiseLike<UserProfileQueryResult<Record<string, unknown>>>;
}

export interface UserProfileUpdateChain {
  eq(column: string, value: string): {
    select(columns: string): {
      maybeSingle(): PromiseLike<UserProfileQueryResult<Record<string, unknown>>>;
    };
  };
}

export interface UserProfileDbClientLike {
  from(table: string): {
    select(columns: string): UserProfileSelectChain;
    update(values: Record<string, unknown>): UserProfileUpdateChain;
  };
}

function mapUserRowToProfile(row: Record<string, unknown>): UserProfile {
  if (typeof row.id !== "string" || typeof row.email !== "string") {
    throw internalError("Malformed user profile record");
  }

  return {
    id: row.id,
    email: row.email,
    emailVerifiedAt:
      typeof row.email_verified_at === "string" ? row.email_verified_at : null,
    displayName: typeof row.display_name === "string" ? row.display_name : "",
    avatarUrl: typeof row.avatar_url === "string" ? row.avatar_url : null,
    shortBio: typeof row.short_bio === "string" ? row.short_bio : null,
    institution: typeof row.institution === "string" ? row.institution : null,
    academicLevel:
      typeof row.academic_level === "string" ? row.academic_level : null,
    researchInterests: Array.isArray(row.research_interests)
      ? row.research_interests.filter(
          (item): item is string => typeof item === "string",
        )
      : [],
    createdAt: typeof row.created_at === "string" ? row.created_at : "",
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : "",
  };
}

/**
 * Reads the user's own row from `public.users` (`id = userId`) and maps it to `UserProfile`.
 */
export async function getCurrentUserProfile(
  userId: string,
  client?: UserProfileDbClientLike,
): Promise<UserProfile | null> {
  const parsedId = uuidSchema.safeParse(userId);
  if (!parsedId.success) {
    throw validationError("Invalid user ID");
  }

  const db =
    client ??
    ((await createServerSupabaseClient()) as unknown as UserProfileDbClientLike);

  const { data, error } = await db
    .from("users")
    .select(USER_PROFILE_COLUMNS)
    .eq("id", parsedId.data)
    .maybeSingle();

  if (error) {
    throw internalError("Failed to fetch user profile");
  }

  if (!data) {
    return null;
  }

  return mapUserRowToProfile(data);
}

/**
 * Returns the authenticated session user or `null` when Supabase is unconfigured
 * or the visitor is unauthenticated. Never throws.
 */
export async function getOptionalSessionUser(
  client?: AuthAndDbClientLike,
): Promise<SessionUser | null> {
  if (!client && !isSupabaseConfigured()) {
    return null;
  }

  try {
    const session = await requireSession(client ? { client } : undefined);
    return {
      userId: session.userId,
      email: session.email,
      emailVerifiedAt: session.emailVerifiedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Validates and updates ONLY mutable profile columns on `public.users` (`eq('id', userId)`).
 * Never touches `email` or `email_verified_at`.
 */
export async function updateUserProfile(
  userId: string,
  input: UpdateProfileInput,
  client?: UserProfileDbClientLike,
): Promise<UserProfile> {
  const parsedId = uuidSchema.safeParse(userId);
  if (!parsedId.success) {
    throw validationError("Invalid user ID");
  }

  const parsedInput = updateProfileSchema.safeParse(input);
  if (!parsedInput.success) {
    throw validationError(
      "Invalid profile input",
      formatZodErrors(parsedInput.error),
    );
  }

  const db =
    client ??
    ((await createServerSupabaseClient()) as unknown as UserProfileDbClientLike);

  const updatePayload: Record<string, unknown> = {
    display_name: parsedInput.data.displayName,
    avatar_url: parsedInput.data.avatarUrl,
    short_bio: parsedInput.data.shortBio,
    institution: parsedInput.data.institution,
    academic_level: parsedInput.data.academicLevel,
    research_interests: parsedInput.data.researchInterests,
  };

  const { data, error } = await db
    .from("users")
    .update(updatePayload)
    .eq("id", parsedId.data)
    .select(USER_PROFILE_COLUMNS)
    .maybeSingle();

  if (error) {
    throw internalError("Failed to update user profile");
  }

  if (!data) {
    throw notFoundError("User profile not found");
  }

  return mapUserRowToProfile(data);
}

/**
 * Checks whether the minimal onboarding requirement (`displayName`) is satisfied.
 */
export function isMinimalProfileComplete(
  profile: Pick<UserProfile, "displayName"> | null | undefined,
): boolean {
  return Boolean(profile && profile.displayName.trim().length > 0);
}
