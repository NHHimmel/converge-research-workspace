import { describe, expect, it } from "vitest";
import type { SessionContext } from "@/lib/authz/guards";
import type { RateLimitRpcExecutor } from "@/lib/rate-limit/postgres";
import {
  acceptInvitationById,
  createGroup,
  createGroupInvitation,
  declineInvitationById,
  getGroupWorkspace,
  leaveGroup,
  listPendingInvitesForVerifiedUser,
  type GroupsDbClient,
} from "@/modules/groups/service";
import {
  createThread,
  postContribution,
  type DiscussionsDbClient,
} from "@/modules/discussions/service";
import {
  invitationIdSchema,
  listNotificationsQuerySchema,
  markNotificationReadSchema,
} from "@/modules/notifications/schemas";
import {
  countUnreadNotifications,
  createNotificationsForEvent,
  getNotificationTraySummary,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationsDbClient,
} from "@/modules/notifications/service";
import { addPaperToProject, type PapersDbClient } from "@/modules/papers/service";
import { createProject, type ProjectsDbClient } from "@/modules/projects/service";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_A_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_B_ID = "44444444-4444-4444-8444-444444444444";
const OUTSIDER_ID = "55555555-5555-4555-8555-555555555555";

interface MockDbState {
  users: Record<string, unknown>[];
  groups: Record<string, unknown>[];
  group_members: Record<string, unknown>[];
  group_invitations: Record<string, unknown>[];
  projects: Record<string, unknown>[];
  papers: Record<string, unknown>[];
  project_papers: Record<string, unknown>[];
  discussion_threads: Record<string, unknown>[];
  contributions: Record<string, unknown>[];
  promoted_candidates: Record<string, unknown>[];
  activity_events: Record<string, unknown>[];
  notifications: Record<string, unknown>[];
  audit_logs: Record<string, unknown>[];
  updateCalls: Array<{ table: string; patch: Record<string, unknown> }>;
  selectCalls: Array<{ table: string; columns: string }>;
}

type TableName =
  | "users"
  | "groups"
  | "group_members"
  | "group_invitations"
  | "projects"
  | "papers"
  | "project_papers"
  | "discussion_threads"
  | "contributions"
  | "promoted_candidates"
  | "activity_events"
  | "notifications"
  | "audit_logs";

type FilterPredicate = (row: Record<string, unknown>) => boolean;

