import { afterEach, describe, expect, it } from "vitest";
import {
  canManageTargetRole,
  canModerateResource,
  hasRequiredRole,
  requireGroupMember,
  requireProjectAccess,
  requireSession,
  ROLE_RANK,
  type AuthAndDbClientLike,
  type DbClientLike,
} from "@/lib/authz/guards";
import {
  generateInvitationToken,
  hashInvitationToken,
} from "@/lib/authz/tokens";
import { AppError } from "@/lib/errors";
import { assertSameOrigin } from "@/lib/http/origin";

const USER_1 = "11111111-1111-4111-8111-111111111111";
const USER_2 = "22222222-2222-4222-8222-222222222222";
const GROUP_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const GROUP_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROJECT_1 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function createMockDbClient(handlers: {
  groupMember?: Record<string, unknown> | null;
  project?: Record<string, unknown> | null;
  userRow?: Record<string, unknown> | null;
}): DbClientLike {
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
              if (table === "group_members") {
                if (
                  handlers.groupMember &&
                  filters.group_id === handlers.groupMember.group_id &&
                  filters.user_id === handlers.groupMember.user_id
                ) {
                  return { data: handlers.groupMember, error: null };
                }
                return { data: null, error: null };
              }
              if (table === "projects") {
                if (handlers.project && filters.id === handlers.project.id) {
                  return { data: handlers.project, error: null };
                }
                return { data: null, error: null };
              }
              if (table === "users") {
                return { data: handlers.userRow ?? null, error: null };
              }
              return { data: null, error: null };
            },
          };
          return chain;
        },
      };
    },
  };
}

describe("authz/roles", () => {
  it("orders role ranks member < admin < owner", () => {
    expect(ROLE_RANK).toEqual({ member: 1, admin: 2, owner: 3 });

    expect(hasRequiredRole("owner", "admin")).toBe(true);
    expect(hasRequiredRole("admin", "admin")).toBe(true);
    expect(hasRequiredRole("member", "admin")).toBe(false);
    expect(hasRequiredRole("admin", "owner")).toBe(false);
  });

  it("prevents Admin from removing/demoting Admin or Owner, and Owner from self-removal", () => {
    expect(canManageTargetRole("owner", "admin")).toBe(true);
    expect(canManageTargetRole("owner", "member")).toBe(true);
    expect(canManageTargetRole("owner", "owner")).toBe(false);

    expect(canManageTargetRole("admin", "member")).toBe(true);
    expect(canManageTargetRole("admin", "admin")).toBe(false);
    expect(canManageTargetRole("admin", "owner")).toBe(false);

    expect(canManageTargetRole("member", "member")).toBe(false);
  });

  it("allows moderation for resource owner or admin+", () => {
    expect(canModerateResource("member", USER_1, USER_1)).toBe(true);
    expect(canModerateResource("member", USER_1, USER_2)).toBe(false);
    expect(canModerateResource("admin", USER_1, USER_2)).toBe(true);
    expect(canModerateResource("owner", USER_1, USER_2)).toBe(true);
  });
});

describe("authz/tokens", () => {
  it("generates 256-bit base64url invitation tokens and matching SHA-256 hex hashes", () => {
    const first = generateInvitationToken();
    const second = generateInvitationToken();

    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(first.token).not.toBe(first.tokenHash);
    expect(hashInvitationToken(first.token)).toBe(first.tokenHash);
    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).not.toBe(second.tokenHash);
  });

  it("rejects empty invitation tokens when hashing", () => {
    expect(() => hashInvitationToken("")).toThrowError(AppError);
    expect(() => hashInvitationToken("   ")).toThrowError(AppError);
  });
});

