import { describe, expect, it } from "vitest";
import { AppError, toErrorResponse } from "@/lib/errors";
import {
  checkRateLimit,
  enforceRateLimit,
  RATE_LIMIT_PRESETS,
  type RateLimitRpcExecutor,
} from "@/lib/rate-limit/postgres";

describe("rate-limit/postgres", () => {
  it("defines expected MVP rate-limit presets", () => {
    expect(RATE_LIMIT_PRESETS.auth).toEqual({ limit: 10, windowSeconds: 60 });
    expect(RATE_LIMIT_PRESETS.inviteAccept).toEqual({ limit: 10, windowSeconds: 60 });
    expect(RATE_LIMIT_PRESETS.paperResolve).toEqual({ limit: 15, windowSeconds: 60 });
    expect(RATE_LIMIT_PRESETS.pdfSignedUrl).toEqual({ limit: 20, windowSeconds: 60 });
  });

  it("allows requests under the limit (array and object RPC shapes)", async () => {
    const resetAt = new Date(Date.now() + 30_000).toISOString();

    const arrayExecutor: RateLimitRpcExecutor = async () => ({
      data: [{ allowed: true, remaining: 14, reset_at: resetAt }],
      error: null,
    });

    const res1 = await checkRateLimit(
      "paper_resolve:user-1",
      RATE_LIMIT_PRESETS.paperResolve,
      arrayExecutor,
    );
    expect(res1).toEqual({
      allowed: true,
      remaining: 14,
      resetAt,
      retryAfterSeconds: 0,
    });

    const objectExecutor: RateLimitRpcExecutor = async () => ({
      data: { allowed: true, remaining: 9, reset_at: resetAt },
      error: null,
    });

    const res2 = await enforceRateLimit(
      "auth:ip:127.0.0.1",
      RATE_LIMIT_PRESETS.auth,
      objectExecutor,
    );
    expect(res2.allowed).toBe(true);
    expect(res2.remaining).toBe(9);
  });

  it("throws 429 RATE_LIMITED with Retry-After when blocked", async () => {
    const futureReset = new Date(Date.now() + 45_000).toISOString();

    const blockedExecutor: RateLimitRpcExecutor = async () => ({
      data: [{ allowed: false, remaining: 0, reset_at: futureReset }],
      error: null,
    });

    let caught: unknown;
    try {
      await enforceRateLimit(
        "invite_accept:user-1",
        RATE_LIMIT_PRESETS.inviteAccept,
        blockedExecutor,
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AppError);
    const appErr = caught as AppError;
    expect(appErr.code).toBe("RATE_LIMITED");
    expect(appErr.status).toBe(429);
    expect(appErr.retryAfterSeconds).toBeGreaterThanOrEqual(40);
    expect(appErr.retryAfterSeconds).toBeLessThanOrEqual(46);

    const response = toErrorResponse(appErr, "req_rl_1");
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBe(
      appErr.retryAfterSeconds,
    );
  });

  it("respects explicit retry_after_seconds from RPC when blocked", async () => {
    const blockedExecutor: RateLimitRpcExecutor = async () => ({
      data: { allowed: false, remaining: 0, retry_after_seconds: 27 },
      error: null,
    });

    await expect(
      enforceRateLimit("pdf:user-1", RATE_LIMIT_PRESETS.pdfSignedUrl, blockedExecutor),
    ).rejects.toMatchObject({
      code: "RATE_LIMITED",
      status: 429,
      retryAfterSeconds: 27,
    });
  });

  it("rejects empty keys and fails closed on RPC error or malformed response", async () => {
    const okExecutor: RateLimitRpcExecutor = async () => ({
      data: { allowed: true, remaining: 9 },
      error: null,
    });

    await expect(
      checkRateLimit("   ", RATE_LIMIT_PRESETS.auth, okExecutor),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      status: 400,
    });

    const failingExecutor: RateLimitRpcExecutor = async () => ({
      data: null,
      error: { message: "connection refused" },
    });

    await expect(
      enforceRateLimit("auth:ip:1.2.3.4", RATE_LIMIT_PRESETS.auth, failingExecutor),
    ).rejects.toMatchObject({
      code: "INTERNAL_ERROR",
      status: 500,
    });

    const malformedExecutor: RateLimitRpcExecutor = async () => ({
      data: {} as never,
      error: null,
    });

    await expect(
      enforceRateLimit("auth:ip:1.2.3.4", RATE_LIMIT_PRESETS.auth, malformedExecutor),
    ).rejects.toMatchObject({
      code: "INTERNAL_ERROR",
      status: 500,
    });
  });
});