function createInitialState(): MockDbState {
  const now = "2026-12-05T10:00:00.000Z";
  return {
    users: [
      {
        id: OWNER_ID,
        email: "owner@lab.edu",
        email_verified_at: now,
        display_name: "Ada Owner",
        avatar_url: null,
        short_bio: null,
        institution: "State University",
        academic_level: "PhD",
        research_interests: [],
      },
      {
        id: ADMIN_ID,
        email: "admin@lab.edu",
        email_verified_at: now,
        display_name: "Grace Admin",
        avatar_url: null,
        short_bio: null,
        institution: "State University",
        academic_level: "MSc",
        research_interests: [],
      },
      {
        id: MEMBER_A_ID,
        email: "membera@lab.edu",
        email_verified_at: now,
        display_name: "Alan Member",
        avatar_url: null,
        short_bio: null,
        institution: "State University",
        academic_level: "PhD",
        research_interests: [],
      },
      {
        id: MEMBER_B_ID,
        email: "memberb@lab.edu",
        email_verified_at: now,
        display_name: "Barbara Peer",
        avatar_url: null,
        short_bio: null,
        institution: "State University",
        academic_level: "Postdoc",
        research_interests: [],
      },
      {
        id: OUTSIDER_ID,
        email: "outsider@other.edu",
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
    papers: [],
    project_papers: [],
    discussion_threads: [],
    contributions: [],
    promoted_candidates: [],
    activity_events: [],
    notifications: [],
    audit_logs: [],
    updateCalls: [],
    selectCalls: [],
  };
}

function parseOrKeysetFilter(orExpr: string): FilterPredicate {
  const descMatch =
    /^([a-z_]+)\.lt\."([^"]+)",and\(\1\.eq\."\2",id\.lt\."([^"]+)"\)$/.exec(
      orExpr,
    );
  if (!descMatch) {
    return () => true;
  }
  const col = descMatch[1]!;
  const sortVal = descMatch[2]!;
  const idVal = descMatch[3]!;
  return (row) => {
    const rowSort = String(row[col] ?? "");
    const rowId = String(row.id ?? "");
    return rowSort < sortVal || (rowSort === sortVal && rowId < idVal);
  };
}

type FullMockClient = NotificationsDbClient &
  GroupsDbClient &
  ProjectsDbClient &
  PapersDbClient &
  DiscussionsDbClient;

function createStatefulMockClient(
  state: MockDbState,
  options: { isAdmin?: boolean } = {},
): FullMockClient {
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
    let payload: Record<string, unknown> | Record<string, unknown>[] | null =
      null;
    let upsertOnConflict = "";
    let upsertIgnoreDuplicates = false;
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
        const items = Array.isArray(payload)
          ? payload
          : payload
            ? [payload]
            : [];
        const insertedRows: Record<string, unknown>[] = [];
        for (const item of items) {
          const ts = nextIso();
          const record: Record<string, unknown> = {
            id: item.id ?? globalThis.crypto.randomUUID(),
            created_at: item.created_at ?? ts,
            updated_at: item.updated_at ?? ts,
            ...item,
          };
          if (table === "notifications" && !("read_at" in record)) {
            record.read_at = null;
          }
          if (table === "contributions") {
            record.is_edited = item.is_edited ?? false;
            record.edited_at = item.edited_at ?? null;
            record.deleted_at = item.deleted_at ?? null;
          }
          tableRows.push(record);
          insertedRows.push({ ...record });
        }

        if (expectSingle || expectMaybeSingle) {
          return { data: insertedRows[0] ?? null, error: null };
        }
        return { data: insertedRows, error: null };
      }

      if (op === "upsert") {
        const items = Array.isArray(payload)
          ? payload
          : payload
            ? [payload]
            : [];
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
        const patch = (
          payload && !Array.isArray(payload) ? payload : {}
        ) as Record<string, unknown>;
        state.updateCalls.push({ table, patch: { ...patch } });

        // Enforce notifications column-level grant: ONLY { read_at } for non-admin
        if (table === "notifications" && !options.isAdmin) {
          const invalidKeys = Object.keys(patch).filter((k) => k !== "read_at");
          if (invalidKeys.length > 0) {
            return {
              data: null,
              error: {
                code: "42501",
                message: `permission denied for column(s): ${invalidKeys.join(", ")}`,
              },
            };
          }
        }

        const matched = tableRows.filter((row) =>
          predicates.every((fn) => fn(row)),
        );
        const updatedRows: Record<string, unknown>[] = [];
        for (const row of matched) {
          if (table === "notifications") {
            Object.assign(row, patch);
          } else {
            Object.assign(row, patch, {
              updated_at:
                typeof patch.updated_at === "string"
                  ? patch.updated_at
                  : nextIso(),
            });
          }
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
      state.selectCalls.push({ table, columns: selectCols });
      let rows = tableRows.map((r) => ({ ...r }));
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
      select(cols = "*", opts?: { count?: "exact"; head?: boolean }) {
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
        predicates.push((row) => row[col] === val);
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
      is(col: string, val: unknown) {
        predicates.push((row) => (row[col] ?? null) === val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        predicates.push((row) => vals.includes(row[col]));
        return builder;
      },
      ilike(col: string, pattern: string) {
        const expected = pattern
          .replace(/\\\\%/g, "%")
          .replace(/\\\\_/g, "_")
          .replace(/\\%/g, "%")
          .replace(/\\_/g, "_")
          .toLowerCase();
        predicates.push(
          (row) =>
            typeof row[col] === "string" &&
            row[col].toLowerCase() === expected,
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
      limit(n: number) {
        limitCount = n;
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
        onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
      ) {
        return execute().then(onfulfilled, onrejected);
      },
    };

    return builder;
  }

  return {
    from(table: TableName) {
      return makeQueryBuilder(table);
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
            joined_at: gm.joined_at,
            display_name: user.display_name ?? "",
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
        const targetUserId = String(params.p_target_user_id);
        const actorUserId = String(params.p_actor_user_id);
        const reason = params.p_reason ?? null;

        const target = state.group_members.find(
          (gm) => gm.group_id === groupId && gm.user_id === targetUserId,
        );
        if (!target) {
          return { data: false, error: null };
        }
        if (target.role === "owner") {
          return {
            data: null,
            error: {
              code: "42501",
              message: "Cannot remove group owner; transfer ownership first",
            },
          };
        }

        state.group_members = state.group_members.filter(
          (gm) => !(gm.group_id === groupId && gm.user_id === targetUserId),
        );
        state.notifications = state.notifications.filter(
          (n) => !(n.user_id === targetUserId && n.group_id === groupId),
        );
        state.audit_logs.push({
          id: globalThis.crypto.randomUUID(),
          group_id: groupId,
          actor_user_id: actorUserId,
          target_user_id: targetUserId,
          action: actorUserId === targetUserId ? "member_left" : "member_removed",
          details: { previous_role: target.role, reason },
          created_at: nextIso(),
        });
        return { data: true, error: null };
      }

      return { data: null, error: { message: `Unknown RPC: ${fn}` } };
    },
  } as unknown as FullMockClient;
}

const allowRateLimit: RateLimitRpcExecutor = async () => ({
  data: { allowed: true, remaining: 9, reset_at: "2026-12-05T13:00:00.000Z" },
  error: null,
});

describe("notifications schemas", () => {
  it("validates unreadOnly preprocessing, limit cap <= 50, and UUID schemas", () => {
    expect(listNotificationsQuerySchema.parse({})).toEqual({
      limit: 20,
      unreadOnly: false,
    });
    expect(
      listNotificationsQuerySchema.parse({ unreadOnly: "1", limit: "10" }),
    ).toEqual({ limit: 10, unreadOnly: true });
    expect(listNotificationsQuerySchema.parse({ unreadOnly: "true" })).toEqual({
      limit: 20,
      unreadOnly: true,
    });
    expect(listNotificationsQuerySchema.parse({ unreadOnly: "false" })).toEqual(
      { limit: 20, unreadOnly: false },
    );
    expect(
      listNotificationsQuerySchema.safeParse({ limit: 51 }).success,
    ).toBe(false);

    expect(
      markNotificationReadSchema.safeParse({ notificationId: OWNER_ID }).success,
    ).toBe(true);
    expect(
      markNotificationReadSchema.safeParse({ notificationId: "bad-id" }).success,
    ).toBe(false);
    expect(
      invitationIdSchema.safeParse({ invitationId: ADMIN_ID }).success,
    ).toBe(true);
  });
});

describe("quiet event fan-out & targeted discussion notifications", () => {
  it("fans out member_joined, project_updated, and paper_added to active peers excluding actor", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state, { isAdmin: true });

    const group = await createGroup(
      OWNER_ID,
      { name: "Distributed Systems" },
      userClient,
      adminClient,
    );
    state.group_members.push({
      id: globalThis.crypto.randomUUID(),
      group_id: group.id,
      user_id: ADMIN_ID,
      role: "admin",
      joined_at: "2026-12-05T10:30:00.000Z",
    });

    // Invite MEMBER_A_ID and accept -> notifies OWNER_ID & ADMIN_ID, NOT MEMBER_A_ID or OUTSIDER_ID
    const invite = await createGroupInvitation(
      group.id,
      OWNER_ID,
      { invitedEmail: "membera@lab.edu", role: "member" },
      userClient,
      adminClient,
    );
    const memberASession: SessionContext = {
      userId: MEMBER_A_ID,
      email: "membera@lab.edu",
      emailVerifiedAt: "2026-12-05T10:00:00.000Z",
    };
    await acceptInvitationById(
      invite.invitation.id,
      memberASession,
      adminClient,
      allowRateLimit,
    );

    expect(state.notifications).toHaveLength(2);
    expect(
      state.notifications.map((n) => n.user_id).sort(),
    ).toEqual([OWNER_ID, ADMIN_ID].sort());

    // Create project by ADMIN_ID -> notifies OWNER_ID & MEMBER_A_ID, NOT ADMIN_ID
    const project = await createProject(
      group.id,
      ADMIN_ID,
      { title: "Consensus Study", status: "exploring" },
      userClient,
      adminClient,
    );

    const projectNotifs = state.notifications.filter(
      (n) =>
        state.activity_events.find((e) => e.id === n.activity_event_id)
          ?.event_type === "project_updated",
    );
    expect(projectNotifs.map((n) => n.user_id).sort()).toEqual(
      [OWNER_ID, MEMBER_A_ID].sort(),
    );

    // Add paper by MEMBER_A_ID -> notifies OWNER_ID & ADMIN_ID, NOT MEMBER_A_ID
    const addedPaper = await addPaperToProject(
      project.id,
      MEMBER_A_ID,
      group.id,
      { mode: "manual", title: "Raft Paper" },
      userClient,
      adminClient,
    );

    const paperNotifs = state.notifications.filter(
      (n) =>
        state.activity_events.find((e) => e.id === n.activity_event_id)
          ?.event_type === "paper_added",
    );
    expect(paperNotifs.map((n) => n.user_id).sort()).toEqual(
      [OWNER_ID, ADMIN_ID].sort(),
    );

    const ownerList = await listNotifications(OWNER_ID, {}, userClient);
    expect(ownerList.items).toHaveLength(3);
    expect(ownerList.items[0]!.targetHref).toBe(
      `/groups/${group.id}/projects/${project.id}/papers/${addedPaper.projectPaperId}`,
    );
    expect(ownerList.items[1]!.targetHref).toBe(
      `/groups/${group.id}/projects/${project.id}`,
    );
    expect(ownerList.items[2]!.targetHref).toBe(
      `/groups/${group.id}?tab=members`,
    );
  });

  it("targets contribution_posted notifications strictly to threadCreatorId (root) and [parentAuthorId, threadCreatorId] (reply)", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state, { isAdmin: true });

    const group = await createGroup(
      OWNER_ID,
      { name: "Paper Reading Group" },
      userClient,
      adminClient,
    );
    state.group_members.push(
      {
        id: globalThis.crypto.randomUUID(),
        group_id: group.id,
        user_id: ADMIN_ID,
        role: "admin",
        joined_at: "2026-12-05T10:10:00.000Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: group.id,
        user_id: MEMBER_A_ID,
        role: "member",
        joined_at: "2026-12-05T10:11:00.000Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: group.id,
        user_id: MEMBER_B_ID,
        role: "member",
        joined_at: "2026-12-05T10:12:00.000Z",
      },
    );

    const project = await createProject(
      group.id,
      OWNER_ID,
      { title: "LLM Inference", status: "literature_review" },
      userClient,
      adminClient,
    );
    const paper = await addPaperToProject(
      project.id,
      OWNER_ID,
      group.id,
      { mode: "manual", title: "PagedAttention" },
      userClient,
      adminClient,
    );

    // Clear prior notifications to inspect discussion fan-out cleanly
    state.notifications = [];

    // Thread created by OWNER_ID
    const thread = await createThread(
      project.id,
      paper.projectPaperId,
      OWNER_ID,
      group.id,
      { title: "Block Table Overhead" },
      userClient,
      adminClient,
    );

    // 1) Root contribution by OWNER_ID on own thread -> 0 notifications
    await postContribution(
      project.id,
      thread.id,
      OWNER_ID,
      group.id,
      {
        contributionType: "observation",
        epistemicRole: "evidence",
        body: "Thread starter note",
      },
      userClient,
      adminClient,
    );
    expect(state.notifications).toHaveLength(0);

    // 2) Root contribution by MEMBER_A_ID -> notifies ONLY OWNER_ID (threadCreatorId)
    const rootByA = await postContribution(
      project.id,
      thread.id,
      MEMBER_A_ID,
      group.id,
      {
        contributionType: "question",
        epistemicRole: "hypothesis",
        body: "Does fragmentation increase at batch 128?",
      },
      userClient,
      adminClient,
    );
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]!.user_id).toBe(OWNER_ID);

    // 3) Reply by MEMBER_B_ID to MEMBER_A_ID's root in OWNER_ID's thread -> notifies MEMBER_A_ID & OWNER_ID, NOT ADMIN_ID or MEMBER_B_ID
    state.notifications = [];
    const replyByB = await postContribution(
      project.id,
      thread.id,
      MEMBER_B_ID,
      group.id,
      {
        parentId: rootByA.id,
        contributionType: "insight",
        epistemicRole: "interpretation",
        body: "Figure 4 shows <4% internal fragmentation.",
      },
      userClient,
      adminClient,
    );
    expect(state.notifications.map((n) => n.user_id).sort()).toEqual(
      [MEMBER_A_ID, OWNER_ID].sort(),
    );

    const memberANotifs = await listNotifications(MEMBER_A_ID, {}, userClient);
    expect(memberANotifs.items[0]!.targetHref).toBe(
      `/groups/${group.id}/projects/${project.id}/papers/${paper.projectPaperId}?thread=${thread.id}#contribution-${replyByB.id}`,
    );
    expect(memberANotifs.items[0]!.title).toContain("Block Table Overhead");
  });

  it("deduplicates recipientUserIds and ignores non-members in createNotificationsForEvent", async () => {
    const state = createInitialState();
    const adminClient = createStatefulMockClient(state, { isAdmin: true });
    const groupId = globalThis.crypto.randomUUID();
    const eventId = globalThis.crypto.randomUUID();

    state.group_members.push(
      {
        id: globalThis.crypto.randomUUID(),
        group_id: groupId,
        user_id: OWNER_ID,
        role: "owner",
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: groupId,
        user_id: MEMBER_A_ID,
        role: "member",
      },
    );

    const count = await createNotificationsForEvent({
      groupId,
      activityEventId: eventId,
      actorUserId: OWNER_ID,
      recipientUserIds: [
        MEMBER_A_ID,
        MEMBER_A_ID,
        OWNER_ID,
        OUTSIDER_ID,
      ],
      adminClient,
    });

    expect(count).toBe(1);
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]!.user_id).toBe(MEMBER_A_ID);
  });
});

