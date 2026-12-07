import { z } from "zod";
import {
  boundedString,
  paginationQuerySchema,
  uuidSchema,
} from "@/lib/validation/primitives";

function emptyStringToUndefined<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(
    (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
    schema.optional(),
  );
}

export const createCategorySchema = z.object({
  name: boundedString(1, 80),
});

export type CreateCategoryInput = z.input<typeof createCategorySchema>;

export const SAVED_ITEM_SUMMARY_MAX_LENGTH = 8000;

export const saveItemSchema = z.object({
  projectId: uuidSchema,
  sourceContributionId: uuidSchema,
  categoryId: uuidSchema,
  title: boundedString(1, 200),
  summary: boundedString(1, SAVED_ITEM_SUMMARY_MAX_LENGTH),
  groupId: emptyStringToUndefined(uuidSchema),
});

export type SaveItemInput = z.input<typeof saveItemSchema>;

export const updateSavedItemSchema = z.object({
  savedItemId: uuidSchema,
  categoryId: uuidSchema,
  title: boundedString(1, 200),
  summary: boundedString(1, SAVED_ITEM_SUMMARY_MAX_LENGTH),
});

export type UpdateSavedItemInput = z.input<typeof updateSavedItemSchema>;

export const removeSavedItemSchema = z.object({
  savedItemId: uuidSchema,
});

export type RemoveSavedItemInput = z.input<typeof removeSavedItemSchema>;

export const listProjectSavedItemsQuerySchema = paginationQuerySchema.extend({
  categoryId: emptyStringToUndefined(uuidSchema),
});

export type ListProjectSavedItemsQuery = z.input<
  typeof listProjectSavedItemsQuerySchema
>;

export const listMySavedItemsQuerySchema = paginationQuerySchema.extend({
  categoryId: emptyStringToUndefined(uuidSchema),
  projectId: emptyStringToUndefined(uuidSchema),
});

export type ListMySavedItemsQuery = z.input<typeof listMySavedItemsQuerySchema>;
