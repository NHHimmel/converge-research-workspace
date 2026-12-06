import { NextResponse } from "next/server";

export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "UPSTREAM_TIMEOUT"
  | "INTERNAL_ERROR";

export const ERROR_STATUS_MAP: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UPSTREAM_TIMEOUT: 504,
  INTERNAL_ERROR: 500,
};

export interface AppErrorOptions {
  details?: Record<string, unknown>;
  retryAfterSeconds?: number;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;
  readonly retryAfterSeconds?: number;

  constructor(code: ErrorCode, message: string, options?: AppErrorOptions) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.code = code;
    this.status = ERROR_STATUS_MAP[code];
    if (options?.details !== undefined) {
      this.details = options.details;
    }
    if (options?.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = options.retryAfterSeconds;
    }
  }
}

export function unauthenticatedError(message = "Authentication required"): AppError {
  return new AppError("UNAUTHENTICATED", message);
}

export function forbiddenError(message = "Access denied"): AppError {
  return new AppError("FORBIDDEN", message);
}

export function notFoundError(message = "Resource not found"): AppError {
  return new AppError("NOT_FOUND", message);
}

export function validationError(
  message = "Validation failed",
  details?: Record<string, unknown>,
): AppError {
  return new AppError("VALIDATION_ERROR", message, details ? { details } : undefined);
}

export function conflictError(
  message = "Resource conflict",
  details?: Record<string, unknown>,
): AppError {
  return new AppError("CONFLICT", message, details ? { details } : undefined);
}

export function rateLimitedError(
  retryAfterSeconds = 60,
  message = "Too many requests. Please try again later.",
): AppError {
  const safeRetryAfter =
    Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
      ? Math.ceil(retryAfterSeconds)
      : 1;
  return new AppError("RATE_LIMITED", message, {
    retryAfterSeconds: safeRetryAfter,
  });
}

export function upstreamTimeoutError(message = "Upstream service timed out"): AppError {
  return new AppError("UPSTREAM_TIMEOUT", message);
}

export function internalError(message = "An unexpected internal error occurred"): AppError {
  return new AppError("INTERNAL_ERROR", message);
}

export interface ErrorEnvelope {
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
    requestId: string;
  };
}

const SAFE_INTERNAL_ERROR_MESSAGE = "An unexpected internal error occurred";

/**
 * Converts any thrown value into a safe, standardized API error envelope.
 * Never exposes internal error messages, stack traces, or details on 500/unknown errors.
 */
export function toErrorEnvelope(error: unknown, requestId: string): ErrorEnvelope {
  if (error instanceof AppError) {
    if (error.code === "INTERNAL_ERROR" || error.status >= 500 && error.code !== "UPSTREAM_TIMEOUT") {
      return {
        error: {
          code: "INTERNAL_ERROR",
          message: SAFE_INTERNAL_ERROR_MESSAGE,
          requestId,
        },
      };
    }

    return {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
        requestId,
      },
    };
  }

  return {
    error: {
      code: "INTERNAL_ERROR",
      message: SAFE_INTERNAL_ERROR_MESSAGE,
      requestId,
    },
  };
}

/**
 * Builds a NextResponse for an error with security cache headers, request ID,
 * and Retry-After on 429 responses.
 */
export function toErrorResponse(error: unknown, requestId: string): NextResponse<ErrorEnvelope> {
  const envelope = toErrorEnvelope(error, requestId);
  const status = error instanceof AppError ? error.status : 500;

  const headers = new Headers({
    "Cache-Control": "private, no-store",
    Vary: "Cookie",
    "X-Request-Id": requestId,
  });

  if (status === 429) {
    const retryAfter =
      error instanceof AppError &&
      error.retryAfterSeconds !== undefined &&
      Number.isFinite(error.retryAfterSeconds) &&
      error.retryAfterSeconds > 0
        ? Math.ceil(error.retryAfterSeconds)
        : 60;
    headers.set("Retry-After", String(retryAfter));
  }

  return NextResponse.json(envelope, { status, headers });
}
