"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireSession, type AuthAndDbClientLike } from "@/lib/authz/guards";
import { isSupabaseConfigured } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { createRequestId, logger } from "@/lib/logging/logger";
import { enforceRateLimit, RATE_LIMIT_PRESETS } from "@/lib/rate-limit/postgres";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { formatZodErrors } from "@/lib/validation/primitives";
import { buildAuthCallbackUrl } from "@/modules/auth/callback";
import {
  forgotPasswordSchema,
  onboardingSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  sanitizeNextPath,
  signInSchema,
  signUpSchema,
  updateProfileSchema,
} from "@/modules/auth/schemas";
import {
  getCurrentUserProfile,
  isMinimalProfileComplete,
  updateUserProfile,
  type UserProfileDbClientLike,
} from "@/modules/auth/service";
import type { ActionResult, UserProfile } from "@/modules/auth/types";

const safeInviteParamSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,256}$/);

function getFormString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" ? value : undefined;
}

function getOptionalSafeInvite(formData: FormData): string | undefined {
  const raw = getFormString(formData, "invite");
  if (!raw || raw.trim().length === 0) {
    return undefined;
  }
  const parsed = safeInviteParamSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

async function applyAuthRateLimit(
  action: string,
  requestId: string,
): Promise<void> {
  const hasAdminKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  if (!isSupabaseConfigured() || !hasAdminKey) {
    return;
  }

  const headerStore = await headers();
  const forwardedFor = headerStore.get("x-forwarded-for");
  const firstIp = forwardedFor?.split(",")[0]?.trim();
  const realIp = headerStore.get("x-real-ip")?.trim();
  const clientIp =
    (firstIp && firstIp.length > 0 ? firstIp : null) ??
    (realIp && realIp.length > 0 ? realIp : null) ??
    "unknown";

  try {
    await enforceRateLimit(`auth:${action}:${clientIp}`, RATE_LIMIT_PRESETS.auth);
  } catch (err) {
    if (err instanceof AppError && err.code === "RATE_LIMITED") {
      throw err;
    }
    logger.warn("Auth rate limit check failed", {
      requestId,
      action,
      error: err,
    });
  }
}

async function getSafeRequestHeaders(): Promise<Pick<Headers, "get"> | null> {
  try {
    return await headers();
  } catch {
    return null;
  }
}

function isSupabaseRateLimitError(error: {
  status?: number;
  code?: string;
  message?: string;
}): boolean {
  if (error.status === 429) {
    return true;
  }
  const code = (error.code ?? "").toLowerCase();
  if (
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit"
  ) {
    return true;
  }
  const message = (error.message ?? "").toLowerCase();
  return (
    message.includes("rate limit") ||
    message.includes("too many requests") ||
    message.includes("for security purposes, you can only request this after")
  );
}

function formatSupabaseRateLimitMessage(
  error: {
    code?: string;
    message?: string;
  },
  fallback: string,
): string {
  const rawMessage = error.message?.trim() ?? "";
  if (
    rawMessage.length > 0 &&
    /for security purposes,\s*you can only request this after/i.test(rawMessage)
  ) {
    return rawMessage;
  }
  if ((error.code ?? "").toLowerCase() === "over_email_send_rate_limit") {
    return fallback;
  }
  return rawMessage.length > 0 ? rawMessage : fallback;
}

function mapActionError(
  err: unknown,
  fallbackMessage: string,
): ActionResult<never> {
  if (err instanceof AppError) {
    const fieldErrors =
      err.details && typeof err.details === "object"
        ? (err.details as Record<string, string[]>)
        : undefined;
    return {
      ok: false,
      error: err.code === "INTERNAL_ERROR" ? fallbackMessage : err.message,
      ...(fieldErrors ? { fieldErrors } : {}),
      code: err.code,
    };
  }
  return {
    ok: false,
    error: fallbackMessage,
    code: "INTERNAL_ERROR",
  };
}

export async function signUpAction(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "signUpAction" });

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: "Authentication service is not configured.",
      code: "INTERNAL_ERROR",
    };
  }

  const parsed = signUpSchema.safeParse({
    email: getFormString(formData, "email"),
    password: getFormString(formData, "password"),
    displayName: getFormString(formData, "displayName"),
    invite: getFormString(formData, "invite"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check your registration details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  let redirectTarget: string | null = null;

  try {
    await applyAuthRateLimit("signup", requestId);

    const nextAfterVerify = parsed.data.invite
      ? `/onboarding?invite=${encodeURIComponent(parsed.data.invite)}`
      : "/onboarding";

    const requestHeaders = await getSafeRequestHeaders();
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        data: {
          display_name: parsed.data.displayName,
        },
        emailRedirectTo: buildAuthCallbackUrl(nextAfterVerify, requestHeaders),
      },
    });

    if (error) {
      log.warn("Supabase signUp returned an error", {
        status: error.status,
        code: error.code,
      });

      if (isSupabaseRateLimitError(error)) {
        return {
          ok: false,
          error: formatSupabaseRateLimitMessage(
            error,
            "Email rate limit reached. Please wait a few minutes before requesting another verification email, or sign in if you already created an account.",
          ),
          code: "RATE_LIMITED",
        };
      }

      return {
        ok: false,
        error: error.message?.trim() || "Unable to create account.",
        code:
          error.status !== undefined && error.status >= 500
            ? "INTERNAL_ERROR"
            : "VALIDATION_ERROR",
      };
    }

    if (data.session && data.user?.email_confirmed_at) {
      redirectTarget = nextAfterVerify;
    } else {
      const params = new URLSearchParams({ email: parsed.data.email });
      if (parsed.data.invite) {
        params.set("invite", parsed.data.invite);
      }
      redirectTarget = `/auth/verify-email?${params.toString()}`;
    }
  } catch (err) {
    log.error("signUpAction failed", { error: err });
    return mapActionError(err, "Unable to create account right now.");
  }

  redirect(redirectTarget);
}

