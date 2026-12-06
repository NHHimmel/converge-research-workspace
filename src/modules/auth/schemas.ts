import { z } from "zod";
import {
  boundedString,
  emailSchema,
  safeHttpUrlSchema,
} from "@/lib/validation/primitives";

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const SAFE_INVITE_TOKEN_REGEX = /^[A-Za-z0-9_-]{1,256}$/;

const optionalInviteTokenSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (val === null || val === undefined) {
      return undefined;
    }
    const trimmed = val.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  })
  .refine(
    (val) => val === undefined || SAFE_INVITE_TOKEN_REGEX.test(val),
    "Invalid invitation token format",
  );

const optionalNextPathInputSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (val === null || val === undefined) {
      return undefined;
    }
    const trimmed = val.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  })
  .refine(
    (val) => val === undefined || val.length <= 2048,
    "Redirect path is too long",
  );

function newPasswordSchema(minLength: number) {
  return z
    .string()
    .min(
      minLength,
      minLength === 1
        ? "Password is required"
        : `Password must be at least ${minLength} characters`,
    )
    .max(128, "Password must be at most 128 characters")
    .refine((val) => !val.includes("\0"), {
      message: "Password must not contain NUL bytes",
    });
}

function optionalNullableBoundedString(max: number) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((val) => (val === null || val === undefined ? null : val))
    .refine((val) => val === null || !val.includes("\0"), {
      message: "Value must not contain NUL bytes",
    })
    .transform((val) => {
      if (val === null) {
        return null;
      }
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    })
    .refine((val) => val === null || val.length <= max, {
      message: `Must be at most ${max} characters`,
    });
}

const optionalAvatarUrlSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (val === null || val === undefined) {
      return null;
    }
    const trimmed = val.trim();
    return trimmed.length === 0 ? null : trimmed;
  })
  .superRefine((val, ctx) => {
    if (val === null) {
      return;
    }
    const parsed = safeHttpUrlSchema.safeParse(val);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: issue.message,
        });
      }
      return;
    }
    try {
      const url = new URL(parsed.data);
      if (url.protocol !== "https:" || url.hostname.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Avatar URL must use https://",
        });
      }
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Avatar URL must use https://",
      });
    }
  });

const researchInterestsSchema = z
  .union([z.string(), z.array(z.string()), z.null(), z.undefined()])
  .superRefine((val, ctx) => {
    if (typeof val === "string" && val.includes("\0")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Research interests must not contain NUL bytes",
      });
    }
    if (Array.isArray(val) && val.some((item) => item.includes("\0"))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Research interests must not contain NUL bytes",
      });
    }
  })
  .transform((val): string[] => {
    if (val === null || val === undefined) {
      return [];
    }
    const rawItems = Array.isArray(val) ? val : val.split(",");
    const deduped: string[] = [];
    const seen = new Set<string>();
    for (const rawItem of rawItems) {
      const trimmed = rawItem.trim();
      if (trimmed.length === 0) {
        continue;
      }
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(trimmed);
      }
    }
    return deduped;
  })
  .pipe(
    z
      .array(
        z
          .string()
          .min(1)
          .max(40, "Each research interest must be at most 40 characters"),
      )
      .max(10, "At most 10 research interests are allowed"),
  );

export const signUpSchema = z.object({
  email: emailSchema,
  password: newPasswordSchema(8),
  displayName: boundedString(1, 80),
  invite: optionalInviteTokenSchema,
});

export type SignUpInput = z.infer<typeof signUpSchema>;

export const signInSchema = z.object({
  email: emailSchema,
  password: newPasswordSchema(1),
  invite: optionalInviteTokenSchema,
  next: optionalNextPathInputSchema,
});

export type SignInInput = z.infer<typeof signInSchema>;

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: newPasswordSchema(8),
    confirmPassword: z
      .string()
      .min(1, "Please confirm your password")
      .max(128, "Password must be at most 128 characters")
      .refine((val) => !val.includes("\0"), {
        message: "Password must not contain NUL bytes",
      }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const resendVerificationSchema = z.object({
  email: emailSchema,
  invite: optionalInviteTokenSchema,
});

export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;

const profileFieldsShape = {
  displayName: boundedString(1, 80),
  shortBio: optionalNullableBoundedString(300),
  institution: optionalNullableBoundedString(120),
  academicLevel: optionalNullableBoundedString(80),
  researchInterests: researchInterestsSchema,
  avatarUrl: optionalAvatarUrlSchema,
};

export const onboardingSchema = z.object(profileFieldsShape);
export type OnboardingInput = z.input<typeof onboardingSchema>;
export type ParsedOnboardingInput = z.output<typeof onboardingSchema>;

export const updateProfileSchema = z.object(profileFieldsShape);
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;
export type ParsedUpdateProfileInput = z.output<typeof updateProfileSchema>;

function isSafeRelativeAppPath(candidate: string): boolean {
  if (candidate.length === 0 || candidate.length > 2048) {
    return false;
  }
  if (CONTROL_CHAR_REGEX.test(candidate)) {
    return false;
  }
  if (!candidate.startsWith("/") || candidate.startsWith("//")) {
    return false;
  }
  if (candidate.includes("\\")) {
    return false;
  }
  if (/^\/(%2f|%5c)/i.test(candidate)) {
    return false;
  }

  try {
    const parsed = new URL(candidate, "https://app.local");
    return (
      parsed.origin === "https://app.local" &&
      parsed.username === "" &&
      parsed.password === "" &&
      parsed.pathname.startsWith("/") &&
      !parsed.pathname.startsWith("//")
    );
  } catch {
    return false;
  }
}

/**
 * Strictly allows single-leading-slash relative app paths (e.g. `/dashboard`, `/invitations/...`).
 * Rejects protocol-relative URLs (`//`), absolute URLs (`http:`, `https:`), `javascript:`,
 * backslashes (`\`), control characters, or any path not starting with a single `/`.
 */
export function sanitizeNextPath(
  raw: string | null | undefined,
  fallback = "/dashboard",
): string {
  const safeFallback = isSafeRelativeAppPath(fallback.trim())
    ? fallback.trim()
    : "/dashboard";

  if (typeof raw !== "string") {
    return safeFallback;
  }

  const trimmed = raw.trim();
  if (!isSafeRelativeAppPath(trimmed)) {
    return safeFallback;
  }

  const parsed = new URL(trimmed, "https://app.local");
  const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  return isSafeRelativeAppPath(normalized) ? normalized : safeFallback;
}
