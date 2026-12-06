import "server-only";

import { internalError, rateLimitedError, validationError } from "@/lib/errors";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export interface RateLimitConfig {
  limit: number;
  windowSeconds: number;
}

export const RATE_LIMIT_PRESETS = {
  auth: { limit: 10, windowSeconds: 60 },
  inviteAccept: { limit: 10, windowSeconds: 60 },
  paperResolve: { limit: 15, windowSeconds: 60 },
  pdfSignedUrl: { limit: 20, windowSeconds: 60 },
} as const satisfies Record<string, RateLimitConfig>;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: string;
  retryAfterSeconds: number;
}

export interface RateLimitRpcParams {
  p_key: string;
  p_limit: number;
  p_window_seconds: number;
}

export interface RateLimitRpcRow {
  allowed: boolean;
  remaining?: number;
  reset_at?: string;
  retry_after_seconds?: number;
}

export type RateLimitRpcExecutor = (
  fn: "check_rate_limit",
  params: RateLimitRpcParams,
) => PromiseLike<{
  data: RateLimitRpcRow | RateLimitRpcRow[] | null;
  error: unknown;
}>;

function computeRetryAfterSeconds(
  row: RateLimitRpcRow,
  fallbackWindowSeconds: number,
): number {
  if (
    typeof row.retry_after_seconds === "number" &&
    Number.isFinite(row.retry_after_seconds)
  ) {
    return Math.max(1, Math.ceil(row.retry_after_seconds));
  }

  if (typeof row.reset_at === "string") {
    const resetMs = Date.parse(row.reset_at);
    if (Number.isFinite(resetMs)) {
      const diffSeconds = Math.ceil((resetMs - Date.now()) / 1000);
      return Math.max(1, diffSeconds);
    }
  }

  return Math.max(1, Math.ceil(fallbackWindowSeconds));
}

function defaultExecutor(): RateLimitRpcExecutor {
  const admin = createAdminSupabaseClient();
  return (fn, params) =>
    admin.rpc(fn, params) as unknown as PromiseLike<{
      data: RateLimitRpcRow | RateLimitRpcRow[] | null;
      error: unknown;
    }>;
}

/**
 * Checks and increments a PostgreSQL-backed rate limit counter via `public.check_rate_limit`.
 */
export async function checkRateLimit(
  key: string,
  config: RateLimitConfig,
  executor?: RateLimitRpcExecutor,
): Promise<RateLimitResult> {
  if (typeof key !== "string" || key.trim().length === 0) {
    throw validationError("Rate limit key is required");
  }
  if (!Number.isInteger(config.limit) || config.limit < 1) {
    throw internalError("Invalid rate limit configuration: limit");
  }
  if (!Number.isInteger(config.windowSeconds) || config.windowSeconds < 1) {
    throw internalError("Invalid rate limit configuration: windowSeconds");
  }

  const runRpc = executor ?? defaultExecutor();
  const { data, error } = await runRpc("check_rate_limit", {
    p_key: key.trim(),
    p_limit: config.limit,
    p_window_seconds: config.windowSeconds,
  });

  if (error || !data) {
    throw internalError("Failed to evaluate rate limit");
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row.allowed !== "boolean") {
    throw internalError("Malformed rate limit response");
  }

  const resetAt =
    typeof row.reset_at === "string"
      ? row.reset_at
      : new Date(Date.now() + config.windowSeconds * 1000).toISOString();

  const retryAfterSeconds = row.allowed
    ? 0
    : computeRetryAfterSeconds(row, config.windowSeconds);

  const remaining =
    typeof row.remaining === "number" && Number.isFinite(row.remaining)
      ? Math.max(0, Math.floor(row.remaining))
      : row.allowed
        ? Math.max(0, config.limit - 1)
        : 0;

  return {
    allowed: row.allowed,
    remaining,
    resetAt,
    retryAfterSeconds,
  };
}

/**
 * Enforces a rate limit and throws `429 RATE_LIMITED` with `retryAfterSeconds` when exceeded.
 */
export async function enforceRateLimit(
  key: string,
  config: RateLimitConfig,
  executor?: RateLimitRpcExecutor,
): Promise<RateLimitResult> {
  const result = await checkRateLimit(key, config, executor);
  if (!result.allowed) {
    throw rateLimitedError(result.retryAfterSeconds);
  }
  return result;
}