export async function signInAction(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "signInAction" });

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: "Authentication service is not configured.",
      code: "INTERNAL_ERROR",
    };
  }

  const parsed = signInSchema.safeParse({
    email: getFormString(formData, "email"),
    password: getFormString(formData, "password"),
    invite: getFormString(formData, "invite"),
    next: getFormString(formData, "next"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please enter a valid email and password.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  let redirectTarget: string | null = null;

  try {
    await applyAuthRateLimit("signin", requestId);

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });

    if (error || !data.user) {
      if (error?.status === 429) {
        return {
          ok: false,
          error: "Too many sign-in attempts. Please try again later.",
          code: "RATE_LIMITED",
        };
      }

      const errorText = (error?.message ?? "").toLowerCase();
      if (
        error?.code === "email_not_confirmed" ||
        errorText.includes("email not confirmed")
      ) {
        return {
          ok: false,
          error:
            "Please verify your email address before signing in. Check your inbox or request a new verification link.",
          code: "FORBIDDEN",
        };
      }

      return {
        ok: false,
        error: "Invalid email or password.",
        code: "UNAUTHENTICATED",
      };
    }

    const profile = await getCurrentUserProfile(
      data.user.id,
      supabase as unknown as UserProfileDbClientLike,
    );

    const inviteFallback = parsed.data.invite
      ? `/invitations/${encodeURIComponent(parsed.data.invite)}`
      : "/dashboard";

    if (!isMinimalProfileComplete(profile)) {
      const onboardingParams = new URLSearchParams();
      if (parsed.data.invite) {
        onboardingParams.set("invite", parsed.data.invite);
      } else if (parsed.data.next) {
        onboardingParams.set(
          "next",
          sanitizeNextPath(parsed.data.next, "/dashboard"),
        );
      }
      const query = onboardingParams.toString();
      redirectTarget = query ? `/onboarding?${query}` : "/onboarding";
    } else {
      redirectTarget = sanitizeNextPath(parsed.data.next, inviteFallback);
    }

    revalidatePath("/", "layout");
  } catch (err) {
    log.error("signInAction failed", { error: err });
    return mapActionError(err, "Unable to sign in right now.");
  }

  redirect(redirectTarget);
}

