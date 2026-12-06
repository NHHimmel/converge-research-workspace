import { z } from "zod";

export const uuidSchema = z.string().uuid("Invalid UUID format");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(320, "Email must be at most 320 characters")
  .email("Invalid email address")
  .refine((val) => !val.includes("\0"), {
    message: "Email must not contain NUL bytes",
  });

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

export const safeHttpUrlSchema = z
  .string()
  .trim()
  .min(1, "URL is required")
  .max(2048, "URL must be at most 2048 characters")
  .refine((val) => !CONTROL_CHAR_REGEX.test(val), {
    message: "URL must not contain control characters",
  })
  .refine((val) => {
    try {
      const parsed = new URL(val);
      return (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        parsed.hostname.length > 0
      );
    } catch {
      return false;
    }
  }, "URL must use http:// or https://");

/**
 * Creates a trimmed string schema that rejects NUL (\0) bytes and enforces [min, max] length.
 */
export function boundedString(min: number, max: number) {
  return z
    .string()
    .refine((val) => !val.includes("\0"), {
      message: "Value must not contain NUL bytes",
    })
    .transform((val) => val.trim())
    .refine((val) => val.length >= min, {
      message: min === 1 ? "Value is required" : `Must be at least ${min} characters`,
    })
    .refine((val) => val.length <= max, {
      message: `Must be at most ${max} characters`,
    });
}

export const paginationQuerySchema = z.object({
  cursor: z
    .string()
    .trim()
    .min(1, "Cursor must not be empty")
    .max(512, "Cursor is too long")
    .optional(),
  limit: z.coerce
    .number()
    .int("Limit must be an integer")
    .min(1, "Limit must be at least 1")
    .max(50, "Limit must be at most 50")
    .default(20),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const groupRoleSchema = z.enum(["owner", "admin", "member"]);
export type GroupRole = z.infer<typeof groupRoleSchema>;

export const projectStatusSchema = z.enum([
  "exploring",
  "literature_review",
  "research_planning",
  "experimentation",
  "completed",
]);
export type ProjectStatus = z.infer<typeof projectStatusSchema>;

export const readingStatusSchema = z.enum(["unread", "reading", "read", "reviewed"]);
export type ReadingStatus = z.infer<typeof readingStatusSchema>;

export const contributionTypeSchema = z.enum([
  "question",
  "insight",
  "observation",
  "critique",
  "limitation",
  "research_gap_candidate",
  "resource",
]);
export type ContributionType = z.infer<typeof contributionTypeSchema>;

export const epistemicRoleSchema = z.enum(["evidence", "interpretation", "hypothesis"]);
export type EpistemicRole = z.infer<typeof epistemicRoleSchema>;

export const verificationStateSchema = z.enum([
  "provider_verified",
  "partial_unverified",
  "manual_unverified",
  "stale",
]);
export type VerificationState = z.infer<typeof verificationStateSchema>;

export const candidateTypeSchema = z.enum(["research_gap", "research_idea"]);
export type CandidateType = z.infer<typeof candidateTypeSchema>;

/**
 * Formats Zod validation issues into a field -> messages map for error envelopes.
 */
export function formatZodErrors(error: z.ZodError): Record<string, string[]> {
  const formatted: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
    const bucket = formatted[key];
    if (bucket) {
      bucket.push(issue.message);
    } else {
      formatted[key] = [issue.message];
    }
  }
  return formatted;
}
