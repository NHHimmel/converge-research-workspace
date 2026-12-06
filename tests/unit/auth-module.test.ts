import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import type { AuthAndDbClientLike } from "@/lib/authz/guards";
import { AppError } from "@/lib/errors";
import {
  buildAuthCallbackUrl,
  handleAuthCallback,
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

describe("auth/callback - buildAuthCallbackUrl", () => {
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  afterEach(() => {
    if (originalAppUrl === undefined) {
      delete process.env.NEXT_PUBLIC_APP_URL;
    } else {
      process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  it("omits ?next= for default /onboarding and keeps ?next= for recovery or invites", () => {
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";

    expect(buildAuthCallbackUrl("/onboarding")).toBe(
      "http://localhost:3000/auth/callback",
    );
    expect(buildAuthCallbackUrl("/auth/reset-password")).toBe(
      "http://localhost:3000/auth/callback?next=%2Fauth%2Freset-password",
    );
    expect(buildAuthCallbackUrl("/onboarding?invite=tok_123")).toBe(
      "http://localhost:3000/auth/callback?next=%2Fonboarding%3Finvite%3Dtok_123",
    );
  });

  it("uses loopback request host when matching local dev while ignoring untrusted Host headers", () => {
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";

    const loopbackHeaders = new Headers({
      host: "127.0.0.1:3000",
    });
    expect(buildAuthCallbackUrl("/onboarding", loopbackHeaders)).toBe(
      "http://127.0.0.1:3000/auth/callback",
    );

    const portHeaders = new Headers({
      origin: "http://localhost:3001",
    });
    expect(buildAuthCallbackUrl("/onboarding", portHeaders)).toBe(
      "http://localhost:3001/auth/callback",
    );

    const attackerHeaders = new Headers({
      host: "evil.example.com",
      "x-forwarded-host": "evil.example.com",
      origin: "https://evil.example.com",
    });
    expect(buildAuthCallbackUrl("/onboarding", attackerHeaders)).toBe(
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
      "http://localhost:3000/onboarding",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(response.cookies.get("sb-proj-auth-token")?.value).toBe(
      "session-jwt",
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
      "http://localhost:3000/auth/reset-password",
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
      "http://localhost:3000/auth/callback?code=pkce-code-123&next=%2Fauth%2Freset-password",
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
      "http://localhost:3000/onboarding",
    );
  });
});