export async function signOutAction(): Promise<void> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "signOutAction" });

  if (isSupabaseConfigured()) {
    try {
      const supabase = await createServerSupabaseClient();
      await supabase.auth.signOut();
      revalidatePath("/", "layout");
    } catch (err) {
      log.warn("signOutAction encountered an error", { error: err });
    }
  }

  redirect("/auth/signin");
}

export async function resendVerificationAction(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "resendVerificationAction",
  });

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: "Authentication service is not configured.",
      code: "INTERNAL_ERROR",
    };
  }

  const parsed = resendVerificationSchema.safeParse({
    email: getFormString(formData, "email"),
    invite: getFormString(formData, "invite"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please enter a valid email address.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    await applyAuthRateLimit("resend", requestId);

    const requestHeaders = await getSafeRequestHeaders();
    const emailRedirectTo = parsed.data.invite
      ? buildAuthCallbackUrl(
          `/onboarding?invite=${encodeURIComponent(parsed.data.invite)}`,
          requestHeaders,
        )
      : buildAuthCallbackUrl("/dashboard", requestHeaders);

    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: parsed.data.email,
      options: {
        emailRedirectTo,
      },
    });

    if (error) {
      log.warn("Supabase resend verification returned an error", {
        status: error.status,
        code: error.code,
        message: error.message,
      });

      if (isSupabaseRateLimitError(error)) {
        return {
          ok: false,
          error: formatSupabaseRateLimitMessage(
            error,
            "Email rate limit reached. Please wait a few minutes before requesting another verification link.",
          ),
          code: "RATE_LIMITED",
        };
      }

      return {
        ok: false,
        error:
          error.message?.trim() ||
          "Unable to resend verification email right now.",
        code:
          error.status !== undefined && error.status >= 500
            ? "INTERNAL_ERROR"
            : "VALIDATION_ERROR",
      };
    }

    return {
      ok: true,
      message:
        "If an unverified account exists for this email, a new verification link has been sent.",
    };
  } catch (err) {
    log.error("resendVerificationAction failed", { error: err });
    return mapActionError(
      err,
      "Unable to resend verification email right now.",
    );
  }
}

