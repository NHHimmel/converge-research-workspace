import { z } from "zod";
import {
  boundedString,
  paginationQuerySchema,
  readingStatusSchema,
  safeHttpUrlSchema,
  uuidSchema,
  verificationStateSchema,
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

function optionalSearchQuerySchema(max: number) {
  return z.preprocess(
    (val) => {
      if (typeof val !== "string") {
        return val === undefined || val === null ? undefined : val;
      }
      const trimmed = val.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    },
    boundedString(1, max).optional(),
  );
}

interface StringListSchemaOptions {
  label: string;
  maxItems: number;
  maxItemLength: number;
  splitOnNewline: boolean;
}

function optionalStringListSchema({
  label,
  maxItems,
  maxItemLength,
  splitOnNewline,
}: StringListSchemaOptions) {
  const splitter = splitOnNewline ? /[,\n]/ : ",";

  return z
    .union([z.string(), z.array(z.string()), z.null(), z.undefined()])
    .superRefine((val, ctx) => {
      if (typeof val === "string" && val.includes("\0")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} must not contain NUL bytes`,
        });
      }
      if (Array.isArray(val) && val.some((item) => item.includes("\0"))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} must not contain NUL bytes`,
        });
      }
    })
    .transform((val): string[] => {
      if (val === null || val === undefined) {
        return [];
      }
      const rawItems = Array.isArray(val) ? val : val.split(splitter);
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
            .max(
              maxItemLength,
              `Each entry in ${label.toLowerCase()} must be at most ${maxItemLength} characters`,
            ),
        )
        .max(
          maxItems,
          `At most ${maxItems} ${label.toLowerCase()} entries are allowed`,
        ),
    )
    .optional()
    .transform((val) => val ?? []);
}

const optionalYearSchema = z.preprocess(
  (val) => {
    if (val === undefined || val === null) {
      return null;
    }
    if (typeof val === "string") {
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    }
    return val;
  },
  z
    .union([
      z.null(),
      z.coerce
        .number()
        .int("Year must be an integer")
        .min(1400, "Year must be at least 1400")
        .max(2100, "Year must be at most 2100"),
    ])
    .optional()
    .transform((val) => val ?? null),
);

const optionalCanonicalUrlSchema = z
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
    }
  })
  .optional()
  .transform((val) => val ?? null);

export const resolvePaperInputSchema = z.object({
  query: boundedString(1, 2048),
  projectId: emptyStringToUndefined(uuidSchema),
});

export type ResolvePaperInput = z.infer<typeof resolvePaperInputSchema>;

export const addCanonicalPaperSchema = z.object({
  mode: z.literal("canonical"),
  paperId: uuidSchema,
  localSummaryNote: optionalBoundedText(1000),
  localTags: optionalStringListSchema({
    label: "Local tags",
    maxItems: 10,
    maxItemLength: 40,
    splitOnNewline: false,
  }),
});

export type AddCanonicalPaperInput = z.input<typeof addCanonicalPaperSchema>;

export const addManualPaperSchema = z.object({
  mode: z.literal("manual"),
  title: boundedString(1, 500),
  authors: optionalStringListSchema({
    label: "Authors",
    maxItems: 100,
    maxItemLength: 160,
    splitOnNewline: true,
  }),
  year: optionalYearSchema,
  venue: optionalBoundedText(300),
  abstract: optionalBoundedText(15000),
  canonicalUrl: optionalCanonicalUrlSchema,
  doi: optionalBoundedText(256),
  arxivId: optionalBoundedText(128),
  keywords: optionalStringListSchema({
    label: "Keywords",
    maxItems: 30,
    maxItemLength: 80,
    splitOnNewline: true,
  }),
  localSummaryNote: optionalBoundedText(1000),
  localTags: optionalStringListSchema({
    label: "Local tags",
    maxItems: 10,
    maxItemLength: 40,
    splitOnNewline: false,
  }),
});

export type AddManualPaperInput = z.input<typeof addManualPaperSchema>;

export const addPaperInputSchema = z.discriminatedUnion("mode", [
  addCanonicalPaperSchema,
  addManualPaperSchema,
]);

export type AddPaperInput = z.input<typeof addPaperInputSchema>;

export const updateProjectPaperSchema = z.object({
  localSummaryNote: optionalBoundedText(1000),
  localTags: optionalStringListSchema({
    label: "Local tags",
    maxItems: 10,
    maxItemLength: 40,
    splitOnNewline: false,
  }),
});

export type UpdateProjectPaperInput = z.input<typeof updateProjectPaperSchema>;

export const updateReadingStatusSchema = z.object({
  status: readingStatusSchema,
});

export type UpdateReadingStatusInput = z.infer<
  typeof updateReadingStatusSchema
>;

export const listProjectPapersQuerySchema = paginationQuerySchema.extend({
  q: optionalSearchQuerySchema(200),
  verification: emptyStringToUndefined(verificationStateSchema),
  readingStatus: emptyStringToUndefined(readingStatusSchema),
});

export type ListProjectPapersQuery = z.input<typeof listProjectPapersQuerySchema>;

export const listAccessiblePapersQuerySchema = paginationQuerySchema.extend({
  q: optionalSearchQuerySchema(200),
  verification: emptyStringToUndefined(verificationStateSchema),
  readingStatus: emptyStringToUndefined(readingStatusSchema),
  projectId: emptyStringToUndefined(uuidSchema),
});

export type ListAccessiblePapersQuery = z.input<
  typeof listAccessiblePapersQuerySchema
>;
