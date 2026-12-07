import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthAndDbClientLike } from "@/lib/authz/guards";
import { AppError } from "@/lib/errors";
import {
  isStaleRefreshTokenError,
  isSupabaseAuthTokenCookie,
  updateSession,
} from "@/lib/supabase/middleware";
import {
  buildAuthCallbackUrl,
  handleAuthCallback,
  resolveSiteUrl,
  type AuthCallbackClientLike,
  type AuthCallbackErrorLike,
  type CallbackCookieToSet,
} from "@/modules/auth/callback";
import {
  forgotPasswordSchema,
  onboardingSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  sanitizeNextPath,
  signInSchema,
  signUpSchema,
  updateProfileSchema,
} from "@/modules/auth/schemas";
import {
  getCurrentUserProfile,
  getOptionalSessionUser,
  isMinimalProfileComplete,
  updateUserProfile,
  type UserProfileDbClientLike,
} from "@/modules/auth/service";

const USER_1 = "11111111-1111-4111-8111-111111111111";

interface MockUserDbState {
  selectRow?: Record<string, unknown> | null;
  selectError?: unknown;
  updateResultRow?: Record<string, unknown> | null;
  updateError?: unknown;
  capturedUpdates: Array<{
    table: string;
    values: Record<string, unknown>;
    eqColumn?: string;
    eqValue?: string;
  }>;
}

