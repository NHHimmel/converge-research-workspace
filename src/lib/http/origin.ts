import { forbiddenError } from "@/lib/errors";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function extractOrigin(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function resolveExpectedOrigins(request: Request, allowedOrigin?: string): Set<string> {
  const origins = new Set<string>();

  if (allowedOrigin !== undefined) {
    const parsedAllowed = extractOrigin(allowedOrigin);
    if (parsedAllowed) {
      origins.add(parsedAllowed);
    }
    return origins;
  }

  const envAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envAppUrl) {
    const parsedEnv = extractOrigin(envAppUrl);
    if (parsedEnv) {
      origins.add(parsedEnv);
    }
  }

  const requestOrigin = extractOrigin(request.url);
  if (requestOrigin) {
    origins.add(requestOrigin);
  }

  return origins;
}

/**
 * Enforces same-origin requests on state-changing HTTP Route Handlers (POST/PUT/PATCH/DELETE).
 * Validates Origin, falling back to Referer only when Origin is absent.
 */
export function assertSameOrigin(request: Request, allowedOrigin?: string): void {
  const method = request.method.toUpperCase();
  if (!STATE_CHANGING_METHODS.has(method)) {
    return;
  }

  const expectedOrigins = resolveExpectedOrigins(request, allowedOrigin);
  if (expectedOrigins.size === 0) {
    throw forbiddenError("Cross-origin request rejected");
  }

  const originHeader = request.headers.get("origin");
  if (originHeader !== null) {
    const normalizedOrigin = extractOrigin(originHeader.trim());
    if (!normalizedOrigin || !expectedOrigins.has(normalizedOrigin)) {
      throw forbiddenError("Cross-origin request rejected");
    }
    return;
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader !== null) {
    const refererOrigin = extractOrigin(refererHeader.trim());
    if (!refererOrigin || !expectedOrigins.has(refererOrigin)) {
      throw forbiddenError("Cross-origin request rejected");
    }
    return;
  }

  throw forbiddenError("Missing Origin header on state-changing request");
}
