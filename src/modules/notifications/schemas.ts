import { z } from "zod";
import { paginationQuerySchema, uuidSchema } from "@/lib/validation/primitives";

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  unreadOnly: z
    .preprocess((v) => v === "1" || v === "true" || v === true, z.boolean())
    .default(false),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
export type ListNotificationsQueryInput = z.input<
  typeof listNotificationsQuerySchema
>;

export const markNotificationReadSchema = z.object({
  notificationId: uuidSchema,
});

export type MarkNotificationReadInput = z.infer<
  typeof markNotificationReadSchema
>;

export const invitationIdSchema = z.object({
  invitationId: uuidSchema,
});

export type InvitationIdInput = z.infer<typeof invitationIdSchema>;
