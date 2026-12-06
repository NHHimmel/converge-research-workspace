import { z } from "zod";
import {
  boundedString,
  paginationQuerySchema,
  projectStatusSchema,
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
    .optional();
}

function emptyStringToUndefined<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(
    (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
    schema.optional(),
  );
}

export const createProjectSchema = z.object({
  title: boundedString(2, 160),
  description: optionalBoundedText(2000),
  researchObjectives: optionalBoundedText(4000),
  status: projectStatusSchema.default("exploring"),
});

export type CreateProjectInput = z.input<typeof createProjectSchema>;

export const updateProjectSchema = z.object({
  title: boundedString(2, 160),
  description: optionalBoundedText(2000),
  researchObjectives: optionalBoundedText(4000),
  status: projectStatusSchema,
});

export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export const listGroupProjectsQuerySchema = paginationQuerySchema.extend({
  status: emptyStringToUndefined(projectStatusSchema),
});

export type ListGroupProjectsQuery = z.input<typeof listGroupProjectsQuerySchema>;

export const listMyProjectsQuerySchema = paginationQuerySchema.extend({
  groupId: emptyStringToUndefined(uuidSchema),
  status: emptyStringToUndefined(projectStatusSchema),
});

export type ListMyProjectsQuery = z.input<typeof listMyProjectsQuerySchema>;