function createMockUserDbClient(
  state: MockUserDbState,
): UserProfileDbClientLike {
  return {
    from(table: string) {
      return {
        select() {
          const filters: Record<string, string> = {};
          const chain = {
            eq(col: string, val: string) {
              filters[col] = val;
              return chain;
            },
            async maybeSingle() {
              if (state.selectError) {
                return { data: null, error: state.selectError };
              }
              if (
                table === "users" &&
                state.selectRow &&
                filters.id === state.selectRow.id
              ) {
                return { data: state.selectRow, error: null };
              }
              return { data: null, error: null };
            },
          };
          return chain;
        },
        update(values: Record<string, unknown>) {
          return {
            eq(col: string, val: string) {
              state.capturedUpdates.push({
                table,
                values,
                eqColumn: col,
                eqValue: val,
              });
              return {
                select() {
                  return {
                    async maybeSingle() {
                      if (state.updateError) {
                        return { data: null, error: state.updateError };
                      }
                      if (
                        table === "users" &&
                        state.updateResultRow &&
                        val === state.updateResultRow.id
                      ) {
                        return { data: state.updateResultRow, error: null };
                      }
                      return { data: null, error: null };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
}

describe("auth/schemas - sanitizeNextPath", () => {
  it("allows valid single-leading-slash relative app paths", () => {
    expect(sanitizeNextPath("/dashboard")).toBe("/dashboard");
    expect(sanitizeNextPath("/invitations/abc?x=1")).toBe(
      "/invitations/abc?x=1",
    );
    expect(sanitizeNextPath("  /groups/123?tab=members#top  ")).toBe(
      "/groups/123?tab=members#top",
    );
    expect(sanitizeNextPath("/")).toBe("/");
  });

  it("rejects open-redirect vectors and falls back safely", () => {
    const vectors = [
      "//evil.com",
      "///evil.com",
      "https://evil.com",
      "http://evil.com/path",
      "/\\evil.com",
      "\\evil.com",
      "/path\\to\\file",
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "/%2fevil.com",
      "/%5cevil.com",
      "/dashboard\nLocation: https://evil.com",
      "/dashboard\0",
      "dashboard",
      "",
      "   ",
      null,
      undefined,
    ];

    for (const vector of vectors) {
      expect(sanitizeNextPath(vector, "/onboarding")).toBe("/onboarding");
    }

    expect(sanitizeNextPath("//evil.com")).toBe("/dashboard");
    expect(sanitizeNextPath("https://evil.com", "https://bad-fallback.com")).toBe(
      "/dashboard",
    );
  });
});

describe("auth/schemas - Zod auth & profile validation", () => {
  it("validates signUpSchema and rejects short passwords", () => {
    const valid = signUpSchema.parse({
      email: "  Student@University.EDU ",
      password: "strong-password-123",
      displayName: "  Ada Lovelace  ",
      invite: "  tok_abc-123  ",
    });

    expect(valid).toEqual({
      email: "student@university.edu",
      password: "strong-password-123",
      displayName: "Ada Lovelace",
      invite: "tok_abc-123",
    });

    expect(
      signUpSchema.safeParse({
        email: "student@university.edu",
        password: "short",
        displayName: "Ada",
      }).success,
    ).toBe(false);

    expect(
      signUpSchema.safeParse({
        email: "student@university.edu",
        password: "a".repeat(129),
        displayName: "Ada",
      }).success,
    ).toBe(false);

    expect(
      signUpSchema.safeParse({
        email: "student@university.edu",
        password: "valid-password",
        displayName: "Ada",
        invite: "../bad/path",
      }).success,
    ).toBe(false);
  });

  it("validates signInSchema, forgotPasswordSchema, and resendVerificationSchema", () => {
    const signIn = signInSchema.parse({
      email: "User@Example.com",
      password: "secret",
      invite: "",
      next: "/groups/1",
    });
    expect(signIn).toEqual({
      email: "user@example.com",
      password: "secret",
      invite: undefined,
      next: "/groups/1",
    });

    expect(
      signInSchema.safeParse({ email: "user@example.com", password: "" })
        .success,
    ).toBe(false);

    expect(forgotPasswordSchema.parse({ email: "  A@B.CO " })).toEqual({
      email: "a@b.co",
    });
    expect(
      resendVerificationSchema.parse({ email: "A@B.CO", invite: "" }),
    ).toEqual({
      email: "a@b.co",
      invite: undefined,
    });
  });

  it("validates resetPasswordSchema and rejects mismatched confirmPassword", () => {
    expect(
      resetPasswordSchema.safeParse({
        password: "new-password-123",
        confirmPassword: "different-password-123",
      }).success,
    ).toBe(false);

    expect(
      resetPasswordSchema.safeParse({
        password: "short",
        confirmPassword: "short",
      }).success,
    ).toBe(false);

    expect(
      resetPasswordSchema.parse({
        password: "new-password-123",
        confirmPassword: "new-password-123",
      }),
    ).toEqual({
      password: "new-password-123",
      confirmPassword: "new-password-123",
    });
  });

  it("validates onboardingSchema & updateProfileSchema avatarUrl and researchInterests", () => {
    const parsed = updateProfileSchema.parse({
      displayName: "  Grace Hopper ",
      shortBio: "   ",
      institution: "  Yale University ",
      academicLevel: "",
      researchInterests: " Compilers , Systems, compilers , , Formal Methods ",
      avatarUrl: "",
    });

    expect(parsed).toEqual({
      displayName: "Grace Hopper",
      shortBio: null,
      institution: "Yale University",
      academicLevel: null,
      researchInterests: ["Compilers", "Systems", "Formal Methods"],
      avatarUrl: null,
    });

    const withHttpsAvatar = onboardingSchema.parse({
      displayName: "Grace Hopper",
      avatarUrl: "https://example.com/a.png",
      researchInterests: ["ML", "ML"],
    });
    expect(withHttpsAvatar.avatarUrl).toBe("https://example.com/a.png");
    expect(withHttpsAvatar.researchInterests).toEqual(["ML"]);

    expect(
      updateProfileSchema.safeParse({
        displayName: "Grace Hopper",
        avatarUrl: "http://example.com/a.png",
      }).success,
    ).toBe(false);

    expect(
      onboardingSchema.safeParse({
        displayName: "Grace Hopper",
        avatarUrl: "http://example.com/a.png",
      }).success,
    ).toBe(false);

    expect(
      updateProfileSchema.safeParse({
        displayName: "Grace Hopper",
        avatarUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      updateProfileSchema.safeParse({
        displayName: "Grace Hopper",
        avatarUrl: "data:image/png;base64,AAAA",
      }).success,
    ).toBe(false);

    const elevenInterests = Array.from(
      { length: 11 },
      (_, idx) => `Topic ${idx + 1}`,
    ).join(", ");
    expect(
      updateProfileSchema.safeParse({
        displayName: "Grace Hopper",
        researchInterests: elevenInterests,
      }).success,
    ).toBe(false);

    expect(
      updateProfileSchema.safeParse({
        displayName: "Grace Hopper",
        researchInterests: "a".repeat(41),
      }).success,
    ).toBe(false);

    expect(
      updateProfileSchema.safeParse({
        displayName: "Grace Hopper",
        shortBio: "b".repeat(301),
      }).success,
    ).toBe(false);
  });
});

describe("auth/service", () => {
  it("getCurrentUserProfile reads public.users and maps to UserProfile", async () => {
    const dbState: MockUserDbState = {
      selectRow: {
        id: USER_1,
        email: "ada@university.edu",
        email_verified_at: "2026-01-01T00:00:00.000Z",
        display_name: "Ada Lovelace",
        avatar_url: "https://example.com/ada.png",
        short_bio: "Mathematician",
        institution: "Oxford",
        academic_level: "PhD",
        research_interests: ["Algorithms", "Computation"],
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-02T00:00:00.000Z",
      },
      capturedUpdates: [],
    };
    const client = createMockUserDbClient(dbState);

    const profile = await getCurrentUserProfile(USER_1, client);
    expect(profile).toEqual({
      id: USER_1,
      email: "ada@university.edu",
      emailVerifiedAt: "2026-01-01T00:00:00.000Z",
      displayName: "Ada Lovelace",
      avatarUrl: "https://example.com/ada.png",
      shortBio: "Mathematician",
      institution: "Oxford",
      academicLevel: "PhD",
      researchInterests: ["Algorithms", "Computation"],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    });

    expect(
      await getCurrentUserProfile(
        "22222222-2222-4222-8222-222222222222",
        client,
      ),
    ).toBeNull();

    await expect(
      getCurrentUserProfile("not-a-uuid", client),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      status: 400,
    });
  });

  it("updateUserProfile updates only allowed profile columns and never includes email or email_verified_at", async () => {
    const dbState: MockUserDbState = {
      updateResultRow: {
        id: USER_1,
        email: "ada@university.edu",
        email_verified_at: "2026-01-01T00:00:00.000Z",
        display_name: "Ada King",
        avatar_url: null,
        short_bio: "Updated bio",
        institution: "Cambridge",
        academic_level: "Postdoc",
        research_interests: ["Systems", "ML"],
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-03T00:00:00.000Z",
      },
      capturedUpdates: [],
    };
    const client = createMockUserDbClient(dbState);

    // Deliberately pass disallowed email / emailVerifiedAt keys at runtime
    const unsafeInput = {
      displayName: "  Ada King ",
      shortBio: " Updated bio ",
      institution: "Cambridge",
      academicLevel: "Postdoc",
      researchInterests: "Systems, ML, systems",
      avatarUrl: "",
      email: "attacker@evil.com",
      emailVerifiedAt: null,
      email_verified_at: null,
    } as Parameters<typeof updateUserProfile>[1];

    const updated = await updateUserProfile(USER_1, unsafeInput, client);

    expect(dbState.capturedUpdates).toHaveLength(1);
    const captured = dbState.capturedUpdates[0];
    expect(captured).toBeDefined();
    expect(captured?.table).toBe("users");
    expect(captured?.eqColumn).toBe("id");
    expect(captured?.eqValue).toBe(USER_1);
    expect(captured?.values).toEqual({
      display_name: "Ada King",
      avatar_url: null,
      short_bio: "Updated bio",
      institution: "Cambridge",
      academic_level: "Postdoc",
      research_interests: ["Systems", "ML"],
    });
    expect("email" in (captured?.values ?? {})).toBe(false);
    expect("email_verified_at" in (captured?.values ?? {})).toBe(false);
    expect(updated.displayName).toBe("Ada King");
    expect(updated.email).toBe("ada@university.edu");
  });

  it("updateUserProfile rejects invalid input and throws NOT_FOUND when row is missing", async () => {
    const dbState: MockUserDbState = {
      updateResultRow: null,
      capturedUpdates: [],
    };
    const client = createMockUserDbClient(dbState);

    await expect(
      updateUserProfile(
        USER_1,
        { displayName: "Ada", avatarUrl: "javascript:alert(1)" },
        client,
      ),
    ).rejects.toBeInstanceOf(AppError);

    await expect(
      updateUserProfile(USER_1, { displayName: "Ada" }, client),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });
  });

  it("getOptionalSessionUser returns session user or null without throwing", async () => {
    const authedClient: AuthAndDbClientLike = {
      auth: {
        async getUser() {
          return {
            data: {
              user: {
                id: USER_1,
                email: "ada@university.edu",
                email_confirmed_at: "2026-01-01T00:00:00.000Z",
              },
            },
            error: null,
          };
        },
      },
      from() {
        return {
          select() {
            const chain = {
              eq() {
                return chain;
              },
              async maybeSingle() {
                return { data: null, error: null };
              },
            };
            return chain;
          },
        };
      },
    };

    expect(await getOptionalSessionUser(authedClient)).toEqual({
      userId: USER_1,
      email: "ada@university.edu",
      emailVerifiedAt: "2026-01-01T00:00:00.000Z",
    });

    const throwingClient: AuthAndDbClientLike = {
      auth: {
        async getUser() {
          throw new Error("network down");
        },
      },
      from: authedClient.from,
    };

    expect(await getOptionalSessionUser(throwingClient)).toBeNull();
  });

  it("isMinimalProfileComplete checks trimmed displayName", () => {
    expect(isMinimalProfileComplete({ displayName: "Ada" })).toBe(true);
    expect(isMinimalProfileComplete({ displayName: "   " })).toBe(false);
    expect(isMinimalProfileComplete({ displayName: "" })).toBe(false);
    expect(isMinimalProfileComplete(null)).toBe(false);
  });
});

describe("auth/callback - resolveSiteUrl & buildAuthCallbackUrl", () => {
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const originalVercelUrl = process.env.VERCEL_URL;

  afterEach(() => {
    if (originalSiteUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
    }
    if (originalAppUrl === undefined) {
      delete process.env.NEXT_PUBLIC_APP_URL;
    } else {
      process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
    if (originalVercelUrl === undefined) {
      delete process.env.VERCEL_URL;
    } else {
      process.env.VERCEL_URL = originalVercelUrl;
    }
  });

  it("resolves live siteUrl from NEXT_PUBLIC_SITE_URL, request headers, or VERCEL_URL without hardcoding localhost", () => {
    // 1. Explicit NEXT_PUBLIC_SITE_URL strips trailing slash and ignores untrusted Host/Origin
    process.env.NEXT_PUBLIC_SITE_URL = "https://converge.research.edu/";
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.VERCEL_URL;

    const attackerHeaders = new Headers({
      host: "evil.example.com",
      "x-forwarded-host": "evil.example.com",
      origin: "https://evil.example.com",
    });
    expect(resolveSiteUrl(attackerHeaders)).toBe("https://converge.research.edu");

    // 2. When NEXT_PUBLIC_SITE_URL is unset and NEXT_PUBLIC_APP_URL is localhost, prefers live request headers
    delete process.env.NEXT_PUBLIC_SITE_URL;
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";

    const liveForwardedHeaders = new Headers({
      "x-forwarded-proto": "https",
      "x-forwarded-host": "converge-live.vercel.app",
    });
    expect(resolveSiteUrl(liveForwardedHeaders)).toBe(
      "https://converge-live.vercel.app",
    );

    const liveOriginHeaders = new Headers({
      origin: "https://app.converge.io",
    });
    expect(resolveSiteUrl(liveOriginHeaders)).toBe("https://app.converge.io");

    // 3. Falls back to VERCEL_URL when headers are absent
    process.env.VERCEL_URL = "converge-preview.vercel.app";
    expect(resolveSiteUrl(null)).toBe("https://converge-preview.vercel.app");

    // 4. Final loopback fallback when no live origin or env is available
    delete process.env.VERCEL_URL;
    expect(resolveSiteUrl(null)).toBe("http://localhost:3000");
  });

  it("omits ?next= for default /dashboard and keeps ?next= for /update-password or invites", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://converge.example.com/";
    delete process.env.NEXT_PUBLIC_APP_URL;

    expect(buildAuthCallbackUrl("/dashboard")).toBe(
      "https://converge.example.com/auth/callback",
    );
    expect(buildAuthCallbackUrl("/update-password")).toBe(
      "https://converge.example.com/auth/callback?next=%2Fupdate-password",
    );
    expect(buildAuthCallbackUrl("/onboarding?invite=tok_123")).toBe(
      "https://converge.example.com/auth/callback?next=%2Fonboarding%3Finvite%3Dtok_123",
    );
  });

  it("uses loopback request host when matching local dev while ignoring untrusted Host headers", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
    delete process.env.NEXT_PUBLIC_APP_URL;

    const loopbackHeaders = new Headers({
      host: "127.0.0.1:3000",
    });
    expect(buildAuthCallbackUrl("/dashboard", loopbackHeaders)).toBe(
      "http://127.0.0.1:3000/auth/callback",
    );

    const portHeaders = new Headers({
      origin: "http://localhost:3001",
    });
    expect(buildAuthCallbackUrl("/dashboard", portHeaders)).toBe(
      "http://localhost:3001/auth/callback",
    );

    const attackerHeaders = new Headers({
      host: "evil.example.com",
      "x-forwarded-host": "evil.example.com",
      origin: "https://evil.example.com",
    });
    expect(buildAuthCallbackUrl("/dashboard", attackerHeaders)).toBe(
      "http://localhost:3000/auth/callback",
    );
  });
});

interface MockCallbackOptions {
  exchangeError?: AuthCallbackErrorLike | null;
  verifyError?: AuthCallbackErrorLike | null;
  sessionUserId?: string | null;
  cookiesOnSuccess?: CallbackCookieToSet[];
}

function createMockCallbackClient(
  opts: MockCallbackOptions = {},
): (
  getAll: () => Array<{ name: string; value: string }>,
  setAll: (cookiesToSet: CallbackCookieToSet[]) => void,
) => AuthCallbackClientLike {
  return (_getAll, setAll) => ({
    auth: {
      async exchangeCodeForSession() {
        if (!opts.exchangeError && opts.cookiesOnSuccess) {
          setAll(opts.cookiesOnSuccess);
        }
        return { error: opts.exchangeError ?? null };
      },
      async verifyOtp() {
        if (!opts.verifyError && opts.cookiesOnSuccess) {
          setAll(opts.cookiesOnSuccess);
        }
        return { error: opts.verifyError ?? null };
      },
      async getUser() {
        return {
          data: {
            user: opts.sessionUserId ? { id: opts.sessionUserId } : null,
          },
          error: null,
        };
      },
    },
  });
}

describe("auth/callback - handleAuthCallback", () => {
  it("exchanges PKCE code, attaches session cookies to the redirect, and sets no-store headers", async () => {
    const request = new NextRequest(
      "http://localhost:3000/auth/callback?code=pkce-code-123",
      {
        headers: {
          cookie: "sb-proj-auth-token-code-verifier=verifier-abc",
        },
      },
    );

    const response = await handleAuthCallback(request, {
      isConfigured: () => true,
      createClient: createMockCallbackClient({
        cookiesOnSuccess: [
          {
            name: "sb-proj-auth-token",
            value: "session-jwt",
            options: { httpOnly: true, path: "/", sameSite: "lax" },
          },
        ],
      }),
    });

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/dashboard",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(response.cookies.get("sb-proj-auth-token")?.value).toBe(
      "session-jwt",
    );

    // Recovery PKCE exchange with ?next=/update-password redirects to /update-password
    const recoveryPkceRequest = new NextRequest(
      "https://converge.example.com/auth/callback?code=recovery-code-456&next=%2Fupdate-password",
      {
        headers: {
          cookie: "sb-proj-auth-token-code-verifier=verifier-xyz",
        },
      },
    );
    const recoveryPkceResponse = await handleAuthCallback(recoveryPkceRequest, {
      isConfigured: () => true,
      createClient: createMockCallbackClient({
        cookiesOnSuccess: [
          {
            name: "sb-proj-auth-token",
            value: "recovery-jwt",
            options: { httpOnly: true, path: "/", sameSite: "lax" },
          },
        ],
      }),
    });
    expect(recoveryPkceResponse.status).toBe(307);
    expect(recoveryPkceResponse.headers.get("location")).toBe(
      "https://converge.example.com/update-password",
    );
    expect(recoveryPkceResponse.cookies.get("sb-proj-auth-token")?.value).toBe(
      "recovery-jwt",
    );
  });

  it("handles token_hash + type for signup and recovery and attaches session cookies", async () => {
    const signupRequest = new NextRequest(
      "http://localhost:3000/auth/callback?token_hash=hash_1&type=signup&invite=inv_42",
    );
    const signupResponse = await handleAuthCallback(signupRequest, {
      isConfigured: () => true,
      createClient: createMockCallbackClient({
        cookiesOnSuccess: [
          {
            name: "sb-proj-auth-token",
            value: "otp-session",
            options: { httpOnly: true, path: "/" },
          },
        ],
      }),
    });

    expect(signupResponse.status).toBe(307);
    expect(signupResponse.headers.get("location")).toBe(
      "http://localhost:3000/onboarding?invite=inv_42",
    );
    expect(signupResponse.cookies.get("sb-proj-auth-token")?.value).toBe(
      "otp-session",
    );

    const recoveryRequest = new NextRequest(
      "http://localhost:3000/auth/callback?token_hash=hash_2&type=recovery",
    );
    const recoveryResponse = await handleAuthCallback(recoveryRequest, {
      isConfigured: () => true,
      createClient: createMockCallbackClient({
        cookiesOnSuccess: [
          {
            name: "sb-proj-auth-token",
            value: "recovery-session",
            options: { httpOnly: true, path: "/" },
          },
        ],
      }),
    });

    expect(recoveryResponse.status).toBe(307);
    expect(recoveryResponse.headers.get("location")).toBe(
      "http://localhost:3000/update-password",
    );
    expect(recoveryResponse.cookies.get("sb-proj-auth-token")?.value).toBe(
      "recovery-session",
    );
  });

  it("redirects signup PKCE missing-verifier failures to /auth/signin?verified=1 while keeping recovery failures as error", async () => {
    const signupCrossBrowserRequest = new NextRequest(
      "http://localhost:3000/auth/callback?code=pkce-code-123&next=%2Fonboarding%3Finvite%3Dinv_99",
    );
    const signupResponse = await handleAuthCallback(signupCrossBrowserRequest, {
      isConfigured: () => true,
      createClient: createMockCallbackClient({
        exchangeError: {
          name: "AuthPKCECodeVerifierMissingError",
          message: "PKCE code verifier not found in storage.",
        },
      }),
    });

    expect(signupResponse.status).toBe(307);
    expect(signupResponse.headers.get("location")).toBe(
      "http://localhost:3000/auth/signin?verified=1&invite=inv_99",
    );
    expect(signupResponse.headers.get("cache-control")).toBe("private, no-store");

    const recoveryMissingVerifierRequest = new NextRequest(
      "http://localhost:3000/auth/callback?code=pkce-code-123&next=%2Fupdate-password",
    );
    const recoveryResponse = await handleAuthCallback(
      recoveryMissingVerifierRequest,
      {
        isConfigured: () => true,
        createClient: createMockCallbackClient({
          exchangeError: {
            name: "AuthPKCECodeVerifierMissingError",
            message: "PKCE code verifier not found in storage.",
          },
        }),
      },
    );

    expect(recoveryResponse.status).toBe(307);
    expect(recoveryResponse.headers.get("location")).toBe(
      "http://localhost:3000/auth/signin?error=auth_callback_failed",
    );
  });

  it("handles Supabase error query parameters, already-authenticated sessions, and open-redirect sanitization", async () => {
    const expiredRequest = new NextRequest(
      "http://localhost:3000/auth/callback?error=access_denied&error_code=otp_expired&invite=inv_7",
    );
    const expiredResponse = await handleAuthCallback(expiredRequest, {
      isConfigured: () => true,
      createClient: createMockCallbackClient(),
    });
    expect(expiredResponse.status).toBe(307);
    expect(expiredResponse.headers.get("location")).toBe(
      "http://localhost:3000/auth/signin?error=auth_callback_failed&invite=inv_7",
    );

    const alreadyAuthedRequest = new NextRequest(
      "http://localhost:3000/auth/callback?code=used-code&next=//evil.com",
      {
        headers: {
          cookie: "sb-proj-auth-token-code-verifier=verifier-abc",
        },
      },
    );
    const alreadyAuthedResponse = await handleAuthCallback(
      alreadyAuthedRequest,
      {
        isConfigured: () => true,
        createClient: createMockCallbackClient({
          exchangeError: { status: 400, code: "bad_code", message: "used" },
          sessionUserId: USER_1,
        }),
      },
    );
    expect(alreadyAuthedResponse.status).toBe(307);
    expect(alreadyAuthedResponse.headers.get("location")).toBe(
      "http://localhost:3000/dashboard",
    );
  });
});

describe("supabase/middleware - updateSession stale refresh token handling", () => {
  it("matches only Supabase session auth token cookies and detects stale refresh token errors", () => {
    expect(isSupabaseAuthTokenCookie("sb-abcdef-auth-token")).toBe(true);
    expect(isSupabaseAuthTokenCookie("sb-abcdef-auth-token.0")).toBe(true);
    expect(isSupabaseAuthTokenCookie("sb-abcdef-auth-token.12")).toBe(true);
    expect(
      isSupabaseAuthTokenCookie("sb-abcdef-auth-token-code-verifier"),
    ).toBe(false);
    expect(isSupabaseAuthTokenCookie("session_theme")).toBe(false);

    expect(
      isStaleRefreshTokenError({
        status: 400,
        code: "refresh_token_not_found",
        message: "Invalid Refresh Token: Refresh Token Not Found",
      }),
    ).toBe(true);
    expect(
      isStaleRefreshTokenError({ code: "invalid_refresh_token" }),
    ).toBe(true);
    expect(isStaleRefreshTokenError({ code: "session_not_found" })).toBe(true);
    expect(
      isStaleRefreshTokenError({ code: "refresh_token_already_used" }),
    ).toBe(true);
    expect(
      isStaleRefreshTokenError(
        new Error("Invalid Refresh Token: Refresh Token Not Found"),
      ),
    ).toBe(true);
    expect(isStaleRefreshTokenError({ code: "network_error" })).toBe(false);
    expect(isStaleRefreshTokenError(null)).toBe(false);
  });

  it("skips getUser() for anonymous visitors without sb-*-auth-token cookies", async () => {
    const createClient = vi.fn();

    const anonReq = new NextRequest("https://converge.example.com/auth/signin");
    const anonRes = await updateSession(anonReq, {
      isConfigured: () => true,
      createClient,
    });
    expect(anonRes.status).toBe(200);
    expect(createClient).not.toHaveBeenCalled();

    // PKCE code verifier alone is not a session auth token cookie
    const pkceOnlyReq = new NextRequest(
      "https://converge.example.com/auth/signin",
      {
        headers: {
          cookie: "sb-proj-auth-token-code-verifier=pkce_verifier_123",
        },
      },
    );
    await updateSession(pkceOnlyReq, {
      isConfigured: () => true,
      createClient,
    });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("clears stale auth cookies (including chunks) on returned or thrown refresh_token_not_found without touching PKCE or unrelated cookies", async () => {
    // 1. Returned { error } from getUser()
    const staleReq = new NextRequest("https://converge.example.com/dashboard", {
      headers: {
        cookie: [
          "sb-proj-auth-token=dead_jwt",
          "sb-proj-auth-token.0=chunk0",
          "sb-proj-auth-token.1=chunk1",
          "sb-proj-auth-token-code-verifier=keep_pkce",
          "prefs=editorial",
        ].join("; "),
      },
    });

    const res1 = await updateSession(staleReq, {
      isConfigured: () => true,
      createClient: () => ({
        auth: {
          async getUser() {
            return {
              data: { user: null },
              error: {
                status: 400,
                code: "refresh_token_not_found",
                message: "Invalid Refresh Token: Refresh Token Not Found",
              },
            };
          },
        },
      }),
    });

    for (const staleName of [
      "sb-proj-auth-token",
      "sb-proj-auth-token.0",
      "sb-proj-auth-token.1",
    ]) {
      const setCookie = res1.cookies.get(staleName);
      expect(setCookie?.value).toBe("");
      expect(staleReq.cookies.get(staleName)).toBeUndefined();
    }
    expect(res1.cookies.get("sb-proj-auth-token-code-verifier")).toBeUndefined();
    expect(staleReq.cookies.get("sb-proj-auth-token-code-verifier")?.value).toBe(
      "keep_pkce",
    );
    expect(staleReq.cookies.get("prefs")?.value).toBe("editorial");

    // 2. Thrown AuthApiError from getUser()
    const thrownReq = new NextRequest("https://converge.example.com/saved", {
      headers: {
        cookie: "sb-proj-auth-token=dead_jwt; prefs=editorial",
      },
    });
    const res2 = await updateSession(thrownReq, {
      isConfigured: () => true,
      createClient: () => ({
        auth: {
          async getUser() {
            throw Object.assign(
              new Error("Invalid Refresh Token: Refresh Token Not Found"),
              { status: 400, code: "refresh_token_not_found" },
            );
          },
        },
      }),
    });
    expect(res2.cookies.get("sb-proj-auth-token")?.value).toBe("");
    expect(thrownReq.cookies.get("sb-proj-auth-token")).toBeUndefined();
    expect(thrownReq.cookies.get("prefs")?.value).toBe("editorial");
  });

  it("refreshes valid sessions normally via setAll without clearing valid cookies", async () => {
    const validReq = new NextRequest("https://converge.example.com/dashboard", {
      headers: {
        cookie: "sb-proj-auth-token=valid_jwt",
      },
    });

    const res = await updateSession(validReq, {
      isConfigured: () => true,
      createClient: (_getAll, setAll) => ({
        auth: {
          async getUser() {
            setAll([
              {
                name: "sb-proj-auth-token",
                value: "refreshed_jwt",
                options: { httpOnly: true, path: "/", sameSite: "lax" },
              },
            ]);
            return {
              data: { user: { id: USER_1 } },
              error: null,
            };
          },
        },
      }),
    });

    expect(res.cookies.get("sb-proj-auth-token")?.value).toBe("refreshed_jwt");
    expect(validReq.cookies.get("sb-proj-auth-token")?.value).toBe(
      "refreshed_jwt",
    );
  });
});
