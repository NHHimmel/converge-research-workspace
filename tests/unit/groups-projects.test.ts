import { describe, expect, it } from "vitest";
import type { SessionContext } from "@/lib/authz/guards";
import { hashInvitationToken } from "@/lib/authz/tokens";
import type { RateLimitRpcExecutor } from "@/lib/rate-limit/postgres";
import {
  acceptInvitationByToken,
  createGroup,
  createGroupInvitation,
  declineInvitationByToken,
  getGroupWorkspace,
  listGroupActivity,
  listGroupAuditLogs,
  listGroupInvitations,
  listGroupMembers,
  listMyGroups,
  listPendingInvitesForVerifiedUser,
  previewInvitationByToken,
  removeOrLeaveGroupMember,
  revokeGroupInvitation,
  transferGroupOwnership,
  updateGroup,
  updateMemberRole,
  type GroupsDbClient,
} from "@/modules/groups/service";
import {
  createProject,
  deleteProject,
  getProjectOverview,
  listGroupProjects,
  listMyProjects,
  updateProject,
  type ProjectsDbClient,
} from "@/modules/projects/service";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";
const OUTSIDER_ID = "44444444-4444-4444-8444-444444444444";

interface MockDbState {
  users: Record<string, unknown>[];
  groups: Record<string, unknown>[];
  group_members: Record<string, unknown>[];
  group_invitations: Record<string, unknown>[];
  projects: Record<string, unknown>[];
  project_papers: Record<string, unknown>[];
  discussion_threads: Record<string, unknown>[];
  activity_events: Record<string, unknown>[];
  notifications: Record<string, unknown>[];
  audit_logs: Record<string, unknown>[];
}

function createInitialState(): MockDbState {
  const now = "2026-12-05T10:00:00.000Z";
  return {
    users: [
      {
        id: OWNER_ID,
        email: "owner@university.edu",
        email_verified_at: now,
        display_name: "Alice Owner",
        avatar_url: null,
        short_bio: "Systems researcher",
        institution: "State University",
        academic_level: "PhD",
        research_interests: ["distributed systems"],
      },
      {
        id: ADMIN_ID,
        email: "admin@university.edu",
        email_verified_at: now,
        display_name: "Bob Admin",
        avatar_url: null,
        short_bio: null,
        institution: "State University",
        academic_level: "MSc",
        research_interests: ["ml"],
      },
      {
        id: MEMBER_ID,
        email: "member@university.edu",
        email_verified_at: now,
        display_name: "Carol Member",
        avatar_url: null,
        short_bio: null,
        institution: "State University",
        academic_level: "Undergraduate",
        research_interests: ["nlp"],
      },
      {
        id: OUTSIDER_ID,
        email: "outsider@university.edu",
        email_verified_at: now,
        display_name: "Dan Outsider",
        avatar_url: null,
        short_bio: null,
        institution: null,
        academic_level: null,
        research_interests: [],
      },
    ],
    groups: [],
    group_members: [],
    group_invitations: [],
    projects: [],
    project_papers: [],
    discussion_threads: [],
    activity_events: [],
    notifications: [],
    audit_logs: [],
  };
}

type TableName = keyof MockDbState;

interface FilterPredicate {
  (row: Record<string, unknown>): boolean;
}

function parseOrKeysetFilter(orExpr: string): FilterPredicate {
  // Matches `<col>.lt."<ts>",and(<col>.eq."<ts>",id.lt."<uuid>")`
  const match =
    /^([a-z_]+)\.lt\."([^"]+)",and\(\1\.eq\."\2",id\.lt\."([^"]+)"\)$/.exec(
      orExpr,
    );
  if (!match) {
    return () => true;
  }
  const col = match[1]!;
  const sortVal = match[2]!;
  const idVal = match[3]!;
  return (row) => {
    const rowSort = String(row[col] ?? "");
    const rowId = String(row.id ?? "");
    if (rowSort < sortVal) {
      return true;
    }
    if (rowSort === sortVal && rowId < idVal) {
      return true;
    }
    return false;
  };
}

