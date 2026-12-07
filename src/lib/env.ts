import { z } from "zod";
import { AppError } from "@/lib/errors";

export const publicEnvSchema = z.object({
  NEXT_PUBLIC_SITE_URL: z.string().url().optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_APP_NAME: z.string().trim().min(1).default("Research Workspace"),
  NEXT_PUBLIC_SUPABASE_URL: z
    .string()
    .trim()
    .url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string()
    .trim()
    .min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

export function emptyToUndefined(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

export function formatMissingEnvMessage(scope: string, error: z.ZodError): string {
  const keys = Array.from(
    new Set(
      error.issues.map((issue) =>
        issue.path.length > 0 ? issue.path.join(".") : "environment",
      ),
    ),
  );
  return `Missing or invalid ${scope} environment configuration (${keys.join(", ")})`;
}

/**
 * Lazily validates and returns public NEXT_PUBLIC_* environment variables.
 * Never throws at module import time so builds succeed without runtime secrets.
 */
export function getPublicEnv(): PublicEnv {
  const parsed = publicEnvSchema.safeParse({
    NEXT_PUBLIC_SITE_URL: emptyToUndefined(process.env.NEXT_PUBLIC_SITE_URL),
    NEXT_PUBLIC_APP_URL: emptyToUndefined(process.env.NEXT_PUBLIC_APP_URL),
    NEXT_PUBLIC_APP_NAME: emptyToUndefined(process.env.NEXT_PUBLIC_APP_NAME),
    NEXT_PUBLIC_SUPABASE_URL: emptyToUndefined(process.env.NEXT_PUBLIC_SUPABASE_URL),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: emptyToUndefined(
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ),
  });

  if (!parsed.success) {
    throw new AppError(
      "INTERNAL_ERROR",
      formatMissingEnvMessage("public", parsed.error),
    );
  }

  return parsed.data;
}

const supabaseConfigSchema = z.object({
  url: z.string().trim().url(),
  anonKey: z.string().trim().min(1),
});

/**
 * Checks whether required public Supabase configuration variables are present and well-formed.
 */
export function isSupabaseConfigured(): boolean {
  const parsed = supabaseConfigSchema.safeParse({
    url: emptyToUndefined(process.env.NEXT_PUBLIC_SUPABASE_URL),
    anonKey: emptyToUndefined(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  });

  if (!parsed.success) {
    return false;
  }

  try {
    const u = new URL(parsed.data.url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}