describe("authz/guards", () => {
  it("rejects missing session with 401 UNAUTHENTICATED", async () => {
    const client: AuthAndDbClientLike = {
      auth: {
        async getUser() {
          return { data: { user: null }, error: null };
        },
      },
      ...createMockDbClient({}),
    };

    await expect(requireSession({ client })).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      status: 401,
    });
  });

  it("rejects unverified email with 403 FORBIDDEN when requireVerifiedEmail is true", async () => {
    const client: AuthAndDbClientLike = {
      auth: {
        async getUser() {
          return {
            data: {
              user: { id: USER_1, email: "u@example.com", email_confirmed_at: null },
            },
            error: null,
          };
        },
      },
      ...createMockDbClient({ userRow: { email_verified_at: null } }),
    };

    const unverifiedSession = await requireSession({ client });
    expect(unverifiedSession.userId).toBe(USER_1);

    await expect(
      requireSession({ requireVerifiedEmail: true, client }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });

  it("allows verified email via auth.email_confirmed_at or users.email_verified_at", async () => {
    const verifiedViaAuth: AuthAndDbClientLike = {
      auth: {
        async getUser() {
          return {
            data: {
              user: {
                id: USER_1,
                email: "u@example.com",
                email_confirmed_at: "2026-12-01T00:00:00Z",
              },
            },
            error: null,
          };
        },
      },
      ...createMockDbClient({}),
    };

    const res1 = await requireSession({
      requireVerifiedEmail: true,
      client: verifiedViaAuth,
    });
    expect(res1.emailVerifiedAt).toBe("2026-12-01T00:00:00Z");

    const verifiedViaDb: AuthAndDbClientLike = {
      auth: {
        async getUser() {
          return {
            data: {
              user: { id: USER_1, email: "u@example.com", email_confirmed_at: null },
            },
            error: null,
          };
        },
      },
      ...createMockDbClient({
        userRow: { email_verified_at: "2026-12-02T00:00:00Z" },
      }),
    };

    const res2 = await requireSession({
      requireVerifiedEmail: true,
      client: verifiedViaDb,
    });
    expect(res2.emailVerifiedAt).toBe("2026-12-02T00:00:00Z");
  });

  it("returns uniform 404 for non-members and 403 for insufficient role in requireGroupMember", async () => {
    const client = createMockDbClient({
      groupMember: { group_id: GROUP_1, user_id: USER_1, role: "member" },
    });

    const member = await requireGroupMember(GROUP_1, USER_1, { client });
    expect(member).toEqual({ groupId: GROUP_1, userId: USER_1, role: "member" });

    // Non-member or removed member -> uniform 404
    await expect(
      requireGroupMember(GROUP_1, USER_2, { client }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });

    // Insufficient role -> 403
    await expect(
      requireGroupMember(GROUP_1, USER_1, { minRole: "admin", client }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });

  it("enforces project parent group scoping and membership in requireProjectAccess", async () => {
    const client = createMockDbClient({
      project: { id: PROJECT_1, group_id: GROUP_1 },
      groupMember: { group_id: GROUP_1, user_id: USER_1, role: "admin" },
    });

    const access = await requireProjectAccess(PROJECT_1, USER_1, {
      expectedGroupId: GROUP_1,
      minRole: "admin",
      client,
    });
    expect(access).toEqual({
      projectId: PROJECT_1,
      groupId: GROUP_1,
      userId: USER_1,
      role: "admin",
    });

    // Cross-group IDOR mismatch -> uniform 404
    await expect(
      requireProjectAccess(PROJECT_1, USER_1, {
        expectedGroupId: GROUP_2,
        client,
      }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });

    // Non-member -> uniform 404
    await expect(
      requireProjectAccess(PROJECT_1, USER_2, { client }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });

    // Insufficient role -> 403
    await expect(
      requireProjectAccess(PROJECT_1, USER_1, { minRole: "owner", client }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });
});

describe("http/origin assertSameOrigin", () => {
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  afterEach(() => {
    if (originalAppUrl === undefined) {
      delete process.env.NEXT_PUBLIC_APP_URL;
    } else {
      process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  it("allows safe GET requests without Origin", () => {
    const req = new Request("https://app.example.com/api/v1/health", {
      method: "GET",
    });
    expect(() => assertSameOrigin(req, "https://app.example.com")).not.toThrow();
  });

  it("allows matching Origin and Referer fallback on state-changing requests", () => {
    const postWithOrigin = new Request("https://app.example.com/api/v1/papers/resolve", {
      method: "POST",
      headers: { origin: "https://app.example.com" },
    });
    expect(() =>
      assertSameOrigin(postWithOrigin, "https://app.example.com"),
    ).not.toThrow();

    const deleteWithReferer = new Request(
      "https://app.example.com/api/v1/invitations/accept",
      {
        method: "DELETE",
        headers: { referer: "https://app.example.com/invitations/abc" },
      },
    );
    expect(() =>
      assertSameOrigin(deleteWithReferer, "https://app.example.com"),
    ).not.toThrow();
  });

  it("rejects Origin: null, cross-origin, and missing-origin state-changing requests with 403", () => {
    const nullOrigin = new Request("https://app.example.com/api/v1/papers/resolve", {
      method: "POST",
      headers: { origin: "null" },
    });
    expect(() =>
      assertSameOrigin(nullOrigin, "https://app.example.com"),
    ).toThrowError(AppError);
    try {
      assertSameOrigin(nullOrigin, "https://app.example.com");
    } catch (err) {
      expect((err as AppError).code).toBe("FORBIDDEN");
      expect((err as AppError).status).toBe(403);
    }

    const crossOrigin = new Request("https://app.example.com/api/v1/papers/resolve", {
      method: "POST",
      headers: { origin: "https://evil.example.net" },
    });
    expect(() =>
      assertSameOrigin(crossOrigin, "https://app.example.com"),
    ).toThrowError(AppError);

    try {
      assertSameOrigin(crossOrigin, "https://app.example.com");
    } catch (err) {
      expect((err as AppError).code).toBe("FORBIDDEN");
      expect((err as AppError).status).toBe(403);
    }

    const crossReferer = new Request("https://app.example.com/api/v1/papers/resolve", {
      method: "PATCH",
      headers: { referer: "https://evil.example.net/csrf.html" },
    });
    expect(() =>
      assertSameOrigin(crossReferer, "https://app.example.com"),
    ).toThrowError(AppError);

    const missingBoth = new Request("https://app.example.com/api/v1/papers/resolve", {
      method: "POST",
    });
    expect(() =>
      assertSameOrigin(missingBoth, "https://app.example.com"),
    ).toThrowError(AppError);
  });

  it("resolves default expected origins from NEXT_PUBLIC_APP_URL and request.url when allowedOrigin is omitted", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://workspace.example.edu";

    const proxiedReq = new Request("http://localhost:3000/api/v1/papers/resolve", {
      method: "POST",
      headers: { origin: "https://workspace.example.edu" },
    });
    expect(() => assertSameOrigin(proxiedReq)).not.toThrow();

    const evilReqWithAppUrl = new Request(
      "http://localhost:3000/api/v1/papers/resolve",
      {
        method: "POST",
        headers: { origin: "https://evil.example.net" },
      },
    );
    expect(() => assertSameOrigin(evilReqWithAppUrl)).toThrowError(AppError);

    delete process.env.NEXT_PUBLIC_APP_URL;

    const fallbackAllowed = new Request(
      "https://app.example.com/api/v1/papers/resolve",
      {
        method: "POST",
        headers: { origin: "https://app.example.com" },
      },
    );
    expect(() => assertSameOrigin(fallbackAllowed)).not.toThrow();

    const fallbackRejected = new Request(
      "https://app.example.com/api/v1/papers/resolve",
      {
        method: "POST",
        headers: { origin: "https://evil.example.net" },
      },
    );
    expect(() => assertSameOrigin(fallbackRejected)).toThrowError(AppError);
  });
});