function createStatefulMockClient(
  state: MockDbState,
  options: { isAdmin?: boolean } = {},
): GroupsDbClient & ProjectsDbClient {
  let seq = 0;
  const nextIso = () => {
    seq += 1;
    return new Date(Date.UTC(2026, 11, 5, 12, 0, seq)).toISOString();
  };

  function makeQueryBuilder(table: TableName) {
    let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let selectCols = "*";
    let selectHead = false;
    let selectCount = false;
    let payload: Record<string, unknown> | Record<string, unknown>[] | null = null;
    let upsertIgnoreDuplicates = false;
    let upsertOnConflict = "";
    const predicates: FilterPredicate[] = [];
    const orders: Array<{ col: string; ascending: boolean }> = [];
    let limitCount: number | null = null;
    let expectSingle = false;
    let expectMaybeSingle = false;

    const execute = async (): Promise<{
      data: unknown;
      error: unknown;
      count?: number | null;
    }> => {
      const tableRows = state[table];

      if (op === "insert") {
        const items = Array.isArray(payload) ? payload : payload ? [payload] : [];
        const insertedRows: Record<string, unknown>[] = [];
        for (const item of items) {
          const ts = nextIso();
          const record: Record<string, unknown> = {
            id: item.id ?? globalThis.crypto.randomUUID(),
            created_at: item.created_at ?? ts,
            updated_at: item.updated_at ?? ts,
            ...item,
          };
          if (table === "group_invitations") {
            const duplicate = tableRows.some(
              (r) => r.token_hash === record.token_hash,
            );
            if (duplicate) {
              return { data: null, error: { code: "23505", message: "duplicate" } };
            }
          }
          tableRows.push(record);
          insertedRows.push({ ...record });
        }

        if (expectSingle) {
          return { data: insertedRows[0] ?? null, error: null };
        }
        if (expectMaybeSingle) {
          return { data: insertedRows[0] ?? null, error: null };
        }
        return { data: insertedRows, error: null };
      }

      if (op === "upsert") {
        const items = Array.isArray(payload) ? payload : payload ? [payload] : [];
        const conflictCols = upsertOnConflict
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean);
        const resultRows: Record<string, unknown>[] = [];

        for (const item of items) {
          const existing = tableRows.find((row) =>
            conflictCols.every((col) => row[col] === item[col]),
          );
          if (existing) {
            if (!upsertIgnoreDuplicates) {
              Object.assign(existing, item, { updated_at: nextIso() });
            }
            resultRows.push({ ...existing });
          } else {
            const ts = nextIso();
            const record: Record<string, unknown> = {
              id: item.id ?? globalThis.crypto.randomUUID(),
              created_at: ts,
              updated_at: ts,
              ...item,
            };
            tableRows.push(record);
            resultRows.push({ ...record });
          }
        }
        return { data: resultRows, error: null };
      }

      if (op === "update") {
        const patch = (payload && !Array.isArray(payload) ? payload : {}) as Record<
          string,
          unknown
        >;
        if (
          table === "groups" &&
          !options.isAdmin &&
          "owner_id" in patch
        ) {
          return {
            data: null,
            error: {
              code: "42501",
              message: "Direct modification of groups.owner_id is not permitted",
            },
          };
        }

        const matched = tableRows.filter((row) =>
          predicates.every((fn) => fn(row)),
        );
        const updatedRows: Record<string, unknown>[] = [];
        for (const row of matched) {
          Object.assign(row, patch, { updated_at: nextIso() });
          updatedRows.push({ ...row });
        }

        if (expectSingle) {
          return {
            data: updatedRows[0] ?? null,
            error: updatedRows[0] ? null : { code: "PGRST116" },
          };
        }
        if (expectMaybeSingle) {
          return { data: updatedRows[0] ?? null, error: null };
        }
        return { data: updatedRows, error: null };
      }

      if (op === "delete") {
        const remaining: Record<string, unknown>[] = [];
        const deleted: Record<string, unknown>[] = [];
        for (const row of tableRows) {
          if (predicates.every((fn) => fn(row))) {
            deleted.push({ ...row });
          } else {
            remaining.push(row);
          }
        }
        state[table] = remaining;

        if (expectMaybeSingle) {
          return { data: deleted[0] ?? null, error: null };
        }
        return { data: deleted, error: null };
      }

      // SELECT
      let rows = tableRows.map((r) => ({ ...r }));

      // Simulate `groups` join with `group_members!inner(role, user_id)`
      if (table === "groups" && selectCols.includes("group_members!inner")) {
        rows = rows.flatMap((group) => {
          const memberships = state.group_members.filter(
            (gm) => gm.group_id === group.id,
          );
          return memberships.map((gm) => ({
            ...group,
            group_members: [{ role: gm.role, user_id: gm.user_id }],
          }));
        });
      }

      rows = rows.filter((row) => predicates.every((fn) => fn(row)));

      if (orders.length > 0) {
        rows.sort((a, b) => {
          for (const ord of orders) {
            const av = String(a[ord.col] ?? "");
            const bv = String(b[ord.col] ?? "");
            if (av !== bv) {
              return ord.ascending
                ? av.localeCompare(bv)
                : bv.localeCompare(av);
            }
          }
          return 0;
        });
      }

      const totalCount = rows.length;
      if (limitCount !== null) {
        rows = rows.slice(0, limitCount);
      }

      if (selectHead && selectCount) {
        return { data: null, error: null, count: totalCount };
      }

      if (expectSingle) {
        return {
          data: rows[0] ?? null,
          error: rows[0] ? null : { code: "PGRST116" },
        };
      }
      if (expectMaybeSingle) {
        return { data: rows[0] ?? null, error: null };
      }
      return {
        data: rows,
        error: null,
        ...(selectCount ? { count: totalCount } : {}),
      };
    };

    const builder = {
      select(
        cols = "*",
        opts?: { count?: "exact"; head?: boolean },
      ) {
        selectCols = cols;
        if (opts?.count === "exact") {
          selectCount = true;
        }
        if (opts?.head) {
          selectHead = true;
        }
        return builder;
      },
      insert(data: Record<string, unknown> | Record<string, unknown>[]) {
        op = "insert";
        payload = data;
        return builder;
      },
      upsert(
        data: Record<string, unknown> | Record<string, unknown>[],
        opts?: { onConflict?: string; ignoreDuplicates?: boolean },
      ) {
        op = "upsert";
        payload = data;
        upsertOnConflict = opts?.onConflict ?? "";
        upsertIgnoreDuplicates = Boolean(opts?.ignoreDuplicates);
        return builder;
      },
      update(data: Record<string, unknown>) {
        op = "update";
        payload = data;
        return builder;
      },
      delete() {
        op = "delete";
        return builder;
      },
      eq(col: string, val: unknown) {
        if (col === "group_members.user_id") {
          predicates.push((row) => {
            const gm = row.group_members;
            if (!Array.isArray(gm)) {
              return false;
            }
            return gm.some(
              (m) => (m as Record<string, unknown>).user_id === val,
            );
          });
        } else {
          predicates.push((row) => row[col] === val);
        }
        return builder;
      },
      neq(col: string, val: unknown) {
        predicates.push((row) => row[col] !== val);
        return builder;
      },
      gt(col: string, val: string) {
        predicates.push((row) => String(row[col] ?? "") > val);
        return builder;
      },
      in(col: string, values: unknown[]) {
        const set = new Set(values);
        predicates.push((row) => set.has(row[col]));
        return builder;
      },
      ilike(col: string, pattern: string) {
        const unescaped = pattern.replace(/\\([%_\\])/g, "$1").toLowerCase();
        predicates.push(
          (row) =>
            typeof row[col] === "string" &&
            row[col].toLowerCase() === unescaped,
        );
        return builder;
      },
      or(expr: string) {
        predicates.push(parseOrKeysetFilter(expr));
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orders.push({ col, ascending: opts?.ascending ?? true });
        return builder;
      },
      limit(count: number) {
        limitCount = count;
        return builder;
      },
      single() {
        expectSingle = true;
        return execute();
      },
      maybeSingle() {
        expectMaybeSingle = true;
        return execute();
      },
      then<TResult1 = unknown, TResult2 = never>(
        onfulfilled?:
          | ((value: {
              data: unknown;
              error: unknown;
              count?: number | null;
            }) => TResult1 | PromiseLike<TResult1>)
          | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
      ) {
        return execute().then(onfulfilled, onrejected);
      },
    };

    return builder;
  }

  const client = {
    from(table: string) {
      return makeQueryBuilder(table as TableName);
    },
    async rpc(fn: string, params: Record<string, unknown>) {
      if (fn === "list_group_peer_profiles") {
        const groupId = String(params.p_group_id);
        const members = state.group_members.filter(
          (gm) => gm.group_id === groupId,
        );
        const rows = members.map((gm) => {
          const user = state.users.find((u) => u.id === gm.user_id) ?? {};
          return {
            user_id: gm.user_id,
            role: gm.role,
            joined_at: gm.joined_at ?? gm.created_at,
            display_name: user.display_name,
            avatar_url: user.avatar_url ?? null,
            short_bio: user.short_bio ?? null,
            institution: user.institution ?? null,
            academic_level: user.academic_level ?? null,
            research_interests: user.research_interests ?? [],
          };
        });
        return { data: rows, error: null };
      }

      if (fn === "remove_group_member_and_purge") {
        const groupId = String(params.p_group_id);
        const targetId = String(params.p_target_user_id);
        const actorId = String(params.p_actor_user_id);
        const reason = params.p_reason ?? null;

        const targetIdx = state.group_members.findIndex(
          (gm) => gm.group_id === groupId && gm.user_id === targetId,
        );
        if (targetIdx === -1) {
          return { data: false, error: null };
        }
        const target = state.group_members[targetIdx]!;
        if (target.role === "owner") {
          return {
            data: null,
            error: { code: "42501", message: "Cannot remove owner" },
          };
        }

        state.group_members.splice(targetIdx, 1);
        state.notifications = state.notifications.filter(
          (n) => !(n.group_id === groupId && n.user_id === targetId),
        );
        state.audit_logs.push({
          id: globalThis.crypto.randomUUID(),
          group_id: groupId,
          actor_user_id: actorId,
          target_user_id: targetId,
          action: actorId === targetId ? "member_left" : "member_removed",
          details: { previous_role: target.role, reason },
          created_at: nextIso(),
        });

        return { data: true, error: null };
      }

      return { data: null, error: { message: `Unknown rpc ${fn}` } };
    },
  };

  return client as unknown as GroupsDbClient & ProjectsDbClient;
}

