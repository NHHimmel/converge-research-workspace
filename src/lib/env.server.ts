import "server-only";

import { z } from "zod";
import {
  emptyToUndefined,
  formatMissingEnvMessage,
  publicEnvSchema,
} from "@/lib/env";
import { AppError } from "@/lib/errors";

const serverEnvSchema = publicEnvSchema.extend({
  SUPABASE_SERVICE_ROLE_KEY: z
    .string()
    .trim()
    .min(1, "SUPABASE_SERVICE_ROLE_KEY is required"),
  METADATA_CONTACT_EMAIL: z.string().trim().email().optional(),
  SEMANTIC_SCHOLAR_API_KEY: z.string().trim().min(1).optional(),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/**
 * Lazily validates and returns server-only and public environment variables.
 * Never throws at module import time so builds succeed without runtime secrets.
 */
export function getServerEnv(): ServerEnv {
  const parsed = serverEnvSchema.safeParse({
    NEXT_PUBLIC_SITE_URL: emptyToUndefined(process.env.NEXT_PUBLIC_SITE_URL),
    NEXT_PUBLIC_APP_URL: emptyToUndefined(process.env.NEXT_PUBLIC_APP_URL),
    NEXT_PUBLIC_APP_NAME: emptyToUndefined(process.env.NEXT_PUBLIC_APP_NAME),
    NEXT_PUBLIC_SUPABASE_URL: emptyToUndefined(process.env.NEXT_PUBLIC_SUPABASE_URL),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: emptyToUndefined(
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ),
    SUPABASE_SERVICE_ROLE_KEY: emptyToUndefined(
      process.env.SUPABASE_SERVICE_ROLE_KEY,
    ),
    METADATA_CONTACT_EMAIL: emptyToUndefined(process.env.METADATA_CONTACT_EMAIL),
    SEMANTIC_SCHOLAR_API_KEY: emptyToUndefined(
      process.env.SEMANTIC_SCHOLAR_API_KEY,
    ),
    LOG_LEVEL: emptyToUndefined(process.env.LOG_LEVEL),
  });

  if (!parsed.success) {
    throw new AppError(
      "INTERNAL_ERROR",
      formatMissingEnvMessage("server", parsed.error),
    );
  }

  return parsed.data;
}
