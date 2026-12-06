import "server-only";

import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getPublicEnv, isSupabaseConfigured } from "@/lib/env";
import { createRequestId, logger } from "@/lib/logging/logger";
import { sanitizeNextPath } from "@/modules/auth/schemas";

export type CallbackCookieToSet = Parameters<SetAllCookies>[0][number];

const emailOtpTypeSchema = z.enum([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

const safeInviteParamSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,256}$/);

export interface AuthCallbackErrorLike {
  name?: string;
  message?: string;
  status?: number;
  code?: string;
}

export interface AuthCallbackClientLike {
  auth: {
    exchangeCodeForSession(code: string): Promise<{
      error: AuthCallbackErrorLike | null;
    }>;
    verifyOtp(params: {
      token_hash: string;
      type: z.infer<typeof emailOtpTypeSchema>;
    }): Promise<{
      error: AuthCallbackErrorLike | null;
    }>;
    getUser(): Promise<{
      data: { user: { id?: string | null } | null };
      error: unknown;
    }>;
  };
}

export interface HandleAuthCallbackDeps {
  isConfigured?: () => boolean;
  createClient?: (
    getAll: () => Array<{ name: string; value: string }>,
    setAll: SetAllCookies,
  ) => AuthCallbackClientLike;
}

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]"
  );
}

function tryParseOrigin(rawUrl: string | null | undefined): URL | null {
  if (!rawUrl) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function resolveBaseOrigin(
  requestHeaders?: Pick<Headers, "get"> | null,
): string {
  const configuredUrl =
    tryParseOrigin(process.env.NEXT_PUBLIC_APP_URL) ??
    new URL("http://localhost:3000");

  if (!requestHeaders) {
    return configuredUrl.origin;
  }

  const originHeader = tryParseOrigin(requestHeaders.get("origin"));
  let candidate = originHeader;

  if (!candidate) {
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
      const proto =
        forwardedProto === "http" || forwardedProto === "https"
          ? forwardedProto
          : configuredUrl.protocol.replace(":", "");
      candidate = tryParseOrigin(`${proto}://${host}`);
    }
  }

  if (!candidate) {
    return configuredUrl.origin;
  }

  if (candidate.origin === configuredUrl.origin) {
    return candidate.origin;
  }

  if (
    isLoopbackHost(candidate.hostname) &&
    isLoopbackHost(configuredUrl.hostname)
  ) {
    return candidate.origin;
  }

  return configuredUrl.origin;
}

/**
 * Builds the `/auth/callback` redirect URL for Supabase signup, resend, and recovery emails.
 * Uses the incoming loopback origin when running locally (e.g., localhost vs 127.0.0.1) so
 * PKCE code-verifier cookies match the callback host, and omits `?next=` for the default
 * `/onboarding` target.
 */
export function buildAuthCallbackUrl(
  nextPath: string,
  requestHeaders?: Pick<Headers, "get"> | null,
): string {
  const baseOrigin = resolveBaseOrigin(requestHeaders);
  const sanitizedNext = sanitizeNextPath(nextPath, "/onboarding");
  const callbackUrl = new URL("/auth/callback", baseOrigin);

  if (sanitizedNext !== "/onboarding") {
    callbackUrl.searchParams.set("next", sanitizedNext);
  }

  return callbackUrl.toString();
}

function extractSafeInvite(
  rawInvite: string | null,
  targetPath: string,
): string | undefined {
  if (rawInvite) {
    const parsed = safeInviteParamSchema.safeParse(rawInvite);
    if (parsed.success) {
      return parsed.data;
    }
  }

  try {
    const parsedTarget = new URL(targetPath, "http://localhost");
    const targetInvite = parsedTarget.searchParams.get("invite");
    if (targetInvite) {
      const parsed = safeInviteParamSchema.safeParse(targetInvite);
      if (parsed.success) {
        return parsed.data;
      }
    }
  } catch {
    return undefined;
  }

  return undefined;
}

function buildSignInRedirectPath(
  mode: "error" | "verified",
  invite?: string,
): string {
  const params = new URLSearchParams();
  if (mode === "error") {
    params.set("error", "auth_callback_failed");
  } else {
    params.set("verified", "1");
  }
  if (invite) {
    params.set("invite", invite);
  }
  return `/auth/signin?${params.toString()}`;
}

function redirectWithCookies(
  path: string,
  requestUrl: string,
  pendingCookies: CallbackCookieToSet[],
): NextResponse {
  const response = NextResponse.redirect(new URL(path, requestUrl));
  for (const { name, value, options } of pendingCookies) {
    response.cookies.set(name, value, options);
  }
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Vary", "Cookie");
  return response;
}

function isPkceVerifierError(
  error: AuthCallbackErrorLike,
  hasCodeVerifierCookie: boolean,
): boolean {
  if (!hasCodeVerifierCookie) {
    return true;
  }
  if (error.name === "AuthPKCECodeVerifierMissingError") {
    return true;
  }
  const combined = `${error.code ?? ""} ${error.message ?? ""}`.toLowerCase();
  return (
    combined.includes("code verifier") ||
    combined.includes("code_verifier") ||
    combined.includes("bad_code_verifier") ||
    combined.includes("pkce")
  );
}

