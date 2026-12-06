import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPublicEnv, isSupabaseConfigured } from "@/lib/env";
import { getServerEnv } from "@/lib/env.server";
import {
  AppError,
  conflictError,
  forbiddenError,
  internalError,
  notFoundError,
  rateLimitedError,
  toErrorEnvelope,
  toErrorResponse,
  unauthenticatedError,
  upstreamTimeoutError,
  validationError,
} from "@/lib/errors";
import {
  createRequestId,
  logger,
  redactSensitiveData,
} from "@/lib/logging/logger";

describe("errors", () => {
  it("maps error factory helpers to exact HTTP status codes", () => {
    const cases: Array<[AppError, string, number]> = [
      [unauthenticatedError(), "UNAUTHENTICATED", 401],
      [forbiddenError(), "FORBIDDEN", 403],
      [notFoundError(), "NOT_FOUND", 404],
      [validationError("Bad input", { title: ["Required"] }), "VALIDATION_ERROR", 400],
      [conflictError(), "CONFLICT", 409],
      [rateLimitedError(45), "RATE_LIMITED", 429],
      [upstreamTimeoutError(), "UPSTREAM_TIMEOUT", 504],
      [internalError("db connection string leaked"), "INTERNAL_ERROR", 500],
    ];

    for (const [err, code, status] of cases) {
      expect(err.code).toBe(code);
      expect(err.status).toBe(status);
    }
  });

  it("builds safe error envelopes and never leaks 500 or unknown error messages", () => {
    const requestId = "req_1234";

    const internal = new AppError("INTERNAL_ERROR", "SELECT * FROM secret_table failed", {
      details: { query: "sensitive" },
    });
    const internalEnv = toErrorEnvelope(internal, requestId);
    expect(internalEnv).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred",
        requestId,
      },
    });
    expect(JSON.stringify(internalEnv)).not.toContain("secret_table");

    const unknownErr = new Error("postgres://user:pass@localhost:5432/db");
    const unknownEnv = toErrorEnvelope(unknownErr, requestId);
    expect(unknownEnv).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred",
        requestId,
      },
    });
    expect(JSON.stringify(unknownEnv)).not.toContain("postgres://");
    expect(JSON.stringify(unknownEnv)).not.toContain("pass@");
  });

  it("creates NextResponse with security cache headers and Retry-After on 429", async () => {
    const requestId = "req_rate_limit";
    const err = rateLimitedError(42);
    const res = toErrorResponse(err, requestId);

    expect(res.status).toBe(429);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Vary")).toBe("Cookie");
    expect(res.headers.get("X-Request-Id")).toBe(requestId);
    expect(res.headers.get("Retry-After")).toBe("42");

    const body = await res.json();
    expect(body).toEqual({
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Please try again later.",
        requestId,
      },
    });
  });

  it("includes validation details on 400 responses", async () => {
    const requestId = "req_val";
    const res = toErrorResponse(
      validationError("Invalid fields", { email: ["Invalid email address"] }),
      requestId,
    );

    expect(res.status).toBe(400);
    expect(res.headers.get("Retry-After")).toBeNull();
    const body = await res.json();
    expect(body.error.details).toEqual({ email: ["Invalid email address"] });
  });
});

describe("env", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.NEXT_PUBLIC_APP_NAME;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.LOG_LEVEL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("detects unconfigured Supabase and throws lazy AppError on access", () => {
    expect(isSupabaseConfigured()).toBe(false);

    expect(() => getPublicEnv()).toThrowError(AppError);
    try {
      getPublicEnv();
    } catch (err) {
      expect((err as AppError).code).toBe("INTERNAL_ERROR");
      expect((err as AppError).status).toBe(500);
    }

    expect(() => getServerEnv()).toThrowError(AppError);
  });

  it("validates and returns public and server env when configured", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    process.env.LOG_LEVEL = "warn";

    expect(isSupabaseConfigured()).toBe(true);
    expect(getPublicEnv()).toEqual({
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      NEXT_PUBLIC_APP_NAME: "Research Workspace",
      NEXT_PUBLIC_SUPABASE_URL: "https://demo.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    });

    const serverEnv = getServerEnv();
    expect(serverEnv.SUPABASE_SERVICE_ROLE_KEY).toBe("service-role-key");
    expect(serverEnv.LOG_LEVEL).toBe("warn");
  });
});

describe("logging/logger", () => {
  const originalLogLevel = process.env.LOG_LEVEL;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalLogLevel === undefined) {
      delete process.env.LOG_LEVEL;
    } else {
      process.env.LOG_LEVEL = originalLogLevel;
    }
  });

  it("generates req_ prefixed request IDs", () => {
    const id1 = createRequestId();
    const id2 = createRequestId();
    expect(id1).toMatch(/^req_[0-9a-f-]{36}$/);
    expect(id2).toMatch(/^req_[0-9a-f-]{36}$/);
    expect(id1).not.toBe(id2);
  });

  it("filters log output according to LOG_LEVEL", () => {
    process.env.LOG_LEVEL = "warn";
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    logger.debug("debug msg");
    logger.info("info msg");
    logger.warn("warn msg");
    logger.error("error msg");

    expect(debugSpy).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it("propagates withContext and recursively redacts sensitive keys", () => {
    process.env.LOG_LEVEL = "debug";
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    const child = logger.withContext({
      requestId: "req_abc",
      headers: {
        Authorization: "Bearer super-secret-jwt",
        "Set-Cookie": "sb=secret-cookie",
        Cookie: "session=xyz",
      },
    });

    child.info("User action", {
      password: "my-password",
      token: "raw-invite-token",
      tokenHash: "abc123hash",
      clientSecret: "sec_123",
      nested: [
        {
          apiKey: "key-1",
          serviceRoleKey: "srk-1",
          service_role: "sr-1",
          safeField: "visible-value",
        },
      ],
    });

    expect(infoSpy).toHaveBeenCalledTimes(1);
    const serialized = infoSpy.mock.calls[0]?.[0] as string;
    const parsed = JSON.parse(serialized);

    expect(parsed.requestId).toBe("req_abc");
    expect(parsed.level).toBe("info");
    expect(parsed.message).toBe("User action");
    expect(parsed.headers.Authorization).toBe("[REDACTED]");
    expect(parsed.headers["Set-Cookie"]).toBe("[REDACTED]");
    expect(parsed.headers.Cookie).toBe("[REDACTED]");
    expect(parsed.password).toBe("[REDACTED]");
    expect(parsed.token).toBe("[REDACTED]");
    expect(parsed.tokenHash).toBe("[REDACTED]");
    expect(parsed.clientSecret).toBe("[REDACTED]");
    expect(parsed.nested[0].apiKey).toBe("[REDACTED]");
    expect(parsed.nested[0].serviceRoleKey).toBe("[REDACTED]");
    expect(parsed.nested[0].service_role).toBe("[REDACTED]");
    expect(parsed.nested[0].safeField).toBe("visible-value");

    expect(serialized).not.toContain("super-secret-jwt");
    expect(serialized).not.toContain("my-password");
    expect(serialized).not.toContain("raw-invite-token");
    expect(serialized).not.toContain("srk-1");
  });

  it("handles circular references safely during redaction", () => {
    const obj: Record<string, unknown> = { ok: 1, token: "secret" };
    obj.self = obj;

    const redacted = redactSensitiveData(obj) as Record<string, unknown>;
    expect(redacted.ok).toBe(1);
    expect(redacted.token).toBe("[REDACTED]");
    expect(redacted.self).toBe("[Circular]");
  });
});
