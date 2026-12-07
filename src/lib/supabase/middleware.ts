import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv, isSupabaseConfigured } from "@/lib/env";

type CookieToSet = Parameters<SetAllCookies>[0][number];

/**
 * Matches Supabase SSR session auth cookies (`sb-<ref>-auth-token` and chunked
 * `sb-<ref>-auth-token.0`, `.1`, ...) while deliberately excluding PKCE verifier
 * cookies (`sb-<ref>-auth-token-code-verifier`).
 */
const SUPABASE_AUTH_TOKEN_COOKIE_REGEX = /^sb-.+-auth-token(?:\.\d+)?$/;

const STALE_REFRESH_ERROR_CODES = new Set([
  "refresh_token_not_found",
  "invalid_refresh_token",
  "session_not_found",
  "refresh_token_already_used",
]);

export function isSupabaseAuthTokenCookie(name: string): boolean {
  return SUPABASE_AUTH_TOKEN_COOKIE_REGEX.test(name);
}

export function isStaleRefreshTokenError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as {
    code?: unknown;
    message?: unknown;
  };
  if (
    typeof err.code === "string" &&
    STALE_REFRESH_ERROR_CODES.has(err.code.toLowerCase())
  ) {
    return true;
  }
  if (typeof err.message === "string") {
    const msg = err.message.toLowerCase();
    return (
      msg.includes("refresh token not found") ||
      msg.includes("invalid refresh token") ||
      msg.includes("refresh token already used") ||
      msg.includes("session not found")
    );
  }
  return false;
}

export interface MiddlewareSupabaseClientLike {
  auth: {
    getUser(): Promise<{
      data: { user: { id?: string | null } | null };
      error: unknown;
    }>;
  };
}

export interface UpdateSessionDeps {
  isConfigured?: () => boolean;
  createClient?: (
    getAll: () => Array<{ name: string; value: string }>,
    setAll: SetAllCookies,
  ) => MiddlewareSupabaseClientLike;
}

function defaultCreateMiddlewareClient(
  getAll: () => Array<{ name: string; value: string }>,
  setAll: SetAllCookies,
): MiddlewareSupabaseClientLike {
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
  ) as unknown as MiddlewareSupabaseClientLike;
}

function clearStaleAuthCookies(
  request: NextRequest,
  staleCookieNames: string[],
): NextResponse {
  for (const name of staleCookieNames) {
    request.cookies.delete(name);
  }
  const clearedResponse = NextResponse.next({ request });
  for (const name of staleCookieNames) {
    clearedResponse.cookies.set(name, "", {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    });
  }
  return clearedResponse;
}

/**
 * Refreshes the Supabase auth session on incoming requests via SSR cookies.
 * - Gracefully bypasses if Supabase environment variables are not configured.
 * - Skips unnecessary `getUser()` round-trips for anonymous visitors with no
 *   Supabase auth token cookies.
 * - Detects stale/revoked refresh tokens (`refresh_token_not_found`,
 *   `invalid_refresh_token`, `session_not_found`, `refresh_token_already_used`),
 *   clears the dead `sb-*-auth-token` cookies on both request and response, and
 *   avoids noisy error loops on subsequent requests.
 */
export async function updateSession(
  request: NextRequest,
  deps?: UpdateSessionDeps,
): Promise<NextResponse> {
  let response = NextResponse.next({ request });

  const isConfigured = deps?.isConfigured ?? isSupabaseConfigured;
  if (!isConfigured()) {
    return response;
  }

  const authCookieNames = request.cookies
    .getAll()
    .map((cookie) => cookie.name)
    .filter((name) => isSupabaseAuthTokenCookie(name));

  // Anonymous visitor (no Supabase session cookies) — nothing to refresh.
  if (authCookieNames.length === 0) {
    return response;
  }

  const createClient = deps?.createClient ?? defaultCreateMiddlewareClient;
  const supabase = createClient(
    () => request.cookies.getAll(),
    (cookiesToSet: CookieToSet[]) => {
      for (const { name, value, options } of cookiesToSet) {
        if (!value || options?.maxAge === 0) {
          request.cookies.delete(name);
        } else {
          request.cookies.set(name, value);
        }
      }
      response = NextResponse.next({ request });
      for (const { name, value, options } of cookiesToSet) {
        response.cookies.set(name, value, options);
      }
    },
  );

  try {
    const { error } = await supabase.auth.getUser();
    if (error && isStaleRefreshTokenError(error)) {
      return clearStaleAuthCookies(request, authCookieNames);
    }
  } catch (err) {
    if (isStaleRefreshTokenError(err)) {
      return clearStaleAuthCookies(request, authCookieNames);
    }
    // Allow downstream route handlers / server components to enforce session checks.
  }

  return response;
}
