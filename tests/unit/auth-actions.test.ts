import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unauthenticatedError } from "@/lib/errors";

const {
  revalidatePathMock,
  headersMock,
  redirectMock,
  isSupabaseConfiguredMock,
  createServerSupabaseClientMock,
  requireSessionMock,
  resetPasswordForEmailMock,
  signUpMock,
  updateUserMock,
  resendMock,
} = vi.hoisted(() => ({
  revalidatePathMock: vi.fn(),
  headersMock: vi.fn(),
  redirectMock: vi.fn((target: string) => {
    throw new Error(`NEXT_REDIRECT:${target}`);
  }),
  isSupabaseConfiguredMock: vi.fn(),
  createServerSupabaseClientMock: vi.fn(),
  requireSessionMock: vi.fn(),
  resetPasswordForEmailMock: vi.fn(),
  signUpMock: vi.fn(),
  updateUserMock: vi.fn(),
  resendMock: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
}));

vi.mock("next/headers", () => ({
  headers: headersMock,
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("@/lib/env", async () => {
  const actual = await vi.importActual<typeof import("@/lib/env")>("@/lib/env");
  return {
    ...actual,
    isSupabaseConfigured: isSupabaseConfiguredMock,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: createServerSupabaseClientMock,
}));

vi.mock("@/lib/authz/guards", () => ({
  requireSession: requireSessionMock,
}));

import {
  requestPasswordResetAction,
  resendVerificationAction,
  signUpAction,
  updatePasswordAction,
} from "@/modules/auth/actions";

describe("auth/actions - password reset & resend verification", () => {
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const originalServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;

    isSupabaseConfiguredMock.mockReturnValue(true);
    headersMock.mockResolvedValue(
      new Headers({
        "x-forwarded-proto": "https",
        "x-forwarded-host": "converge.example.edu",
      }),
    );
    createServerSupabaseClientMock.mockResolvedValue({
      auth: {
        signUp: signUpMock,
        resetPasswordForEmail: resetPasswordForEmailMock,
        updateUser: updateUserMock,
        resend: resendMock,
      },
    });
    requireSessionMock.mockResolvedValue({
      userId: "11111111-1111-4111-8111-111111111111",
      email: "ada@university.edu",
    });
  });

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
    if (originalServiceKey === undefined) {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    } else {
      process.env.SUPABASE_SERVICE_ROLE_KEY = originalServiceKey;
    }
  });

  it("requestPasswordResetAction sends live /auth/callback?next=/update-password redirect and surfaces rate-limit errors", async () => {
    resetPasswordForEmailMock.mockResolvedValueOnce({ error: null });

    const formData = new FormData();
    formData.set("email", "  Ada@University.EDU ");

    const res = await requestPasswordResetAction(null, formData);

    expect(resetPasswordForEmailMock).toHaveBeenCalledWith("ada@university.edu", {
      redirectTo:
        "https://converge.example.edu/auth/callback?next=%2Fupdate-password",
    });
    expect(res).toEqual({
      ok: true,
      message:
        "If an account exists for this email, a password reset link has been sent.",
    });

    // Surfaces Supabase rate-limit cooldown error clearly (not swallowed as success)
    resetPasswordForEmailMock.mockResolvedValueOnce({
      error: {
        status: 429,
        code: "over_email_send_rate_limit",
        message:
          "For security purposes, you can only request this after 45 seconds.",
      },
    });

    const rateLimited = await requestPasswordResetAction(null, formData);
    expect(rateLimited).toEqual({
      ok: false,
      error:
        "For security purposes, you can only request this after 45 seconds.",
      code: "RATE_LIMITED",
    });
  });

  it("updatePasswordAction validates passwords, checks recovery session, calls updateUser, revalidates, and redirects to /dashboard", async () => {
    // Mismatched passwords rejected before calling Supabase
    const mismatchForm = new FormData();
    mismatchForm.set("password", "new-password-123");
    mismatchForm.set("confirmPassword", "other-password-123");

    const mismatchRes = await updatePasswordAction(null, mismatchForm);
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) {
      expect(mismatchRes.code).toBe("VALIDATION_ERROR");
      expect(mismatchRes.fieldErrors?.confirmPassword).toBeDefined();
    }
    expect(updateUserMock).not.toHaveBeenCalled();

    // Missing/expired session returns UNAUTHENTICATED cleanly
    requireSessionMock.mockRejectedValueOnce(unauthenticatedError());
    const validForm = new FormData();
    validForm.set("password", "new-password-123");
    validForm.set("confirmPassword", "new-password-123");

    const expiredRes = await updatePasswordAction(null, validForm);
    expect(expiredRes).toEqual({
      ok: false,
      error:
        "Your password reset session has expired or is invalid. Please request a new reset link.",
      code: "UNAUTHENTICATED",
    });

    // Valid session updates password, revalidates layout, and redirects to /dashboard
    updateUserMock.mockResolvedValueOnce({ error: null });
    await expect(updatePasswordAction(null, validForm)).rejects.toThrow(
      "NEXT_REDIRECT:/dashboard",
    );
    expect(updateUserMock).toHaveBeenCalledWith({
      password: "new-password-123",
    });
    expect(revalidatePathMock).toHaveBeenCalledWith("/", "layout");
    expect(redirectMock).toHaveBeenCalledWith("/dashboard");
  });

  it("resendVerificationAction uses live siteUrl emailRedirectTo, surfaces Supabase errors, and returns exact success copy", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://converge.lab.org/";
    resendMock.mockResolvedValueOnce({ error: null });

    const formData = new FormData();
    formData.set("email", "researcher@lab.org");

    const res = await resendVerificationAction(null, formData);

    expect(resendMock).toHaveBeenCalledWith({
      type: "signup",
      email: "researcher@lab.org",
      options: {
        emailRedirectTo: "https://converge.lab.org/auth/callback",
      },
    });
    expect(res).toEqual({
      ok: true,
      message:
        "If an unverified account exists for this email, a new verification link has been sent.",
    });

    // Invite token is preserved in emailRedirectTo when present
    resendMock.mockResolvedValueOnce({ error: null });
    const inviteForm = new FormData();
    inviteForm.set("email", "researcher@lab.org");
    inviteForm.set("invite", "tok_abc123");
    await resendVerificationAction(null, inviteForm);
    expect(resendMock).toHaveBeenLastCalledWith({
      type: "signup",
      email: "researcher@lab.org",
      options: {
        emailRedirectTo:
          "https://converge.lab.org/auth/callback?next=%2Fonboarding%3Finvite%3Dtok_abc123",
      },
    });

    // Rate-limit error from Supabase is surfaced verbatim instead of masked as success
    resendMock.mockResolvedValueOnce({
      error: {
        status: 429,
        code: "over_email_send_rate_limit",
        message:
          "For security purposes, you can only request this after 58 seconds.",
      },
    });
    const rateLimited = await resendVerificationAction(null, formData);
    expect(rateLimited).toEqual({
      ok: false,
      error:
        "For security purposes, you can only request this after 58 seconds.",
      code: "RATE_LIMITED",
    });

    // Generic Supabase delivery error is surfaced clearly
    resendMock.mockResolvedValueOnce({
      error: {
        status: 400,
        code: "email_address_invalid",
        message: "Email address is not eligible for signup resend.",
      },
    });
    const failed = await resendVerificationAction(null, formData);
    expect(failed).toEqual({
      ok: false,
      error: "Email address is not eligible for signup resend.",
      code: "VALIDATION_ERROR",
    });
  });

  it("signUpAction uses live siteUrl emailRedirectTo and surfaces 429 over_email_send_rate_limit cleanly", async () => {
    signUpMock.mockResolvedValueOnce({
      data: { user: { id: "u-1", email_confirmed_at: null }, session: null },
      error: null,
    });

    const formData = new FormData();
    formData.set("email", "new.researcher@university.edu");
    formData.set("password", "strong-password-123");
    formData.set("displayName", "New Researcher");

    await expect(signUpAction(null, formData)).rejects.toThrow(
      "NEXT_REDIRECT:/auth/verify-email?email=new.researcher%40university.edu",
    );
    expect(signUpMock).toHaveBeenCalledWith({
      email: "new.researcher@university.edu",
      password: "strong-password-123",
      options: {
        data: { display_name: "New Researcher" },
        emailRedirectTo:
          "https://converge.example.edu/auth/callback?next=%2Fonboarding",
      },
    });

    // Generic over_email_send_rate_limit returns clear actionable guidance
    signUpMock.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: {
        status: 429,
        code: "over_email_send_rate_limit",
        message: "email rate limit exceeded",
      },
    });
    const rateLimited = await signUpAction(null, formData);
    expect(rateLimited).toEqual({
      ok: false,
      error:
        "Email rate limit reached. Please wait a few minutes before requesting another verification email, or sign in if you already created an account.",
      code: "RATE_LIMITED",
    });

    // Specific security cooldown message is preserved verbatim
    signUpMock.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: {
        status: 429,
        code: "over_email_send_rate_limit",
        message:
          "For security purposes, you can only request this after 52 seconds.",
      },
    });
    const cooldown = await signUpAction(null, formData);
    expect(cooldown).toEqual({
      ok: false,
      error:
        "For security purposes, you can only request this after 52 seconds.",
      code: "RATE_LIMITED",
    });
  });
});
