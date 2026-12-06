import { z } from "zod";
import {
  boundedString,
  emailSchema,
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

const optionalInvitedEmailSchema = z
  .union([
    z.undefined(),
    z.null(),
    z
      .string()
      .transform((val) => val.trim())
      .pipe(
        z.union([
          z.literal("").transform(() => null),
          emailSchema,
        ]),
      ),
  ])
  .optional();

export const inviteRoleSchema = z.enum(["admin", "member"]);

export const invitationStatusSchema = z.enum([
  "pending",
  "accepted",
  "declined",
  "revoked",
  "expired",
]);

export const activityEventTypeSchema = z.enum([
  "member_joined",
  "paper_added",
  "thread_created",
  "contribution_posted",
  "project_updated",
]);

export const createGroupSchema = z.object({
  name: boundedString(2, 100),
  description: optionalBoundedText(1000),
});

export type CreateGroupInput = z.infer<typeof createGroupSchema>;

export const updateGroupSchema = z.object({
  name: boundedString(2, 100),
  description: optionalBoundedText(1000),
});

export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;

export const createInviteSchema = z.object({
  invitedEmail: optionalInvitedEmailSchema,
  role: inviteRoleSchema.default("member"),
  expiresInDays: z.coerce
    .number()
    .int("Expiry days must be an integer")
    .min(1, "Expiry must be at least 1 day")
    .max(30, "Expiry must be at most 30 days")
    .default(7),
});

export type CreateInviteInput = z.input<typeof createInviteSchema>;

export const updateMemberRoleSchema = z.object({
  targetUserId: uuidSchema,
  role: inviteRoleSchema,
});

export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;

export const removeMemberSchema = z.object({
  targetUserId: uuidSchema,
  reason: optionalBoundedText(300),
});

export type RemoveMemberInput = z.infer<typeof removeMemberSchema>;

export const transferOwnershipSchema = z.object({
  newOwnerUserId: uuidSchema,
});

export type TransferOwnershipInput = z.infer<typeof transferOwnershipSchema>;

export const invitationTokenBodySchema = z.object({
  token: boundedString(16, 256),
});

export type InvitationTokenBody = z.infer<typeof invitationTokenBodySchema>;