async function hasAuthenticatedUser(
  client: AuthCallbackClientLike,
): Promise<boolean> {
  try {
    const { data, error } = await client.auth.getUser();
    return !error && Boolean(data.user?.id);
  } catch {
    return false;
  }
}

function defaultCreateClient(
  getAll: () => Array<{ name: string; value: string }>,
  setAll: SetAllCookies,
): AuthCallbackClientLike {
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } =
    getPublicEnv();

  return createServerClient(
    NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll,
        setAll,
      },
    },
  ) as unknown as AuthCallbackClientLike;
}

export async function handleAuthCallback(
  request: NextRequest,
  deps?: HandleAuthCallbackDeps,
): Promise<NextResponse> {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, route: "/auth/callback" });
  const pendingCookies: CallbackCookieToSet[] = [];

  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code")?.trim();
  const tokenHash = searchParams.get("token_hash")?.trim();
  const rawType = searchParams.get("type")?.trim();
  const rawNext = searchParams.get("next");
  const rawInvite = searchParams.get("invite");
  const callbackError = searchParams.get("error")?.trim();
  const callbackErrorCode = searchParams.get("error_code")?.trim();

  const parsedType = emailOtpTypeSchema.safeParse(rawType);
  const fallbackPath =
    parsedType.success && parsedType.data === "recovery"
      ? "/auth/reset-password"
      : "/onboarding";

  let targetPath = sanitizeNextPath(rawNext, fallbackPath);
  const safeInvite = extractSafeInvite(rawInvite, targetPath);
  if (safeInvite && targetPath === "/onboarding") {
    targetPath = `/onboarding?invite=${encodeURIComponent(safeInvite)}`;
  }

  const failurePath = buildSignInRedirectPath("error", safeInvite);
  const verifiedSignInPath = buildSignInRedirectPath("verified", safeInvite);

  const isConfigured = deps?.isConfigured ?? isSupabaseConfigured;
  if (!isConfigured()) {
    log.warn("Auth callback invoked with Supabase unconfigured");
    return redirectWithCookies(failurePath, request.url, pendingCookies);
  }

  if (callbackError || callbackErrorCode) {
    log.warn("Auth callback received error query parameters", {
      error: callbackError,
      errorCode: callbackErrorCode,
    });
    return redirectWithCookies(failurePath, request.url, pendingCookies);
  }

  const isRecoveryFlow =
    (parsedType.success && parsedType.data === "recovery") ||
    targetPath === "/auth/reset-password" ||
    targetPath.startsWith("/auth/reset-password?");

  try {
    const requestCookies = request.cookies.getAll();
    const hasCodeVerifierCookie = requestCookies.some((cookie) =>
      cookie.name.endsWith("-code-verifier"),
    );

    const createClient = deps?.createClient ?? defaultCreateClient;
    const supabase = createClient(
      () => request.cookies.getAll(),
      (cookiesToSet) => {
        pendingCookies.push(...cookiesToSet);
      },
    );

    if (tokenHash && tokenHash.length > 0 && parsedType.success) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: parsedType.data,
      });

      if (!error) {
        return redirectWithCookies(targetPath, request.url, pendingCookies);
      }

      if (await hasAuthenticatedUser(supabase)) {
        return redirectWithCookies(targetPath, request.url, pendingCookies);
      }

      log.warn("Auth callback verifyOtp failed", {
        otpType: parsedType.data,
        status: error.status,
        code: error.code,
      });
      return redirectWithCookies(failurePath, request.url, pendingCookies);
    }

    if (code && code.length > 0) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);

      if (!error) {
        return redirectWithCookies(targetPath, request.url, pendingCookies);
      }

      if (await hasAuthenticatedUser(supabase)) {
        return redirectWithCookies(targetPath, request.url, pendingCookies);
      }

      if (!isRecoveryFlow && isPkceVerifierError(error, hasCodeVerifierCookie)) {
        log.info(
          "PKCE verifier unavailable during email verification callback; redirecting to verified sign-in",
          {
            hasCodeVerifierCookie,
            status: error.status,
            code: error.code,
          },
        );
        return redirectWithCookies(
          verifiedSignInPath,
          request.url,
          pendingCookies,
        );
      }

      log.warn("Auth callback exchangeCodeForSession failed", {
        status: error.status,
        code: error.code,
        isRecoveryFlow,
      });
      return redirectWithCookies(failurePath, request.url, pendingCookies);
    }

    if (await hasAuthenticatedUser(supabase)) {
      return redirectWithCookies(targetPath, request.url, pendingCookies);
    }

    log.warn("Auth callback missing code or valid token_hash/type");
    return redirectWithCookies(failurePath, request.url, pendingCookies);
  } catch (err) {
    log.error("Auth callback threw unexpected error", { error: err });
    return redirectWithCookies(failurePath, request.url, pendingCookies);
  }
}
