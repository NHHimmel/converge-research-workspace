import { z } from "zod";
import {
  boundedString,
  candidateTypeSchema,
  contributionTypeSchema,
  epistemicRoleSchema,
  paginationQuerySchema,
  uuidSchema,
} from "@/lib/validation/primitives";

function optionalBoundedText(max: number) {
  return z
    .union([
      z.undefined(),
      z.null(),
      z
        .string()
        .refine((val) => !val.includes("\0"), {
          message: "Value must not contain NUL bytes",
        })
        .transform((val) => val.trim())
        .refine((val) => val.length <= max, {
          message: `Must be at most ${max} characters`,
        })
        .transform((val) => (val.length === 0 ? null : val)),
    ])
    .optional()
    .transform((val) => val ?? null);
}

function emptyStringToUndefined<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(
    (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
    schema.optional(),
  );
}

const optionalUuid = z
  .union([
    z.undefined(),
    z.null(),
    z
      .string()
      .transform((val) => val.trim())
      .transform((val) => (val.length === 0 ? null : val))
      .pipe(uuidSchema.nullable()),
  ])
  .optional()
  .transform((val) => val ?? null);

function optionalInt(min: number, max: number) {
  return z
    .union([
      z.undefined(),
      z.null(),
      z
        .string()
        .transform((val) => val.trim())
        .transform((val) => (val.length === 0 ? null : Number(val)))
        .pipe(
          z
            .number({ invalid_type_error: "Must be a valid integer" })
            .int("Must be an integer")
            .min(min, `Must be at least ${min}`)
            .max(max, `Must be at most ${max}`)
            .nullable(),
        ),
      z
        .number()
        .int("Must be an integer")
        .min(min, `Must be at least ${min}`)
        .max(max, `Must be at most ${max}`),
    ])
    .optional()
    .transform((val) => val ?? null);
}

export {
  isWithinThreadEditWindow,
  THREAD_EDIT_WINDOW_MS,
} from "@/modules/discussions/types";

export const createThreadSchema = z.object({
  title: boundedString(1, 200),
});

export type CreateThreadInput = z.input<typeof createThreadSchema>;

export const updateThreadTitleSchema = z.object({
  title: boundedString(1, 200),
});

export type UpdateThreadTitleInput = z.input<typeof updateThreadTitleSchema>;

export const updateThreadSchema = z
  .object({
    title: boundedString(1, 200).optional(),
    isResolved: z.boolean().optional(),
  })
  .refine((val) => val.title !== undefined || val.isResolved !== undefined, {
    message: "At least one field must be provided",
  });

export type UpdateThreadInput = z.input<typeof updateThreadSchema>;

export const postContributionSchema = z.object({
  parentId: optionalUuid,
  contributionType: contributionTypeSchema,
  epistemicRole: epistemicRoleSchema,
  body: boundedString(1, 8000),
  pageNumber: optionalInt(1, 100000),
  sectionLabel: optionalBoundedText(120),
  figureOrTableLabel: optionalBoundedText(120),
  passageQuote: optionalBoundedText(2000),
});

export type PostContributionInput = z.input<typeof postContributionSchema>;

export const editContributionSchema = z.object({
  contributionType: contributionTypeSchema,
  epistemicRole: epistemicRoleSchema,
  body: boundedString(1, 8000),
  pageNumber: optionalInt(1, 100000),
  sectionLabel: optionalBoundedText(120),
  figureOrTableLabel: optionalBoundedText(120),
  passageQuote: optionalBoundedText(2000),
});

export type EditContributionInput = z.input<typeof editContributionSchema>;

export const softDeleteContributionSchema = z.object({
  reason: optionalBoundedText(500),
});

export type SoftDeleteContributionInput = z.input<
  typeof softDeleteContributionSchema
>;

export const promoteContributionSchema = z.object({
  candidateType: candidateTypeSchema,
  title: boundedString(1, 200),
  summary: boundedString(1, 2000),
});

export type PromoteContributionInput = z.input<typeof promoteContributionSchema>;

export const listPaperThreadsQuerySchema = paginationQuerySchema;

export type ListPaperThreadsQuery = z.input<typeof listPaperThreadsQuerySchema>;

export const listProjectThreadsQuerySchema = paginationQuerySchema.extend({
  paper: emptyStringToUndefined(uuidSchema),
  type: emptyStringToUndefined(contributionTypeSchema),
});

export type ListProjectThreadsQuery = z.input<
  typeof listProjectThreadsQuerySchema
>;

export const listThreadContributionsQuerySchema = paginationQuerySchema.extend({
  type: emptyStringToUndefined(contributionTypeSchema),
  epistemic: emptyStringToUndefined(epistemicRoleSchema),
});

export type ListThreadContributionsQuery = z.input<
  typeof listThreadContributionsQuerySchema
>;

export const listPromotedCandidatesQuerySchema = paginationQuerySchema.extend({
  candidateType: emptyStringToUndefined(candidateTypeSchema),
});

export type ListPromotedCandidatesQuery = z.input<
  typeof listPromotedCandidatesQuerySchema
>;