describe("notification isolation, pagination, mark-read column grant, and tray", () => {
  it("enforces keyset pagination, unreadOnly, strict user isolation, read_at-only updates, and removed-member zero visibility", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state, { isAdmin: true });

    const group1 = await createGroup(
      OWNER_ID,
      { name: "Group Alpha" },
      userClient,
      adminClient,
    );
    const group2 = await createGroup(
      ADMIN_ID,
      { name: "Group Beta" },
      userClient,
      adminClient,
    );

    state.group_members.push(
      {
        id: globalThis.crypto.randomUUID(),
        group_id: group1.id,
        user_id: MEMBER_A_ID,
        role: "member",
        joined_at: "2026-12-05T10:00:00.000Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: group2.id,
        user_id: MEMBER_A_ID,
        role: "member",
        joined_at: "2026-12-05T10:00:00.000Z",
      },
    );

    // Seed 3 notifications for MEMBER_A_ID in group1 (including a thread_created & former member event)
    // and 1 notification in group2, plus 1 notification for OWNER_ID
    const seededNotifIds: string[] = [];
    for (let i = 1; i <= 3; i += 1) {
      const evId = globalThis.crypto.randomUUID();
      const ts = new Date(Date.UTC(2026, 11, 5, 13, 0, i)).toISOString();
      state.activity_events.push({
        id: evId,
        group_id: group1.id,
        project_id: OWNER_ID,
        actor_user_id: i === 1 ? OUTSIDER_ID : OWNER_ID,
        event_type: i === 2 ? "thread_created" : "project_updated",
        entity_type: i === 2 ? "discussion_thread" : "project",
        entity_id: evId,
        metadata:
          i === 2
            ? { title: "Thread Two", project_paper_id: ADMIN_ID }
            : { verb: "created", title: `Project ${i}` },
        created_at: ts,
      });
      const nId = globalThis.crypto.randomUUID();
      seededNotifIds.push(nId);
      state.notifications.push({
        id: nId,
        user_id: MEMBER_A_ID,
        group_id: group1.id,
        activity_event_id: evId,
        read_at: i === 1 ? "2026-12-05T13:05:00.000Z" : null,
        created_at: ts,
      });
    }

    const g2EventId = globalThis.crypto.randomUUID();
    const g2NotifId = globalThis.crypto.randomUUID();
    state.activity_events.push({
      id: g2EventId,
      group_id: group2.id,
      project_id: null,
      actor_user_id: null,
      event_type: "member_joined",
      entity_type: "group_member",
      entity_id: MEMBER_A_ID,
      metadata: {},
      created_at: "2026-12-05T13:00:10.000Z",
    });
    state.notifications.push({
      id: g2NotifId,
      user_id: MEMBER_A_ID,
      group_id: group2.id,
      activity_event_id: g2EventId,
      read_at: null,
      created_at: "2026-12-05T13:00:10.000Z",
    });

    const ownerNotifId = globalThis.crypto.randomUUID();
    state.notifications.push({
      id: ownerNotifId,
      user_id: OWNER_ID,
      group_id: group1.id,
      activity_event_id: state.activity_events[0]!.id,
      read_at: null,
      created_at: "2026-12-05T13:00:20.000Z",
    });

    expect(await countUnreadNotifications(MEMBER_A_ID, userClient)).toBe(3);

    // Keyset pagination (limit 2 -> 2 pages)
    const page1 = await listNotifications(MEMBER_A_ID, { limit: 2 }, userClient);
    expect(page1.items).toHaveLength(2);
    expect(page1.hasMore).toBe(true);
    expect(page1.items.map((n) => n.id)).toEqual([g2NotifId, seededNotifIds[2]!]);
    expect(page1.items[0]!.actorDisplayName).toBe("System");

    const page2 = await listNotifications(
      MEMBER_A_ID,
      { limit: 2, cursor: page1.nextCursor! },
      userClient,
    );
    expect(page2.items).toHaveLength(2);
    expect(page2.hasMore).toBe(false);
    expect(page2.items[0]!.targetHref).toBe(
      `/groups/${group1.id}/projects/${OWNER_ID}/papers/${ADMIN_ID}?thread=${state.activity_events[1]!.id}`,
    );
    expect(page2.items[1]!.actorDisplayName).toBe("Former member");
    expect(page2.items[1]!.isRead).toBe(true);

    // unreadOnly filter
    const unreadPage = await listNotifications(
      MEMBER_A_ID,
      { unreadOnly: true },
      userClient,
    );
    expect(unreadPage.items).toHaveLength(3);
    expect(unreadPage.items.every((n) => !n.isRead)).toBe(true);

    // User isolation: MEMBER_A_ID cannot mark OWNER_ID's notification read -> uniform 404
    await expect(
      markNotificationRead(MEMBER_A_ID, ownerNotifId, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Invalid UUID -> uniform 404
    await expect(
      markNotificationRead(MEMBER_A_ID, "not-a-uuid", userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Valid markNotificationRead updates ONLY { read_at }
    state.updateCalls = [];
    const marked = await markNotificationRead(
      MEMBER_A_ID,
      seededNotifIds[2]!,
      userClient,
    );
    expect(marked.id).toBe(seededNotifIds[2]);
    expect(state.updateCalls).toHaveLength(1);
    expect(Object.keys(state.updateCalls[0]!.patch)).toEqual(["read_at"]);
    expect(await countUnreadNotifications(MEMBER_A_ID, userClient)).toBe(2);

    // Removed-member zero visibility: remove MEMBER_A_ID from group1
    state.group_members = state.group_members.filter(
      (gm) => !(gm.group_id === group1.id && gm.user_id === MEMBER_A_ID),
    );
    expect(await countUnreadNotifications(MEMBER_A_ID, userClient)).toBe(1);
    const afterLeave = await listNotifications(MEMBER_A_ID, {}, userClient);
    expect(afterLeave.items.map((n) => n.id)).toEqual([g2NotifId]);
    await expect(
      markNotificationRead(MEMBER_A_ID, seededNotifIds[1]!, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // markAllNotificationsRead updates ONLY { read_at } and stays scoped to active groups
    state.updateCalls = [];
    const markAllRes = await markAllNotificationsRead(MEMBER_A_ID, userClient);
    expect(markAllRes.updatedCount).toBe(1);
    expect(Object.keys(state.updateCalls[0]!.patch)).toEqual(["read_at"]);
    expect(await countUnreadNotifications(MEMBER_A_ID, userClient)).toBe(0);

    // Never queries public.users directly during notification hydration
    expect(state.selectCalls.some((c) => c.table === "users")).toBe(false);
  });
});

describe("verified-email pending invitations, tray summary, and leaveGroup", () => {
  it("lists pending invites only for verified emails, excludes active groups, never exposes token_hash, and handles tray accept/decline", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state, { isAdmin: true });

    const group1 = await createGroup(
      OWNER_ID,
      { name: "Vision Lab" },
      userClient,
      adminClient,
    );
    const group2 = await createGroup(
      OWNER_ID,
      { name: "NLP Lab" },
      userClient,
      adminClient,
    );

    const inv1 = await createGroupInvitation(
      group1.id,
      OWNER_ID,
      { invitedEmail: "MemberA@lab.edu", role: "admin" },
      userClient,
      adminClient,
    );
    const inv2 = await createGroupInvitation(
      group2.id,
      OWNER_ID,
      { invitedEmail: "membera@lab.edu", role: "member" },
      userClient,
      adminClient,
    );
    // Already a member of group1 -> should be excluded from pending invites
    state.group_members.push({
      id: globalThis.crypto.randomUUID(),
      group_id: group1.id,
      user_id: MEMBER_A_ID,
      role: "member",
      joined_at: "2026-12-05T10:30:00.000Z",
    });

    // Unverified user gets []
    expect(
      await listPendingInvitesForVerifiedUser(
        MEMBER_A_ID,
        "membera@lab.edu",
        null,
        adminClient,
      ),
    ).toEqual([]);

    // Verified user sees only group2 pending invite, with zero token_hash/rawToken
    const tray = await getNotificationTraySummary(
      MEMBER_A_ID,
      "membera@lab.edu",
      "2026-12-05T10:00:00.000Z",
      userClient,
      adminClient,
    );
    expect(tray.pendingInvitationsCount).toBe(1);
    expect(tray.pendingInvitations[0]!.id).toBe(inv2.invitation.id);
    expect(tray.pendingInvitations[0]!.groupName).toBe("NLP Lab");
    expect(tray.totalBadgeCount).toBe(
      tray.unreadNotificationCount + tray.pendingInvitationsCount,
    );

    const serialized = JSON.stringify(tray);
    expect(serialized).not.toContain("token_hash");
    expect(serialized).not.toContain(inv1.rawToken);
    expect(serialized).not.toContain(inv2.rawToken);

    // Wrong user email rejected with 403
    const outsiderSession: SessionContext = {
      userId: OUTSIDER_ID,
      email: "outsider@other.edu",
      emailVerifiedAt: "2026-12-05T10:00:00.000Z",
    };
    await expect(
      acceptInvitationById(
        inv2.invitation.id,
        outsiderSession,
        adminClient,
        allowRateLimit,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Unverified session rejected with 403
    await expect(
      declineInvitationById(
        inv2.invitation.id,
        {
          userId: MEMBER_A_ID,
          email: "membera@lab.edu",
          emailVerifiedAt: null,
        },
        adminClient,
        allowRateLimit,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Accept inv2 -> adds membership & atomic single-use blocks second accept/decline
    const memberASession: SessionContext = {
      userId: MEMBER_A_ID,
      email: "membera@lab.edu",
      emailVerifiedAt: "2026-12-05T10:00:00.000Z",
    };
    const accepted = await acceptInvitationById(
      inv2.invitation.id,
      memberASession,
      adminClient,
      allowRateLimit,
    );
    expect(accepted).toEqual({
      groupId: group2.id,
      invitationId: inv2.invitation.id,
      role: "member",
    });

    await expect(
      acceptInvitationById(
        inv2.invitation.id,
        memberASession,
        adminClient,
        allowRateLimit,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    await expect(
      declineInvitationById(
        inv2.invitation.id,
        memberASession,
        adminClient,
        allowRateLimit,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
  });

  it("blocks sole owner from leaving with 403 and immediately revokes & purges notifications for non-owners", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state, { isAdmin: true });

    const group1 = await createGroup(
      OWNER_ID,
      { name: "Primary Group" },
      userClient,
      adminClient,
    );
    const group2 = await createGroup(
      MEMBER_A_ID,
      { name: "Other Group" },
      userClient,
      adminClient,
    );

    state.group_members.push(
      {
        id: globalThis.crypto.randomUUID(),
        group_id: group1.id,
        user_id: ADMIN_ID,
        role: "admin",
        joined_at: "2026-12-05T10:10:00.000Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: group1.id,
        user_id: MEMBER_A_ID,
        role: "member",
        joined_at: "2026-12-05T10:11:00.000Z",
      },
    );

    // Seed notifications for ADMIN_ID & MEMBER_A_ID in group1, and MEMBER_A_ID in group2
    const ev1 = globalThis.crypto.randomUUID();
    const ev2 = globalThis.crypto.randomUUID();
    state.activity_events.push(
      {
        id: ev1,
        group_id: group1.id,
        project_id: null,
        actor_user_id: OWNER_ID,
        event_type: "member_joined",
        entity_type: "group_member",
        entity_id: MEMBER_A_ID,
        metadata: {},
        created_at: "2026-12-05T10:20:00.000Z",
      },
      {
        id: ev2,
        group_id: group2.id,
        project_id: null,
        actor_user_id: OWNER_ID,
        event_type: "member_joined",
        entity_type: "group_member",
        entity_id: OWNER_ID,
        metadata: {},
        created_at: "2026-12-05T10:21:00.000Z",
      },
    );
    state.notifications.push(
      {
        id: globalThis.crypto.randomUUID(),
        user_id: ADMIN_ID,
        group_id: group1.id,
        activity_event_id: ev1,
        read_at: null,
        created_at: "2026-12-05T10:20:00.000Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        user_id: MEMBER_A_ID,
        group_id: group1.id,
        activity_event_id: ev1,
        read_at: null,
        created_at: "2026-12-05T10:20:00.000Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        user_id: MEMBER_A_ID,
        group_id: group2.id,
        activity_event_id: ev2,
        read_at: null,
        created_at: "2026-12-05T10:21:00.000Z",
      },
    );

    // Sole owner cannot leave -> 403 FORBIDDEN with exact actionable message
    await expect(
      leaveGroup(group1.id, OWNER_ID, userClient, adminClient),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
      message:
        "The sole group owner cannot leave. Transfer ownership to another member or delete the group first.",
    });

    // Non-member cannot leave -> uniform 404
    await expect(
      leaveGroup(group1.id, OUTSIDER_ID, userClient, adminClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Admin leaves group1 -> purged from group1, audit logged
    const adminLeft = await leaveGroup(
      group1.id,
      ADMIN_ID,
      userClient,
      adminClient,
    );
    expect(adminLeft).toEqual({
      left: true,
      groupId: group1.id,
      userId: ADMIN_ID,
    });
    expect(
      state.notifications.filter((n) => n.user_id === ADMIN_ID),
    ).toHaveLength(0);

    // Member leaves group1 -> group1 notifications purged, group2 notifications preserved
    await leaveGroup(group1.id, MEMBER_A_ID, userClient, adminClient);
    expect(
      state.notifications.filter(
        (n) => n.user_id === MEMBER_A_ID && n.group_id === group1.id,
      ),
    ).toHaveLength(0);
    expect(
      state.notifications.filter(
        (n) => n.user_id === MEMBER_A_ID && n.group_id === group2.id,
      ),
    ).toHaveLength(1);

    // Immediate revocation -> subsequent access returns 404
    await expect(
      getGroupWorkspace(group1.id, ADMIN_ID, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
    await expect(
      getGroupWorkspace(group1.id, MEMBER_A_ID, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    expect(
      state.audit_logs.filter((a) => a.action === "member_left"),
    ).toHaveLength(2);
  });
});