export async function requestPasswordResetAction(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "requestPasswordResetAction",
  });

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: "Authentication service is not configured.",
      code: "INTERNAL_ERROR",
    };
  }

  const parsed = forgotPasswordSchema.safeParse({
    email: getFormString(formData, "email"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please enter a valid email address.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    await applyAuthRateLimit("forgot-password", requestId);

    const requestHeaders = await getSafeRequestHeaders();
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.resetPasswordForEmail(
      parsed.data.email,
      {
        redirectTo: buildAuthCallbackUrl("/update-password", requestHeaders),
      },
    );

    if (error) {
      log.warn("Supabase resetPasswordForEmail returned an error", {
        status: error.status,
        code: error.code,
        message: error.message,
      });

      if (isSupabaseRateLimitError(error)) {
        return {
          ok: false,
          error: formatSupabaseRateLimitMessage(
            error,
            "Email rate limit reached. Please wait a few minutes before requesting another password reset link.",
          ),
          code: "RATE_LIMITED",
        };
      }

      return {
        ok: false,
        error:
          error.message?.trim() ||
          "Unable to send password reset email right now.",
        code:
          error.status !== undefined && error.status >= 500
            ? "INTERNAL_ERROR"
            : "VALIDATION_ERROR",
      };
    }

    return {
      ok: true,
      message:
        "If an account exists for this email, a password reset link has been sent.",
    };
  } catch (err) {
    log.error("requestPasswordResetAction failed", { error: err });
    return mapActionError(
      err,
      "Unable to process password reset request right now.",
    );
  }
}

async function performPasswordUpdate(
  actionName: string,
  formData: FormData,
): Promise<ActionResult> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: actionName });

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: "Authentication service is not configured.",
      code: "INTERNAL_ERROR",
    };
  }

  const parsed = resetPasswordSchema.safeParse({
    password: getFormString(formData, "password"),
    confirmPassword: getFormString(formData, "confirmPassword"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check your new password.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  let redirectTarget: string | null = null;

  try {
    const supabase = await createServerSupabaseClient();
    await requireSession({
      client: supabase as unknown as AuthAndDbClientLike,
    });

    const { error } = await supabase.auth.updateUser({
      password: parsed.data.password,
    });

    if (error) {
      log.warn("Supabase updateUser password failed", {
        status: error.status,
        code: error.code,
        message: error.message,
      });

      if (isSupabaseRateLimitError(error)) {
        return {
          ok: false,
          error: formatSupabaseRateLimitMessage(
            error,
            "Email rate limit reached. Please wait a few minutes before requesting another password reset link.",
          ),
          code: "RATE_LIMITED",
        };
      }

      return {
        ok: false,
        error: error.message?.trim() || "Unable to update password.",
        code:
          error.status !== undefined && error.status >= 500
            ? "INTERNAL_ERROR"
            : "VALIDATION_ERROR",
      };
    }

    revalidatePath("/", "layout");
    redirectTarget = "/dashboard";
  } catch (err) {
    if (err instanceof AppError && err.code === "UNAUTHENTICATED") {
      return {
        ok: false,
        error:
          "Your password reset session has expired or is invalid. Please request a new reset link.",
        code: "UNAUTHENTICATED",
      };
    }
    log.error(`${actionName} failed`, { error: err });
    return mapActionError(err, "Unable to update password right now.");
  }

  redirect(redirectTarget);
}

export async function updatePasswordAction(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return performPasswordUpdate("updatePasswordAction", formData);
}

export async function resetPasswordAction(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return performPasswordUpdate("resetPasswordAction", formData);
}

export async function completeOnboardingAction(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    action: "completeOnboardingAction",
  });

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: "Authentication service is not configured.",
      code: "INTERNAL_ERROR",
    };
  }

  const parsed = onboardingSchema.safeParse({
    displayName: getFormString(formData, "displayName"),
    shortBio: getFormString(formData, "shortBio"),
    institution: getFormString(formData, "institution"),
    academicLevel: getFormString(formData, "academicLevel"),
    researchInterests: getFormString(formData, "researchInterests"),
    avatarUrl: getFormString(formData, "avatarUrl"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check your profile details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  let redirectTarget: string | null = null;

  try {
    const supabase = await createServerSupabaseClient();
    const session = await requireSession({
      client: supabase as unknown as AuthAndDbClientLike,
    });

    await updateUserProfile(
      session.userId,
      parsed.data,
      supabase as unknown as UserProfileDbClientLike,
    );

    const invite = getOptionalSafeInvite(formData);
    const nextRaw = getFormString(formData, "next");
    redirectTarget = invite
      ? `/invitations/${encodeURIComponent(invite)}`
      : sanitizeNextPath(nextRaw, "/dashboard");

    revalidatePath("/onboarding");
    revalidatePath("/dashboard");
    revalidatePath("/settings");
  } catch (err) {
    log.error("completeOnboardingAction failed", { error: err });
    return mapActionError(err, "Unable to save onboarding profile right now.");
  }

  redirect(redirectTarget);
}

export async function updateProfileAction(
  _prevState: ActionResult<UserProfile> | null,
  formData: FormData,
): Promise<ActionResult<UserProfile>> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, action: "updateProfileAction" });

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: "Authentication service is not configured.",
      code: "INTERNAL_ERROR",
    };
  }

  const parsed = updateProfileSchema.safeParse({
    displayName: getFormString(formData, "displayName"),
    shortBio: getFormString(formData, "shortBio"),
    institution: getFormString(formData, "institution"),
    academicLevel: getFormString(formData, "academicLevel"),
    researchInterests: getFormString(formData, "researchInterests"),
    avatarUrl: getFormString(formData, "avatarUrl"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check your profile details.",
      fieldErrors: formatZodErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const supabase = await createServerSupabaseClient();
    const session = await requireSession({
      client: supabase as unknown as AuthAndDbClientLike,
    });

    const updated = await updateUserProfile(
      session.userId,
      parsed.data,
      supabase as unknown as UserProfileDbClientLike,
    );

    revalidatePath("/settings");
    revalidatePath("/dashboard");

    return {
      ok: true,
      data: updated,
      message: "Profile updated.",
    };
  } catch (err) {
    log.error("updateProfileAction failed", { error: err });
    return mapActionError(err, "Unable to update profile right now.");
  }
}
