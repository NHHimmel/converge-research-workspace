export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogContext = Record<string, unknown>;

const LOG_LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_FRAGMENTS = [
  "password",
  "token",
  "tokenhash",
  "authorization",
  "cookie",
  "secret",
  "apikey",
  "servicerolekey",
  "servicerole",
  "setcookie",
] as const;

const REDACTED_VALUE = "[REDACTED]";
const MAX_REDACTION_DEPTH = 10;

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  if (normalized.length === 0) {
    return false;
  }
  return SENSITIVE_KEY_FRAGMENTS.some((fragment) => normalized.includes(fragment));
}

function redactValue(
  value: unknown,
  seen: WeakSet<object>,
  depth: number,
): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value !== "object") {
    return value;
  }

  if (depth >= MAX_REDACTION_DEPTH) {
    return "[Truncated]";
  }

  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof Error) {
    const errorRecord: Record<string, unknown> = {
      name: value.name,
      message: value.message,
    };
    const extra = value as Error & Record<string, unknown>;
    if (typeof extra.code === "string") {
      errorRecord.code = extra.code;
    }
    if (typeof extra.status === "number") {
      errorRecord.status = extra.status;
    }
    return errorRecord;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [key, entryValue] of Object.entries(value)) {
    if (isSensitiveKey(key)) {
      out[key] = REDACTED_VALUE;
    } else {
      out[key] = redactValue(entryValue, seen, depth + 1);
    }
  }
  return out;
}

/**
 * Recursively redacts sensitive keys from structured objects for safe logging.
 */
export function redactSensitiveData<T>(value: T): unknown {
  return redactValue(value, new WeakSet<object>(), 0);
}

function resolveConfiguredLogLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL?.trim().toLowerCase();
  if (raw === "debug" || raw === "info" || raw === "warn" || raw === "error") {
    return raw;
  }
  return "info";
}

export function createRequestId(): string {
  return `req_${globalThis.crypto.randomUUID()}`;
}

export interface Logger {
  debug(message: string, meta?: LogContext): void;
  info(message: string, meta?: LogContext): void;
  warn(message: string, meta?: LogContext): void;
  error(message: string, meta?: LogContext): void;
  withContext(context: LogContext): Logger;
}

class StructuredLogger implements Logger {
  private readonly baseContext: LogContext;

  constructor(baseContext: LogContext = {}) {
    this.baseContext = baseContext;
  }

  private shouldLog(level: LogLevel): boolean {
    const minLevel = resolveConfiguredLogLevel();
    return LOG_LEVEL_WEIGHT[level] >= LOG_LEVEL_WEIGHT[minLevel];
  }

  private emit(level: LogLevel, message: string, meta?: LogContext): void {
    if (!this.shouldLog(level)) {
      return;
    }

    const merged = {
      ...this.baseContext,
      ...(meta ?? {}),
    };

    const redacted = redactSensitiveData(merged);
    const redactedObj =
      redacted !== null && typeof redacted === "object" && !Array.isArray(redacted)
        ? (redacted as Record<string, unknown>)
        : {};

    const payload = JSON.stringify({
      ...redactedObj,
      timestamp: new Date().toISOString(),
      level,
      message,
    });

    switch (level) {
      case "debug":
        console.debug(payload);
        break;
      case "info":
        console.info(payload);
        break;
      case "warn":
        console.warn(payload);
        break;
      case "error":
        console.error(payload);
        break;
    }
  }

  debug(message: string, meta?: LogContext): void {
    this.emit("debug", message, meta);
  }

  info(message: string, meta?: LogContext): void {
    this.emit("info", message, meta);
  }

  warn(message: string, meta?: LogContext): void {
    this.emit("warn", message, meta);
  }

  error(message: string, meta?: LogContext): void {
    this.emit("error", message, meta);
  }

  withContext(context: LogContext): Logger {
    return new StructuredLogger({
      ...this.baseContext,
      ...context,
    });
  }
}

export const logger: Logger = new StructuredLogger();