const allowRateLimit: RateLimitRpcExecutor = async () => ({
  data: {
    allowed: true,
    remaining: 9,
    reset_at: new Date(Date.now() + 60_000).toISOString(),
  },
  error: null,
});

const denyRateLimit: RateLimitRpcExecutor = async () => ({
  data: {
    allowed: false,
    remaining: 0,
    reset_at: new Date(Date.now() + 45_000).toISOString(),
  },
  error: null,
});

describe("groups & projects service suite", () => {
  it("Journey 2: creates a group, assigns owner, logs audit entry, and paginates listMyGroups", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state, { isAdmin: true });

    const g1 = await createGroup(
      OWNER_ID,
      { name: "Distributed Systems Lab", description: "Consensus & storage" },
      userClient,
      adminClient,
    );
    const g2 = await createGroup(
      OWNER_ID,
      { name: "ML Reading Group", description: "" },
      userClient,
      adminClient,
    );

    expect(g1.myRole).toBe("owner");
    expect(g2.description).toBeNull();
    expect(state.audit_logs.some((a) => a.action === "group_created")).toBe(true);

    const workspace = await getGroupWorkspace(g1.id, OWNER_ID, userClient);
    expect(workspace.name).toBe("Distributed Systems Lab");

    // Keyset pagination (limit = 1)
    const page1 = await listMyGroups(OWNER_ID, { limit: 1 }, userClient);
    expect(page1.items).toHaveLength(1);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).not.toBeNull();
    expect(page1.items[0]!.memberCount).toBe(1);

    const page2 = await listMyGroups(
      OWNER_ID,
      { limit: 1, cursor: page1.nextCursor! },
      userClient,
    );
    expect(page2.items).toHaveLength(1);
    expect(page2.hasMore).toBe(false);
    expect(page2.items[0]!.id).not.toBe(page1.items[0]!.id);
  });

  it("Journey 3 & SEC-04: hashes invite tokens, hides token_hash, enforces verified email & email binding, and prevents concurrent double-accept", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state, { isAdmin: true });

    const group = await createGroup(
      OWNER_ID,
      { name: "NLP Seminar" },
      userClient,
      adminClient,
    );

    const { invitation, rawToken } = await createGroupInvitation(
      group.id,
      OWNER_ID,
      { invitedEmail: "Member@University.EDU", role: "member", expiresInDays: 7 },
      userClient,
      adminClient,
    );

    // Persisted record stores only SHA-256 hash, never rawToken
    const storedInvite = state.group_invitations.find(
      (inv) => inv.id === invitation.id,
    );
    expect(storedInvite?.token_hash).toBe(hashInvitationToken(rawToken));
    expect(storedInvite?.token_hash).not.toBe(rawToken);
    expect(storedInvite?.invited_email).toBe("member@university.edu");

    // Admin list never leaks token_hash
    const listedInvites = await listGroupInvitations(
      group.id,
      OWNER_ID,
      userClient,
    );
    expect(listedInvites).toHaveLength(1);
    expect("token_hash" in listedInvites[0]!).toBe(false);

    // Preview returns ONLY bounded preview DTO
    const preview = await previewInvitationByToken(rawToken, adminClient);
    expect(Object.keys(preview).sort()).toEqual([
      "expiresAt",
      "groupName",
      "id",
      "inviterDisplayName",
      "isEmailBound",
      "isExpired",
      "role",
      "status",
    ]);
    expect(preview.groupName).toBe("NLP Seminar");
    expect(preview.isEmailBound).toBe(true);
    expect(preview.isExpired).toBe(false);

    // V-02: Unverified user gets empty pending invites list & 403 on accept/decline
    expect(
      await listPendingInvitesForVerifiedUser(
        MEMBER_ID,
        "member@university.edu",
        null,
        adminClient,
      ),
    ).toEqual([]);

    const verifiedPending = await listPendingInvitesForVerifiedUser(
      MEMBER_ID,
      "member@university.edu",
      "2026-12-05T10:00:00.000Z",
      adminClient,
    );
    expect(verifiedPending).toHaveLength(1);

    const unverifiedSession: SessionContext = {
      userId: MEMBER_ID,
      email: "member@university.edu",
      emailVerifiedAt: null,
    };
    await expect(
      acceptInvitationByToken(
        rawToken,
        unverifiedSession,
        adminClient,
        allowRateLimit,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    await expect(
      declineInvitationByToken(
        rawToken,
        unverifiedSession,
        adminClient,
        allowRateLimit,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Email mismatch rejected (403)
    const wrongEmailSession: SessionContext = {
      userId: OUTSIDER_ID,
      email: "outsider@university.edu",
      emailVerifiedAt: "2026-12-05T10:00:00.000Z",
    };
    await expect(
      acceptInvitationByToken(
        rawToken,
        wrongEmailSession,
        adminClient,
        allowRateLimit,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Rate-limited request returns 429
    const memberSession: SessionContext = {
      userId: MEMBER_ID,
      email: "member@university.edu",
      emailVerifiedAt: "2026-12-05T10:00:00.000Z",
    };
    await expect(
      acceptInvitationByToken(
        rawToken,
        memberSession,
        adminClient,
        denyRateLimit,
      ),
    ).rejects.toMatchObject({ code: "RATE_LIMITED", status: 429 });

    // Concurrent double-accept (PO-06): exactly one succeeds, second gets 409 CONFLICT
    const [firstAccept, secondAccept] = await Promise.allSettled([
      acceptInvitationByToken(rawToken, memberSession, adminClient, allowRateLimit),
      acceptInvitationByToken(rawToken, memberSession, adminClient, allowRateLimit),
    ]);

    const fulfilled = [firstAccept, secondAccept].filter(
      (r) => r.status === "fulfilled",
    );
    const rejected = [firstAccept, secondAccept].filter(
      (r) => r.status === "rejected",
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "CONFLICT",
      status: 409,
    });

    // Reuse after acceptance -> 409 CONFLICT
    await expect(
      acceptInvitationByToken(rawToken, memberSession, adminClient, allowRateLimit),
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    // Activity & audit log recorded
    const activity = await listGroupActivity(group.id, OWNER_ID, {}, userClient);
    expect(activity.items.some((e) => e.eventType === "member_joined")).toBe(true);
    const audits = await listGroupAuditLogs(group.id, OWNER_ID, {}, userClient);
    expect(audits.items.some((a) => a.action === "invite_accepted")).toBe(true);
  });

  it("rejects expired and revoked invitations with 409 CONFLICT, and supports decline", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state, { isAdmin: true });

    const group = await createGroup(
      OWNER_ID,
      { name: "Theory Group" },
      userClient,
      adminClient,
    );

    const revokedInvite = await createGroupInvitation(
      group.id,
      OWNER_ID,
      { role: "member" },
      userClient,
      adminClient,
    );
    await revokeGroupInvitation(
      group.id,
      revokedInvite.invitation.id,
      OWNER_ID,
      userClient,
      adminClient,
    );

    const memberSession: SessionContext = {
      userId: MEMBER_ID,
      email: "member@university.edu",
      emailVerifiedAt: "2026-12-05T10:00:00.000Z",
    };

    await expect(
      acceptInvitationByToken(
        revokedInvite.rawToken,
        memberSession,
        adminClient,
        allowRateLimit,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    const expiredInvite = await createGroupInvitation(
      group.id,
      OWNER_ID,
      { role: "member" },
      userClient,
      adminClient,
    );
    const storedExpired = state.group_invitations.find(
      (i) => i.id === expiredInvite.invitation.id,
    )!;
    storedExpired.expires_at = "2020-01-01T00:00:00.000Z";

    await expect(
      acceptInvitationByToken(
        expiredInvite.rawToken,
        memberSession,
        adminClient,
        allowRateLimit,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    const declinableInvite = await createGroupInvitation(
      group.id,
      OWNER_ID,
      { invitedEmail: "member@university.edu", role: "member" },
      userClient,
      adminClient,
    );
    const declined = await declineInvitationByToken(
      declinableInvite.rawToken,
      memberSession,
      adminClient,
      allowRateLimit,
    );
    expect(declined.groupId).toBe(group.id);

    await expect(
      acceptInvitationByToken(
        declinableInvite.rawToken,
        memberSession,
        adminClient,
        allowRateLimit,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
  });

  it("V-14 & Role Hierarchy: omits peer emails, enforces Admin/Owner hierarchy, ownership transfer, and immediate removal purge", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state, { isAdmin: true });

    const group = await createGroup(
      OWNER_ID,
      { name: "Privacy Group" },
      userClient,
      adminClient,
    );
    state.group_members.push(
      {
        id: globalThis.crypto.randomUUID(),
        group_id: group.id,
        user_id: ADMIN_ID,
        role: "admin",
        joined_at: "2026-12-05T11:00:00.000Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: group.id,
        user_id: OUTSIDER_ID,
        role: "admin",
        joined_at: "2026-12-05T11:02:00.000Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: group.id,
        user_id: MEMBER_ID,
        role: "member",
        joined_at: "2026-12-05T11:05:00.000Z",
      },
    );

    // Seed a notification for MEMBER_ID in this group (to test V-02 purge)
    state.notifications.push({
      id: globalThis.crypto.randomUUID(),
      user_id: MEMBER_ID,
      group_id: group.id,
      activity_event_id: globalThis.crypto.randomUUID(),
      read_at: null,
    });

    // Peer profiles never contain email
    const peers = await listGroupMembers(group.id, MEMBER_ID, userClient);
    expect(peers).toHaveLength(4);
    for (const peer of peers) {
      expect("email" in peer).toBe(false);
    }

    // Admin cannot remove Owner or another Admin
    await expect(
      removeOrLeaveGroupMember(
        group.id,
        ADMIN_ID,
        { targetUserId: OWNER_ID },
        userClient,
        adminClient,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    await expect(
      removeOrLeaveGroupMember(
        group.id,
        ADMIN_ID,
        { targetUserId: OUTSIDER_ID },
        userClient,
        adminClient,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Owner cannot update own role without transferring ownership
    await expect(
      updateMemberRole(
        group.id,
        OWNER_ID,
        { targetUserId: OWNER_ID, role: "admin" },
        userClient,
        adminClient,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Admin cannot update member roles (owner only)
    await expect(
      updateMemberRole(
        group.id,
        ADMIN_ID,
        { targetUserId: MEMBER_ID, role: "admin" },
        userClient,
        adminClient,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Create a project before removing MEMBER_ID
    const project = await createProject(
      group.id,
      OWNER_ID,
      { title: "Zero-Knowledge Proofs", status: "literature_review" },
      userClient,
      adminClient,
    );

    // Admin removes MEMBER_ID -> purges notifications & revokes access immediately (Journey 10)
    await removeOrLeaveGroupMember(
      group.id,
      ADMIN_ID,
      { targetUserId: MEMBER_ID, reason: "Graduated" },
      userClient,
      adminClient,
    );

    expect(
      state.notifications.filter((n) => n.user_id === MEMBER_ID),
    ).toHaveLength(0);
    expect(
      state.audit_logs.some(
        (a) => a.action === "member_removed" && a.target_user_id === MEMBER_ID,
      ),
    ).toBe(true);

    // Subsequent calls for removed member immediately return uniform 404
    await expect(
      getGroupWorkspace(group.id, MEMBER_ID, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
    await expect(
      listGroupMembers(group.id, MEMBER_ID, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
    await expect(
      getProjectOverview(project.id, MEMBER_ID, group.id, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Owner transfers ownership via adminClient, then old owner can leave
    await transferGroupOwnership(
      group.id,
      OWNER_ID,
      { newOwnerUserId: ADMIN_ID },
      userClient,
      adminClient,
    );
    const updatedGroup = await getGroupWorkspace(group.id, ADMIN_ID, userClient);
    expect(updatedGroup.ownerId).toBe(ADMIN_ID);
    expect(updatedGroup.myRole).toBe("owner");

    // Previous owner (now admin) can voluntarily leave
    await removeOrLeaveGroupMember(
      group.id,
      OWNER_ID,
      { targetUserId: OWNER_ID },
      userClient,
      adminClient,
    );
    await expect(
      getGroupWorkspace(group.id, OWNER_ID, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // New owner cannot leave without transferring ownership first
    await expect(
      removeOrLeaveGroupMember(
        group.id,
        ADMIN_ID,
        { targetUserId: ADMIN_ID },
        userClient,
        adminClient,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Group update respects admin/owner permissions
    const renamed = await updateGroup(
      group.id,
      ADMIN_ID,
      { name: "Renamed Privacy Group" },
      userClient,
      adminClient,
    );
    expect(renamed.name).toBe("Renamed Privacy Group");
  });

  it("Journey 4, Journey 9 & IDOR Isolation: enforces project access, activity events, and creator-if-empty deletion", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state, { isAdmin: true });

    const group1 = await createGroup(
      OWNER_ID,
      { name: "Group One" },
      userClient,
      adminClient,
    );
    const group2 = await createGroup(
      ADMIN_ID,
      { name: "Group Two" },
      userClient,
      adminClient,
    );
    state.group_members.push({
      id: globalThis.crypto.randomUUID(),
      group_id: group1.id,
      user_id: MEMBER_ID,
      role: "member",
      joined_at: "2026-12-05T11:00:00.000Z",
    });

    const p1 = await createProject(
      group1.id,
      MEMBER_ID,
      {
        title: "KV Cache Eviction",
        description: "Comparing H2O and SnapKV",
        researchObjectives: "Measure throughput under 32k context",
        status: "exploring",
      },
      userClient,
      adminClient,
    );

    const p1Updated = await updateProject(
      p1.id,
      MEMBER_ID,
      group1.id,
      {
        title: "KV Cache Eviction v2",
        description: "Updated scope",
        researchObjectives: "Measure throughput under 32k context",
        status: "experimentation",
      },
      userClient,
      adminClient,
    );
    expect(p1Updated.status).toBe("experimentation");

    // Activity events strictly follow M0 CHECK constraint ('project_updated')
    const projEvents = state.activity_events.filter(
      (e) => e.project_id === p1.id,
    );
    expect(projEvents).toHaveLength(2);
    expect(projEvents.every((e) => e.event_type === "project_updated")).toBe(true);
    expect(projEvents.map((e) => (e.metadata as Record<string, unknown>).verb)).toEqual([
      "created",
      "updated",
    ]);

    // Cross-group IDOR isolation: group2 ID with p1 (belongs to group1) -> uniform 404
    await expect(
      getProjectOverview(p1.id, OWNER_ID, group2.id, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Non-member -> uniform 404
    await expect(
      getProjectOverview(p1.id, OUTSIDER_ID, group1.id, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Valid overview
    const overview = await getProjectOverview(p1.id, MEMBER_ID, group1.id, userClient);
    expect(overview.project.title).toBe("KV Cache Eviction v2");
    expect(overview.recentActivity).toHaveLength(2);
    expect(overview.membersPreview.every((m) => !("email" in m))).toBe(true);

    // listMyProjects is scoped to live group_members only
    const memberProjects = await listMyProjects(MEMBER_ID, {}, userClient);
    expect(memberProjects.items).toHaveLength(1);
    expect(memberProjects.items[0]!.groupName).toBe("Group One");

    const outsiderProjects = await listMyProjects(OUTSIDER_ID, {}, userClient);
    expect(outsiderProjects.items).toHaveLength(0);

    const filteredGroupProjects = await listGroupProjects(
      group1.id,
      OWNER_ID,
      { status: "experimentation" },
      userClient,
    );
    expect(filteredGroupProjects.items).toHaveLength(1);

    // Creator-if-empty delete rule:
    // 1) Another regular member cannot delete p1
    state.group_members.push({
      id: globalThis.crypto.randomUUID(),
      group_id: group1.id,
      user_id: OUTSIDER_ID,
      role: "member",
      joined_at: "2026-12-05T11:30:00.000Z",
    });
    await expect(
      deleteProject(p1.id, OUTSIDER_ID, group1.id, userClient, adminClient),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // 2) Creator member CANNOT delete p1 once a paper or thread exists
    state.project_papers.push({
      id: globalThis.crypto.randomUUID(),
      project_id: p1.id,
      paper_id: globalThis.crypto.randomUUID(),
      added_by_user_id: MEMBER_ID,
    });
    await expect(
      deleteProject(p1.id, MEMBER_ID, group1.id, userClient, adminClient),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // 3) Owner CAN delete non-empty project
    const ownerDeleted = await deleteProject(
      p1.id,
      OWNER_ID,
      group1.id,
      userClient,
      adminClient,
    );
    expect(ownerDeleted.deleted).toBe(true);

    // 4) Creator member CAN delete an empty project
    const p2 = await createProject(
      group1.id,
      MEMBER_ID,
      { title: "Empty Draft Project", status: "exploring" },
      userClient,
      adminClient,
    );
    const creatorDeleted = await deleteProject(
      p2.id,
      MEMBER_ID,
      group1.id,
      userClient,
      adminClient,
    );
    expect(creatorDeleted.deleted).toBe(true);
  });

  it("handles invalid UUIDs uniformly with 404 NOT_FOUND", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);

    await expect(
      getGroupWorkspace("not-a-uuid", OWNER_ID, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    await expect(
      getProjectOverview("not-a-uuid", OWNER_ID, OWNER_ID, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  });
});
