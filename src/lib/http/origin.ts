import { forbiddenError } from "@/lib/errors";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]"
  );
}

function tryParseOriginUrl(rawUrl: string | null | undefined): URL | null {
  if (!rawUrl) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractOrigin(rawUrl: string): string | null {
  return tryParseOriginUrl(rawUrl)?.origin ?? null;
}

function extractRequestOriginUrl(
  requestHeaders?: Pick<Headers, "get"> | null,
): URL | null {
  if (!requestHeaders) {
    return null;
  }

  const originHeader = tryParseOriginUrl(requestHeaders.get("origin"));
  if (originHeader) {
    return originHeader;
  }

  const forwardedHost = requestHeaders
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || requestHeaders.get("host")?.trim();
  if (host && !/[\s/@\\]/.test(host)) {
    const forwardedProto = requestHeaders
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    const hostWithoutPort = host.startsWith("[")
      ? host.slice(0, host.indexOf("]") + 1)
      : (host.split(":")[0] ?? host);
    const defaultProto = isLoopbackHost(hostWithoutPort) ? "http" : "https";
    const proto =
      forwardedProto === "http" || forwardedProto === "https"
        ? forwardedProto
        : defaultProto;
    return tryParseOriginUrl(`${proto}://${host}`);
  }

  return null;
}

/**
 * Resolves the canonical live site URL (origin without trailing slash) for auth redirects:
 * 1. `NEXT_PUBLIC_SITE_URL` if configured (matching local loopback host/port for PKCE dev).
 * 2. Non-loopback `NEXT_PUBLIC_APP_URL` if configured.
 * 3. Incoming request headers (`origin`, or `x-forwarded-proto` + `x-forwarded-host`/`host`).
 * 4. `VERCEL_URL` (with `https://`) when deployed on Vercel without explicit site URL env.
 * 5. Loopback `NEXT_PUBLIC_APP_URL` or final fallback `http://localhost:3000` (e.g. unit tests).
 */
export function resolveSiteUrl(
  requestHeaders?: Pick<Headers, "get"> | null,
): string {
  const siteUrlEnv = tryParseOriginUrl(process.env.NEXT_PUBLIC_SITE_URL);
  const requestOrigin = extractRequestOriginUrl(requestHeaders);

  if (siteUrlEnv) {
    if (
      requestOrigin &&
      isLoopbackHost(siteUrlEnv.hostname) &&
      isLoopbackHost(requestOrigin.hostname)
    ) {
      return requestOrigin.origin;
    }
    return siteUrlEnv.origin;
  }

  const appUrlEnv = tryParseOriginUrl(process.env.NEXT_PUBLIC_APP_URL);
  if (appUrlEnv && !isLoopbackHost(appUrlEnv.hostname)) {
    return appUrlEnv.origin;
  }

  if (requestOrigin) {
    return requestOrigin.origin;
  }

  const vercelHost = process.env.VERCEL_URL?.trim();
  if (vercelHost && !/[\s/@\\]/.test(vercelHost)) {
    const vercelUrl = tryParseOriginUrl(
      vercelHost.startsWith("http://") || vercelHost.startsWith("https://")
        ? vercelHost
        : `https://${vercelHost}`,
    );
    if (vercelUrl) {
      return vercelUrl.origin;
    }
  }

  if (appUrlEnv) {
    return appUrlEnv.origin;
  }

  return "http://localhost:3000";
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

  const envSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (envSiteUrl) {
    const parsedSite = extractOrigin(envSiteUrl);
    if (parsedSite) {
      origins.add(parsedSite);
    }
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
