import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import {
  createThreadSchema,
  editContributionSchema,
  isWithinThreadEditWindow,
  listPaperThreadsQuerySchema,
  listProjectThreadsQuerySchema,
  listThreadContributionsQuerySchema,
  postContributionSchema,
  softDeleteContributionSchema,
  THREAD_EDIT_WINDOW_MS,
  toggleUpvoteSchema,
  updateThreadSchema,
  updateThreadTitleSchema,
} from "@/modules/discussions/schemas";
import {
  createThread,
  editContribution,
  listPaperThreads,
  listProjectThreads,
  listThreadContributions,
  postContribution,
  softDeleteContribution,
  toggleUpvote,
  updateThread,
  type DiscussionsDbClient,
} from "@/modules/discussions/service";
import {
  ensureUserSavedCategories,
  saveItem,
  type SavedItemsDbClient,
} from "@/modules/saved-items/service";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_A_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_B_ID = "44444444-4444-4444-8444-444444444444";
const FORMER_MEMBER_ID = "55555555-5555-4555-8555-555555555555";
const OUTSIDER_ID = "66666666-6666-4666-8666-666666666666";

const GROUP_1_ID = "aaaa1111-1111-4111-8111-111111111111";
const GROUP_2_ID = "bbbb2222-2222-4222-8222-222222222222";

const PROJECT_1_ID = "cccc1111-1111-4111-8111-111111111111";
const PROJECT_2_ID = "dddd2222-2222-4222-8222-222222222222";

const PAPER_1_ID = "eeee1111-1111-4111-8111-111111111111";
const PAPER_2_ID = "eeee2222-2222-4222-8222-222222222222";
const PAPER_3_ID = "eeee3333-3333-4333-8333-333333333333";

const PP_1_ID = "ffff1111-1111-4111-8111-111111111111";
const PP_2_ID = "ffff2222-2222-4222-8222-222222222222";
const PP_OTHER_PROJECT_ID = "ffff3333-3333-4333-8333-333333333333";

interface MockDbState {
  users: Record<string, unknown>[];
  groups: Record<string, unknown>[];
  group_members: Record<string, unknown>[];
  projects: Record<string, unknown>[];
  papers: Record<string, unknown>[];
  project_papers: Record<string, unknown>[];
  discussion_threads: Record<string, unknown>[];
  contributions: Record<string, unknown>[];
  contribution_upvotes: Record<string, unknown>[];
  user_saved_categories: Record<string, unknown>[];
  promoted_candidates: Record<string, unknown>[];
  activity_events: Record<string, unknown>[];
  audit_logs: Record<string, unknown>[];
  selectCalls: Array<{ table: string; columns: string }>;
  deleteCalls: Array<{ table: string }>;
  rpcCalls: Array<{ fn: string; params: Record<string, unknown> }>;
  activeAuthUserId: string | null;
  onBeforeInsert?: (
    table: TableName,
    item: Record<string, unknown>,
  ) => { code: string; message: string } | null;
}

function createInitialState(): MockDbState {
  const now = "2026-12-05T10:00:00.000Z";
  return {
    users: [
      {
        id: OWNER_ID,
        email: "owner@lab.edu",
        display_name: "Dr. Ada Lovelace",
        avatar_url: "https://cdn.example.com/ada.png",
      },
      {
        id: ADMIN_ID,
        email: "admin@lab.edu",
        display_name: "Grace Hopper",
        avatar_url: null,
      },
      {
        id: MEMBER_A_ID,
        email: "alice@lab.edu",
        display_name: "Alice Turing",
        avatar_url: "https://cdn.example.com/alice.png",
      },
      {
        id: MEMBER_B_ID,
        email: "bob@lab.edu",
        display_name: "Bob Dijkstra",
        avatar_url: null,
      },
      {
        id: FORMER_MEMBER_ID,
        email: "former@lab.edu",
        display_name: "Former User Secret Name",
        avatar_url: "https://cdn.example.com/former.png",
      },
      {
        id: OUTSIDER_ID,
        email: "outsider@other.edu",
        display_name: "Outsider",
        avatar_url: null,
      },
    ],
    groups: [
      { id: GROUP_1_ID, name: "Systems Lab", owner_id: OWNER_ID },
      { id: GROUP_2_ID, name: "Theory Lab", owner_id: OUTSIDER_ID },
    ],
    group_members: [
      {
        id: globalThis.crypto.randomUUID(),
        group_id: GROUP_1_ID,
        user_id: OWNER_ID,
        role: "owner",
        joined_at: now,
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: GROUP_1_ID,
        user_id: ADMIN_ID,
        role: "admin",
        joined_at: now,
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: GROUP_1_ID,
        user_id: MEMBER_A_ID,
        role: "member",
        joined_at: now,
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: GROUP_1_ID,
        user_id: MEMBER_B_ID,
        role: "member",
        joined_at: now,
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: GROUP_2_ID,
        user_id: OUTSIDER_ID,
        role: "owner",
        joined_at: now,
      },
    ],
    projects: [
      {
        id: PROJECT_1_ID,
        group_id: GROUP_1_ID,
        created_by_user_id: OWNER_ID,
        title: "Distributed Consensus",
        status: "literature_review",
        created_at: now,
        updated_at: now,
      },
      {
        id: PROJECT_2_ID,
        group_id: GROUP_2_ID,
        created_by_user_id: OUTSIDER_ID,
        title: "Zero-Knowledge Proofs",
        status: "exploring",
        created_at: now,
        updated_at: now,
      },
    ],
    papers: [
      {
        id: PAPER_1_ID,
        title: "In Search of an Understandable Consensus Algorithm (Raft)",
        year: 2014,
      },
      {
        id: PAPER_2_ID,
        title: "Paxos Made Simple",
        year: 2001,
      },
      {
        id: PAPER_3_ID,
        title: "Private Group Paper",
        year: 2024,
      },
    ],
    project_papers: [
      {
        id: PP_1_ID,
        project_id: PROJECT_1_ID,
        paper_id: PAPER_1_ID,
        added_by_user_id: OWNER_ID,
        created_at: now,
        updated_at: now,
      },
      {
        id: PP_2_ID,
        project_id: PROJECT_1_ID,
        paper_id: PAPER_2_ID,
        added_by_user_id: MEMBER_A_ID,
        created_at: now,
        updated_at: now,
      },
      {
        id: PP_OTHER_PROJECT_ID,
        project_id: PROJECT_2_ID,
        paper_id: PAPER_3_ID,
        added_by_user_id: OUTSIDER_ID,
        created_at: now,
        updated_at: now,
      },
    ],
    discussion_threads: [],
    contributions: [],
    contribution_upvotes: [],
    user_saved_categories: [],
    promoted_candidates: [],
    activity_events: [],
    audit_logs: [],
    selectCalls: [],
    deleteCalls: [],
    rpcCalls: [],
    activeAuthUserId: null,
  };
}

type TableName =
  | "users"
  | "groups"
  | "group_members"
  | "projects"
  | "papers"
  | "project_papers"
  | "discussion_threads"
  | "contributions"
  | "contribution_upvotes"
  | "user_saved_categories"
  | "promoted_candidates"
  | "activity_events"
  | "audit_logs";

type FilterPredicate = (row: Record<string, unknown>) => boolean;

function parseOrKeysetFilter(orExpr: string): FilterPredicate {
  const descMatch =
    /^([a-z_]+)\.lt\."([^"]+)",and\(\1\.eq\."\2",id\.lt\."([^"]+)"\)$/.exec(
      orExpr,
    );
  if (descMatch) {
    const col = descMatch[1]!;
    const sortVal = descMatch[2]!;
    const idVal = descMatch[3]!;
    return (row) => {
      const rowSort = String(row[col] ?? "");
      const rowId = String(row.id ?? "");
      return rowSort < sortVal || (rowSort === sortVal && rowId < idVal);
    };
  }

  const ascMatch =
    /^([a-z_]+)\.gt\."([^"]+)",and\(\1\.eq\."\2",id\.gt\."([^"]+)"\)$/.exec(
      orExpr,
    );
  if (ascMatch) {
    const col = ascMatch[1]!;
    const sortVal = ascMatch[2]!;
    const idVal = ascMatch[3]!;
    return (row) => {
      const rowSort = String(row[col] ?? "");
      const rowId = String(row.id ?? "");
      return rowSort > sortVal || (rowSort === sortVal && rowId > idVal);
    };
  }

  throw new Error(`Unsupported .or() keyset filter expression: ${orExpr}`);
}

function createStatefulMockClient(state: MockDbState): DiscussionsDbClient {
  let seq = 0;
  const nextIso = () => {
    seq += 1;
    return new Date(Date.UTC(2026, 11, 5, 12, 0, seq)).toISOString();
  };

  function makeQueryBuilder(table: TableName) {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let selectCols = "*";
    let selectOpts: { count?: string; head?: boolean } | undefined;
    let payload: Record<string, unknown> | Record<string, unknown>[] | null =
      null;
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
          if (state.onBeforeInsert) {
            const injectedError = state.onBeforeInsert(table, item);
            if (injectedError) {
              return { data: null, error: injectedError };
            }
          }

          const ts = nextIso();
          const record: Record<string, unknown> = {
            id: item.id ?? globalThis.crypto.randomUUID(),
            created_at: item.created_at ?? ts,
            updated_at: item.updated_at ?? ts,
            ...item,
          };

          if (table === "contribution_upvotes") {
            const duplicate = state.contribution_upvotes.find(
              (u) =>
                u.user_id === record.user_id &&
                u.contribution_id === record.contribution_id,
            );
            if (duplicate) {
              return {
                data: null,
                error: {
                  code: "23505",
                  message:
                    'duplicate key value violates unique constraint "uq_contribution_upvotes_user_contribution"',
                },
              };
            }
          }

          if (table === "promoted_candidates") {
            const duplicate = state.promoted_candidates.find(
              (row) =>
                row.user_id === record.user_id &&
                row.source_contribution_id === record.source_contribution_id,
            );
            if (duplicate) {
              return {
                data: null,
                error: {
                  code: "23505",
                  message:
                    'duplicate key value violates unique constraint "uq_promoted_candidates_user_source"',
                },
              };
            }
          }

          if (table === "contributions") {
            record.is_edited = item.is_edited ?? false;
            record.edited_at = item.edited_at ?? null;
            record.deleted_at = item.deleted_at ?? null;

            if (record.parent_id !== null && record.parent_id !== undefined) {
              const parent = state.contributions.find(
                (c) => c.id === record.parent_id,
              );
              if (!parent) {
                return {
                  data: null,
                  error: { code: "23503", message: "Parent not found" },
                };
              }
              if (parent.thread_id !== record.thread_id) {
                return {
                  data: null,
                  error: {
                    code: "23514",
                    message: "Reply parent must belong to the same thread",
                  },
                };
              }
              if (parent.parent_id !== null) {
                return {
                  data: null,
                  error: {
                    code: "23514",
                    message: "Contribution reply depth cannot exceed 1",
                  },
                };
              }
            }
          }

          tableRows.push(record);
          insertedRows.push({ ...record });
        }

        if (expectSingle || expectMaybeSingle) {
          return { data: insertedRows[0] ?? null, error: null };
        }
        return { data: insertedRows, error: null };
      }

      if (op === "update") {
        const patch = (
          payload && !Array.isArray(payload) ? payload : {}
        ) as Record<string, unknown>;
        const matched = tableRows.filter((row) =>
          predicates.every((fn) => fn(row)),
        );
        const updatedRows: Record<string, unknown>[] = [];
        for (const row of matched) {
          if (table === "contributions") {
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
        state.deleteCalls.push({ table });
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
      let rows = tableRows
        .map((r) => ({ ...r }))
        .filter((row) => predicates.every((fn) => fn(row)));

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

      if (limitCount !== null) {
        rows = rows.slice(0, limitCount);
      }

      const count = selectOpts?.count === "exact" ? rows.length : undefined;
      if (selectOpts?.head) {
        return { data: null, count: count ?? null, error: null };
      }

      if (expectSingle) {
        return {
          data: rows[0] ?? null,
          count,
          error: rows[0] ? null : { code: "PGRST116" },
        };
      }
      if (expectMaybeSingle) {
        return { data: rows[0] ?? null, count, error: null };
      }
      return { data: rows, count, error: null };
    };

    const builder = {
      select(cols = "*", opts?: { count?: string; head?: boolean }) {
        selectCols = cols;
        selectOpts = opts;
        return builder;
      },
      insert(data: Record<string, unknown> | Record<string, unknown>[]) {
        op = "insert";
        payload = data;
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
      is(col: string, val: unknown) {
        predicates.push((row) => (row[col] ?? null) === val);
        return builder;
      },
      in(col: string, values: unknown[]) {
        const set = new Set(values);
        predicates.push((row) => set.has(row[col]));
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
            }) => TResult1 | PromiseLike<TResult1>)
          | null,
        onrejected?:
          | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
          | null,
      ) {
        return execute().then(onfulfilled, onrejected);
      },
    };

    return builder;
  }

  return {
    from(table: string) {
      return makeQueryBuilder(table as TableName);
    },
    async rpc(fn: string, params: Record<string, unknown> = {}) {
      state.rpcCalls.push({ fn, params });
      if (fn === "list_group_peer_profiles") {
        const groupId = params.p_group_id;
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
            short_bio: null,
            institution: null,
            academic_level: null,
            research_interests: [],
          };
        });
        return { data: rows, error: null };
      }
      if (fn === "ensure_default_saved_categories") {
        const uid = state.activeAuthUserId;
        if (!uid) {
          return {
            data: null,
            error: { code: "42501", message: "Authentication required" },
          };
        }
        const existing = state.user_saved_categories.filter(
          (c) => c.user_id === uid,
        );
        if (existing.length === 0) {
          const starters = [
            { name: "Research Gap", sort_order: 10 },
            { name: "Key Idea", sort_order: 20 },
            { name: "Methodology", sort_order: 30 },
          ];
          for (const starter of starters) {
            const ts = nextIso();
            state.user_saved_categories.push({
              id: globalThis.crypto.randomUUID(),
              user_id: uid,
              name: starter.name,
              is_default: true,
              sort_order: starter.sort_order,
              created_at: ts,
              updated_at: ts,
            });
          }
        }
        const own = state.user_saved_categories
          .filter((c) => c.user_id === uid)
          .map((c) => ({ ...c }));
        return { data: own, error: null };
      }
      return { data: null, error: { message: `Unknown RPC ${fn}` } };
    },
  } as unknown as DiscussionsDbClient;
}

async function expectAppError(
  promise: Promise<unknown>,
  expectedCode: AppError["code"],
  expectedStatus: number,
  messageSubstring?: string,
) {
  try {
    await promise;
    expect.fail(`Expected AppError ${expectedCode} (${expectedStatus})`);
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    const appErr = err as AppError;
    expect(appErr.code).toBe(expectedCode);
    expect(appErr.status).toBe(expectedStatus);
    if (messageSubstring) {
      expect(appErr.message).toContain(messageSubstring);
    }
  }
}

describe("discussions module schemas", () => {
  it("validates thread, contribution, moderation, promotion, and query schemas", () => {
    const threadOk = createThreadSchema.safeParse({
      title: "  Leader Election Safety  ",
    });
    expect(threadOk.success).toBe(true);
    if (threadOk.success) {
      expect(threadOk.data.title).toBe("Leader Election Safety");
    }
    expect(createThreadSchema.safeParse({ title: "   " }).success).toBe(false);
    expect(createThreadSchema.safeParse({ title: "a\0b" }).success).toBe(false);

    expect(updateThreadSchema.safeParse({}).success).toBe(false);
    expect(updateThreadSchema.safeParse({ isResolved: true }).success).toBe(
      true,
    );
    expect(
      updateThreadSchema.safeParse({ title: "Renamed", isResolved: false })
        .success,
    ).toBe(true);
    expect(
      updateThreadTitleSchema.safeParse({ title: "  Refined title  " }),
    ).toMatchObject({ success: true, data: { title: "Refined title" } });
    expect(updateThreadTitleSchema.safeParse({ title: "   " }).success).toBe(
      false,
    );
    expect(
      updateThreadTitleSchema.safeParse({ title: "bad\0title" }).success,
    ).toBe(false);
    expect(
      isWithinThreadEditWindow(
        "2026-12-05T12:00:00.000Z",
        Date.parse("2026-12-05T12:15:00.000Z"),
      ),
    ).toBe(true);
    expect(
      isWithinThreadEditWindow(
        "2026-12-05T12:00:00.000Z",
        Date.parse("2026-12-05T12:15:00.001Z"),
      ),
    ).toBe(false);

    const contribOk = postContributionSchema.safeParse({
      parentId: "",
      contributionType: "critique",
      epistemicRole: "evidence",
      body: "  Figure 4 shows higher tail latency under churn.  ",
      pageNumber: "7",
      sectionLabel: "  5.2 Evaluation ",
      figureOrTableLabel: "",
      passageQuote: "  Tail latency increased by 2.4x. ",
    });
    expect(contribOk.success).toBe(true);
    if (contribOk.success) {
      expect(contribOk.data.parentId).toBeNull();
      expect(contribOk.data.pageNumber).toBe(7);
      expect(contribOk.data.sectionLabel).toBe("5.2 Evaluation");
      expect(contribOk.data.figureOrTableLabel).toBeNull();
      expect(contribOk.data.passageQuote).toBe("Tail latency increased by 2.4x.");
    }

    expect(
      postContributionSchema.safeParse({
        parentId: "not-a-uuid",
        contributionType: "question",
        epistemicRole: "hypothesis",
        body: "Test",
      }).success,
    ).toBe(false);

    expect(
      postContributionSchema.safeParse({
        contributionType: "question",
        epistemicRole: "hypothesis",
        body: "Test",
        pageNumber: 0,
      }).success,
    ).toBe(false);

    expect(
      postContributionSchema.safeParse({
        contributionType: "question",
        epistemicRole: "hypothesis",
        body: "Test",
        pageNumber: 100001,
      }).success,
    ).toBe(false);

    expect(
      editContributionSchema.safeParse({
        contributionType: "insight",
        epistemicRole: "interpretation",
        body: "Updated insight",
      }).success,
    ).toBe(true);

    expect(
      softDeleteContributionSchema.safeParse({ reason: "  Off-topic spam " })
        .success,
    ).toBe(true);

    expect(
      toggleUpvoteSchema.safeParse({
        groupId: GROUP_1_ID,
        projectId: PROJECT_1_ID,
        contributionId: PAPER_1_ID,
      }).success,
    ).toBe(true);
    expect(
      toggleUpvoteSchema.safeParse({
        groupId: "",
        projectId: PROJECT_1_ID,
        contributionId: PAPER_1_ID,
      }),
    ).toMatchObject({
      success: true,
      data: {
        groupId: undefined,
        projectId: PROJECT_1_ID,
        contributionId: PAPER_1_ID,
      },
    });
    expect(
      toggleUpvoteSchema.safeParse({
        projectId: "not-a-uuid",
        contributionId: PAPER_1_ID,
      }).success,
    ).toBe(false);

    expect(
      listPaperThreadsQuerySchema.safeParse({ limit: 51 }).success,
    ).toBe(false);
    expect(
      listProjectThreadsQuerySchema.safeParse({ paper: "", type: "" }).success,
    ).toBe(true);
    expect(
      listThreadContributionsQuerySchema.safeParse({
        type: "",
        epistemic: "evidence",
      }).success,
    ).toBe(true);
  });
});

describe("discussions service - PO-03 threads, pagination & contributions", () => {
  it("supports multiple threads per paper, activity events, and DESC keyset pagination", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    const t1 = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      { title: "Thread 1: Leader completeness" },
      db,
    );
    const t2 = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      MEMBER_A_ID,
      GROUP_1_ID,
      { title: "Thread 2: Log compaction" },
      db,
    );
    const t3 = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      MEMBER_B_ID,
      GROUP_1_ID,
      { title: "Thread 3: Cluster membership changes" },
      db,
    );

    expect(t1.createdBy.displayName).toBe("Dr. Ada Lovelace");
    expect(t2.createdBy.displayName).toBe("Alice Turing");
    expect(t3.contributionCount).toBe(0);

    // Activity events recorded for thread_created
    expect(
      state.activity_events.filter((e) => e.event_type === "thread_created"),
    ).toHaveLength(3);

    // Never queried public.users directly
    expect(state.selectCalls.some((c) => c.table === "users")).toBe(false);
    expect(
      state.rpcCalls.some((r) => r.fn === "list_group_peer_profiles"),
    ).toBe(true);

    // DESC keyset pagination across 3 threads with limit=2
    const page1 = await listPaperThreads(
      PROJECT_1_ID,
      PP_1_ID,
      MEMBER_A_ID,
      GROUP_1_ID,
      { limit: 2 },
      db,
    );
    expect(page1.items.map((t) => t.id)).toEqual([t3.id, t2.id]);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await listPaperThreads(
      PROJECT_1_ID,
      PP_1_ID,
      MEMBER_A_ID,
      GROUP_1_ID,
      { limit: 2, cursor: page1.nextCursor! },
      db,
    );
    expect(page2.items.map((t) => t.id)).toEqual([t1.id]);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextCursor).toBeNull();
  });

  it("supports all 7 contribution types, 3 epistemic roles, anchors, O(1) reply hydration, and ASC root pagination", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    const thread = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      { title: "Comprehensive Analysis" },
      db,
    );

    const allSevenTypes = [
      { type: "question", role: "hypothesis" },
      { type: "insight", role: "interpretation" },
      { type: "observation", role: "evidence" },
      { type: "critique", role: "evidence" },
      { type: "limitation", role: "interpretation" },
      { type: "research_gap_candidate", role: "hypothesis" },
      { type: "resource", role: "evidence" },
    ] as const;

    const postedRoots = [];
    for (let i = 0; i < allSevenTypes.length; i += 1) {
      const spec = allSevenTypes[i]!;
      const root = await postContribution(
        PROJECT_1_ID,
        thread.id,
        MEMBER_A_ID,
        GROUP_1_ID,
        {
          contributionType: spec.type,
          epistemicRole: spec.role,
          body: `Root contribution #${i + 1}`,
          pageNumber: i + 1,
          sectionLabel: `Section ${i + 1}`,
          figureOrTableLabel: i % 2 === 0 ? `Fig. ${i + 1}` : null,
          passageQuote: `Quote for #${i + 1}`,
        },
        db,
      );
      postedRoots.push(root);
    }

    // Add 2 replies on root 0 and 1 reply on root 1
    const reply0a = await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_B_ID,
      GROUP_1_ID,
      {
        parentId: postedRoots[0]!.id,
        contributionType: "insight",
        epistemicRole: "interpretation",
        body: "Reply 0a",
      },
      db,
    );
    const reply0b = await postContribution(
      PROJECT_1_ID,
      thread.id,
      OWNER_ID,
      GROUP_1_ID,
      {
        parentId: postedRoots[0]!.id,
        contributionType: "resource",
        epistemicRole: "evidence",
        body: "Reply 0b",
      },
      db,
    );
    await postContribution(
      PROJECT_1_ID,
      thread.id,
      ADMIN_ID,
      GROUP_1_ID,
      {
        parentId: postedRoots[1]!.id,
        contributionType: "critique",
        epistemicRole: "evidence",
        body: "Reply 1a",
      },
      db,
    );

    // Save reply0a privately for OWNER_ID and upvote from OWNER_ID + MEMBER_A_ID
    state.activeAuthUserId = OWNER_ID;
    const ownerCategories = await ensureUserSavedCategories(
      OWNER_ID,
      db as unknown as SavedItemsDbClient,
    );
    const keyIdeaCat = ownerCategories.find((c) => c.name === "Key Idea")!;
    const ownerSaved = await saveItem(
      OWNER_ID,
      {
        projectId: PROJECT_1_ID,
        groupId: GROUP_1_ID,
        sourceContributionId: reply0a.id,
        categoryId: keyIdeaCat.id,
        title: "Follow-up idea",
        summary: "Test adaptive heartbeats",
      },
      db as unknown as SavedItemsDbClient,
    );
    await toggleUpvote(PROJECT_1_ID, reply0a.id, OWNER_ID, GROUP_1_ID, db);
    await toggleUpvote(PROJECT_1_ID, reply0a.id, MEMBER_A_ID, GROUP_1_ID, db);

    // Measure queries for listThreadContributions -> must be O(1) (no N+1)
    const selectCountBefore = state.selectCalls.length;
    const page1 = await listThreadContributions(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      { limit: 4 },
      db,
    );
    const selectCountDuringPage1 = state.selectCalls.length - selectCountBefore;
    // authz (projects + group_members) + thread check + roots + replies + upvotes + viewer saved items = 7 selects max (8 with categories)
    expect(selectCountDuringPage1).toBeLessThanOrEqual(8);

    // ASC ordering on root contributions
    expect(page1.items.map((c) => c.id)).toEqual(
      postedRoots.slice(0, 4).map((c) => c.id),
    );
    expect(page1.hasMore).toBe(true);
    expect(page1.items[0]!.anchor).toEqual({
      pageNumber: 1,
      sectionLabel: "Section 1",
      figureOrTableLabel: "Fig. 1",
      passageQuote: "Quote for #1",
    });
    expect(page1.items[0]!.replies.map((r) => r.id)).toEqual([
      reply0a.id,
      reply0b.id,
    ]);
    // MEMBER_A_ID sees upvoteCount=2 and viewerHasUpvoted=true, but NEVER sees OWNER_ID's private saved item
    expect(page1.items[0]!.replies[0]!.upvoteCount).toBe(2);
    expect(page1.items[0]!.replies[0]!.viewerHasUpvoted).toBe(true);
    expect(page1.items[0]!.replies[0]!.viewerSavedItem).toBeNull();

    // OWNER_ID sees their own private viewerSavedItem hydrated in O(1)
    const ownerPage1 = await listThreadContributions(
      PROJECT_1_ID,
      thread.id,
      OWNER_ID,
      GROUP_1_ID,
      { limit: 4 },
      db,
    );
    expect(ownerPage1.items[0]!.replies[0]!.viewerSavedItem).toMatchObject({
      id: ownerSaved.id,
      categoryId: keyIdeaCat.id,
      categoryName: "Key Idea",
      title: "Follow-up idea",
      summary: "Test adaptive heartbeats",
    });

    const page2 = await listThreadContributions(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      { limit: 4, cursor: page1.nextCursor! },
      db,
    );
    expect(page2.items.map((c) => c.id)).toEqual(
      postedRoots.slice(4).map((c) => c.id),
    );
    expect(page2.hasMore).toBe(false);

    // Filtering by type + epistemic
    const filtered = await listThreadContributions(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      { type: "critique", epistemic: "evidence" },
      db,
    );
    expect(filtered.items).toHaveLength(1);
    expect(filtered.items[0]!.contributionType).toBe("critique");
    expect(filtered.items[0]!.epistemicRole).toBe("evidence");
  });

  it("enforces depth <= 1, rejects cross-thread and deleted parents, and bumps thread updated_at", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    const thread1 = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      { title: "Thread A" },
      db,
    );
    const thread2 = await createThread(
      PROJECT_1_ID,
      PP_2_ID,
      OWNER_ID,
      GROUP_1_ID,
      { title: "Thread B" },
      db,
    );

    const root = await postContribution(
      PROJECT_1_ID,
      thread1.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {
        contributionType: "question",
        epistemicRole: "hypothesis",
        body: "Root question",
      },
      db,
    );

    const reply = await postContribution(
      PROJECT_1_ID,
      thread1.id,
      MEMBER_B_ID,
      GROUP_1_ID,
      {
        parentId: root.id,
        contributionType: "insight",
        epistemicRole: "interpretation",
        body: "Depth 1 reply",
      },
      db,
    );

    // Depth 2 rejected with 400 VALIDATION_ERROR
    await expectAppError(
      postContribution(
        PROJECT_1_ID,
        thread1.id,
        MEMBER_A_ID,
        GROUP_1_ID,
        {
          parentId: reply.id,
          contributionType: "observation",
          epistemicRole: "evidence",
          body: "Attempted depth 2 reply",
        },
        db,
      ),
      "VALIDATION_ERROR",
      400,
      "Replies cannot exceed depth 1",
    );

    // Cross-thread parent rejected with 404 NOT_FOUND
    await expectAppError(
      postContribution(
        PROJECT_1_ID,
        thread2.id,
        MEMBER_A_ID,
        GROUP_1_ID,
        {
          parentId: root.id,
          contributionType: "observation",
          epistemicRole: "evidence",
          body: "Cross-thread reply",
        },
        db,
      ),
      "NOT_FOUND",
      404,
    );

    // Deleted parent rejected with 400 VALIDATION_ERROR
    const deletableRoot = await postContribution(
      PROJECT_1_ID,
      thread1.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {
        contributionType: "observation",
        epistemicRole: "evidence",
        body: "Soon to be deleted",
      },
      db,
    );
    await softDeleteContribution(
      PROJECT_1_ID,
      deletableRoot.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {},
      db,
    );

    await expectAppError(
      postContribution(
        PROJECT_1_ID,
        thread1.id,
        MEMBER_B_ID,
        GROUP_1_ID,
        {
          parentId: deletableRoot.id,
          contributionType: "question",
          epistemicRole: "hypothesis",
          body: "Reply to deleted",
        },
        db,
      ),
      "VALIDATION_ERROR",
      400,
      "Cannot reply to a deleted contribution",
    );

    // thread1 updated_at was bumped after thread2 was created
    const projectThreads = await listProjectThreads(
      PROJECT_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      {},
      db,
    );
    expect(projectThreads.items[0]!.id).toBe(thread1.id);
    expect(projectThreads.items[0]!.paperTitle).toContain("Raft");
    expect(projectThreads.items[0]!.paperYear).toBe(2014);

    // listProjectThreads filter by paper and contribution type
    const filteredByType = await listProjectThreads(
      PROJECT_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      { paper: PP_1_ID, type: "insight" },
      db,
    );
    expect(filteredByType.items.map((t) => t.id)).toEqual([thread1.id]);

    const filteredEmpty = await listProjectThreads(
      PROJECT_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      { type: "limitation" },
      db,
    );
    expect(filteredEmpty.items).toEqual([]);
  });

  it("allows thread creator or admin/owner to resolve/reopen thread and denies peer member", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    const thread = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      MEMBER_A_ID,
      GROUP_1_ID,
      { title: "Resolvable thread" },
      db,
    );

    // Peer member cannot resolve
    await expectAppError(
      updateThread(
        PROJECT_1_ID,
        thread.id,
        MEMBER_B_ID,
        GROUP_1_ID,
        { isResolved: true },
        db,
      ),
      "FORBIDDEN",
      403,
    );

    // Creator can resolve
    const resolved = await updateThread(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      { isResolved: true },
      db,
    );
    expect(resolved.isResolved).toBe(true);

    // Admin can reopen
    const reopened = await updateThread(
      PROJECT_1_ID,
      thread.id,
      ADMIN_ID,
      GROUP_1_ID,
      { isResolved: false },
      db,
    );
    expect(reopened.isResolved).toBe(false);
  });

  it("enforces thread title edit lock window (15m), peer reply lock, and creator-only authorization", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    const thread = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      MEMBER_A_ID,
      GROUP_1_ID,
      { title: "Original Thread Title" },
      db,
    );
    const createdMs = Date.parse(thread.createdAt);

    // (a) Creator can edit within 15 minutes with no peer replies
    const withinWindowNow = new Date(createdMs + 5 * 60 * 1000);
    const edited = await updateThread(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      { title: "Refined Thread Title" },
      db,
      { now: withinWindowNow },
    );
    expect(edited.title).toBe("Refined Thread Title");
    expect(edited.hasPeerContribution).toBe(false);

    // Creator can still edit within 15 minutes even after posting their own note
    await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {
        contributionType: "question",
        epistemicRole: "hypothesis",
        body: "Opening question from the thread creator",
      },
      db,
    );

    const editedWithSelfNote = await updateThread(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      { title: "Refined Title With Self Note" },
      db,
      { now: new Date(createdMs + THREAD_EDIT_WINDOW_MS) },
    );
    expect(editedWithSelfNote.title).toBe("Refined Title With Self Note");
    expect(editedWithSelfNote.hasPeerContribution).toBe(false);

    // (d) Non-creators are always blocked — peer member, group admin, group owner, and outsider
    await expectAppError(
      updateThread(
        PROJECT_1_ID,
        thread.id,
        MEMBER_B_ID,
        GROUP_1_ID,
        { title: "Peer Hijack" },
        db,
        { now: withinWindowNow },
      ),
      "FORBIDDEN",
      403,
      "Only the thread creator can edit this thread",
    );

    await expectAppError(
      updateThread(
        PROJECT_1_ID,
        thread.id,
        ADMIN_ID,
        GROUP_1_ID,
        { title: "Admin Override Attempt" },
        db,
        { now: withinWindowNow },
      ),
      "FORBIDDEN",
      403,
      "Only the thread creator can edit this thread",
    );

    await expectAppError(
      updateThread(
        PROJECT_1_ID,
        thread.id,
        OWNER_ID,
        GROUP_1_ID,
        { title: "Owner Override Attempt" },
        db,
        { now: withinWindowNow },
      ),
      "FORBIDDEN",
      403,
      "Only the thread creator can edit this thread",
    );

    await expectAppError(
      updateThread(
        PROJECT_1_ID,
        thread.id,
        OUTSIDER_ID,
        GROUP_1_ID,
        { title: "Outsider Attempt" },
        db,
        { now: withinWindowNow },
      ),
      "NOT_FOUND",
      404,
    );

    // (b) Creator is blocked once more than 15 minutes have elapsed
    const afterWindowNow = new Date(createdMs + THREAD_EDIT_WINDOW_MS + 1);
    await expectAppError(
      updateThread(
        PROJECT_1_ID,
        thread.id,
        MEMBER_A_ID,
        GROUP_1_ID,
        { title: "Late Edit Attempt" },
        db,
        { now: afterWindowNow },
      ),
      "CONFLICT",
      409,
      "15-minute edit window has expired",
    );

    // (c) Creator is blocked once another member posts a contribution (even within 15 minutes)
    await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_B_ID,
      GROUP_1_ID,
      {
        contributionType: "observation",
        epistemicRole: "evidence",
        body: "Peer observation on Table 2",
      },
      db,
    );

    const listedAfterPeer = await listPaperThreads(
      PROJECT_1_ID,
      PP_1_ID,
      MEMBER_A_ID,
      GROUP_1_ID,
      {},
      db,
    );
    expect(listedAfterPeer.items[0]?.hasPeerContribution).toBe(true);

    await expectAppError(
      updateThread(
        PROJECT_1_ID,
        thread.id,
        MEMBER_A_ID,
        GROUP_1_ID,
        { title: "Edit After Peer Reply" },
        db,
        { now: withinWindowNow },
      ),
      "CONFLICT",
      409,
      "another member has already posted a contribution",
    );
  });
});

describe("discussions service - PO-08 moderation, edit, soft-delete, audit_logs", () => {
  it("enforces strictly author-only edits and marks isEdited + editedAt", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    const thread = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      { title: "Moderation Thread" },
      db,
    );

    const contrib = await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {
        contributionType: "observation",
        epistemicRole: "evidence",
        body: "Initial body",
      },
      db,
    );

    // Peer member rejected 403
    await expectAppError(
      editContribution(
        PROJECT_1_ID,
        contrib.id,
        MEMBER_B_ID,
        GROUP_1_ID,
        {
          contributionType: "observation",
          epistemicRole: "evidence",
          body: "Tampered by peer",
        },
        db,
      ),
      "FORBIDDEN",
      403,
    );

    // Even Group Admin/Owner cannot edit someone else's contribution (PO-08)
    await expectAppError(
      editContribution(
        PROJECT_1_ID,
        contrib.id,
        OWNER_ID,
        GROUP_1_ID,
        {
          contributionType: "observation",
          epistemicRole: "evidence",
          body: "Tampered by owner",
        },
        db,
      ),
      "FORBIDDEN",
      403,
    );

    // Author edit succeeds and sets isEdited + editedAt
    const edited = await editContribution(
      PROJECT_1_ID,
      contrib.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {
        contributionType: "critique",
        epistemicRole: "interpretation",
        body: "Refined critique",
        pageNumber: 4,
      },
      db,
    );
    expect(edited.isEdited).toBe(true);
    expect(edited.editedAt).not.toBeNull();
    expect(edited.body).toBe("Refined critique");
    expect(edited.contributionType).toBe("critique");
    expect(edited.anchor.pageNumber).toBe(4);

    // Soft-delete then reject editing with 409 CONFLICT
    await softDeleteContribution(
      PROJECT_1_ID,
      contrib.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {},
      db,
    );

    await expectAppError(
      editContribution(
        PROJECT_1_ID,
        contrib.id,
        MEMBER_A_ID,
        GROUP_1_ID,
        {
          contributionType: "critique",
          epistemicRole: "interpretation",
          body: "Edit after delete",
        },
        db,
      ),
      "CONFLICT",
      409,
    );
  });

  it("handles author soft-delete without audit log, admin moderation with audit_logs, tombstones, and preserves replies", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    const thread = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      { title: "Soft Delete Thread" },
      db,
    );

    const root = await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {
        contributionType: "question",
        epistemicRole: "hypothesis",
        body: "Sensitive draft content",
        pageNumber: 3,
        sectionLabel: "Intro",
        figureOrTableLabel: "Table 1",
        passageQuote: "Sensitive quote",
      },
      db,
    );

    const reply = await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_B_ID,
      GROUP_1_ID,
      {
        parentId: root.id,
        contributionType: "insight",
        epistemicRole: "interpretation",
        body: "Helpful reply that should stay visible",
      },
      db,
    );

    const selfDeleted = await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {
        contributionType: "resource",
        epistemicRole: "evidence",
        body: "Self deleted item",
      },
      db,
    );

    // Peer member cannot delete another member's contribution
    await expectAppError(
      softDeleteContribution(
        PROJECT_1_ID,
        root.id,
        MEMBER_B_ID,
        GROUP_1_ID,
        {},
        db,
      ),
      "FORBIDDEN",
      403,
    );

    // Author self-delete sets deleted_at without creating moderation audit log
    const selfRes = await softDeleteContribution(
      PROJECT_1_ID,
      selfDeleted.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {},
      db,
    );
    expect(selfRes.isDeleted).toBe(true);
    expect(selfRes.body).toBe("");
    expect(state.audit_logs).toHaveLength(0);

    // Admin moderates root contribution -> writes audit_logs
    const modRes = await softDeleteContribution(
      PROJECT_1_ID,
      root.id,
      ADMIN_ID,
      GROUP_1_ID,
      { reason: "Contains unverified private notes" },
      db,
    );
    expect(modRes.isDeleted).toBe(true);
    expect(modRes.deletedAt).not.toBeNull();
    expect(modRes.body).toBe("");
    expect(modRes.anchor).toEqual({
      pageNumber: null,
      sectionLabel: null,
      figureOrTableLabel: null,
      passageQuote: null,
    });

    // Never calls hard .delete() on contributions
    expect(
      state.deleteCalls.some((d) => d.table === "contributions"),
    ).toBe(false);

    // Audit log recorded accurately
    expect(state.audit_logs).toHaveLength(1);
    expect(state.audit_logs[0]).toMatchObject({
      group_id: GROUP_1_ID,
      actor_user_id: ADMIN_ID,
      target_user_id: MEMBER_A_ID,
      action: "contribution_moderated_deleted",
      details: {
        project_id: PROJECT_1_ID,
        thread_id: thread.id,
        contribution_id: root.id,
        reason: "Contains unverified private notes",
      },
    });

    // Already deleted -> 409 CONFLICT
    await expectAppError(
      softDeleteContribution(
        PROJECT_1_ID,
        root.id,
        OWNER_ID,
        GROUP_1_ID,
        {},
        db,
      ),
      "CONFLICT",
      409,
    );

    // Listing thread shows tombstone with redacted body/anchor and replies intact
    const list = await listThreadContributions(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {},
      db,
    );
    const tombstone = list.items.find((c) => c.id === root.id)!;
    expect(tombstone.isDeleted).toBe(true);
    expect(tombstone.body).toBe("");
    expect(tombstone.anchor).toEqual({
      pageNumber: null,
      sectionLabel: null,
      figureOrTableLabel: null,
      passageQuote: null,
    });
    expect(tombstone.replies).toHaveLength(1);
    expect(tombstone.replies[0]!.id).toBe(reply.id);
    expect(tombstone.replies[0]!.body).toBe(
      "Helpful reply that should stay visible",
    );
  });
});

describe("discussions service - comment upvotes toggle, uniqueness & authorization", () => {
  it("toggles upvote ON/OFF accurately, aggregates multi-user counts, and hydrates viewerHasUpvoted", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    const thread = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      { title: "Consensus Bottlenecks" },
      db,
    );

    const root = await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {
        contributionType: "research_gap_candidate",
        epistemicRole: "hypothesis",
        body: "Leader election stalls under asymmetric links",
        pageNumber: 12,
      },
      db,
    );

    const reply = await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_B_ID,
      GROUP_1_ID,
      {
        parentId: root.id,
        contributionType: "insight",
        epistemicRole: "interpretation",
        body: "Pre-vote extension prevents disruptive terms",
      },
      db,
    );

    // Initially 0 upvotes
    expect(root.upvoteCount).toBe(0);
    expect(root.viewerHasUpvoted).toBe(false);

    // Toggle ON -> { upvoted: true, upvoteCount: 1 }
    const firstOn = await toggleUpvote(
      PROJECT_1_ID,
      root.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      db,
    );
    expect(firstOn).toMatchObject({
      upvoted: true,
      upvoteCount: 1,
      contributionId: root.id,
      groupId: GROUP_1_ID,
      projectId: PROJECT_1_ID,
      projectPaperId: PP_1_ID,
      threadId: thread.id,
    });

    // Toggle OFF -> { upvoted: false, upvoteCount: 0 }
    const firstOff = await toggleUpvote(
      PROJECT_1_ID,
      root.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      db,
    );
    expect(firstOff).toMatchObject({
      upvoted: false,
      upvoteCount: 0,
      contributionId: root.id,
    });

    // Multi-user upvotes on root (MEMBER_A + MEMBER_B + OWNER) and reply (MEMBER_B)
    await toggleUpvote(PROJECT_1_ID, root.id, MEMBER_A_ID, GROUP_1_ID, db);
    await toggleUpvote(PROJECT_1_ID, root.id, MEMBER_B_ID, GROUP_1_ID, db);
    const thirdOn = await toggleUpvote(
      PROJECT_1_ID,
      root.id,
      OWNER_ID,
      GROUP_1_ID,
      db,
    );
    expect(thirdOn).toMatchObject({ upvoted: true, upvoteCount: 3 });

    const replyOn = await toggleUpvote(
      PROJECT_1_ID,
      reply.id,
      MEMBER_B_ID,
      GROUP_1_ID,
      db,
    );
    expect(replyOn).toMatchObject({ upvoted: true, upvoteCount: 1 });

    // Hydration for MEMBER_B (upvoted both root and reply)
    const listAsB = await listThreadContributions(
      PROJECT_1_ID,
      thread.id,
      MEMBER_B_ID,
      GROUP_1_ID,
      {},
      db,
    );
    expect(listAsB.items[0]!.upvoteCount).toBe(3);
    expect(listAsB.items[0]!.viewerHasUpvoted).toBe(true);
    expect(listAsB.items[0]!.replies[0]!.upvoteCount).toBe(1);
    expect(listAsB.items[0]!.replies[0]!.viewerHasUpvoted).toBe(true);

    // Hydration for ADMIN_ID (upvoted neither)
    const listAsAdmin = await listThreadContributions(
      PROJECT_1_ID,
      thread.id,
      ADMIN_ID,
      GROUP_1_ID,
      {},
      db,
    );
    expect(listAsAdmin.items[0]!.upvoteCount).toBe(3);
    expect(listAsAdmin.items[0]!.viewerHasUpvoted).toBe(false);
    expect(listAsAdmin.items[0]!.replies[0]!.upvoteCount).toBe(1);
    expect(listAsAdmin.items[0]!.replies[0]!.viewerHasUpvoted).toBe(false);

    // One user removes their upvote -> count decrements from 3 to 2
    const ownerOff = await toggleUpvote(
      PROJECT_1_ID,
      root.id,
      OWNER_ID,
      GROUP_1_ID,
      db,
    );
    expect(ownerOff).toMatchObject({ upvoted: false, upvoteCount: 2 });
  });

  it("recovers gracefully from concurrent duplicate insert (23505) without crashing or duplicating", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    const thread = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      { title: "Concurrency Thread" },
      db,
    );
    const contrib = await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {
        contributionType: "observation",
        epistemicRole: "evidence",
        body: "Concurrent upvote target",
      },
      db,
    );

    // Simulate a race where the initial lookup saw no row, another request inserted
    // the upvote right before our insert, and Postgres returned 23505.
    state.onBeforeInsert = (table, item) => {
      if (
        table === "contribution_upvotes" &&
        item.user_id === MEMBER_B_ID &&
        item.contribution_id === contrib.id
      ) {
        state.contribution_upvotes.push({
          id: globalThis.crypto.randomUUID(),
          contribution_id: contrib.id,
          user_id: MEMBER_B_ID,
          created_at: new Date().toISOString(),
        });
        state.onBeforeInsert = undefined;
        return {
          code: "23505",
          message:
            'duplicate key value violates unique constraint "uq_contribution_upvotes_user_contribution"',
        };
      }
      return null;
    };

    const recovered = await toggleUpvote(
      PROJECT_1_ID,
      contrib.id,
      MEMBER_B_ID,
      GROUP_1_ID,
      db,
    );
    expect(recovered).toMatchObject({
      upvoted: true,
      upvoteCount: 1,
      contributionId: contrib.id,
    });
    expect(
      state.contribution_upvotes.filter(
        (u) => u.contribution_id === contrib.id && u.user_id === MEMBER_B_ID,
      ),
    ).toHaveLength(1);
  });

  it("rejects upvotes from non-members, removed members, cross-project attempts, and on soft-deleted comments", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    const thread = await createThread(
      PROJECT_1_ID,
      PP_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      { title: "Authz Upvote Thread" },
      db,
    );
    const contrib = await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {
        contributionType: "question",
        epistemicRole: "hypothesis",
        body: "Active comment",
      },
      db,
    );
    const deletedContrib = await postContribution(
      PROJECT_1_ID,
      thread.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {
        contributionType: "observation",
        epistemicRole: "evidence",
        body: "Will be soft-deleted",
      },
      db,
    );
    await softDeleteContribution(
      PROJECT_1_ID,
      deletedContrib.id,
      MEMBER_A_ID,
      GROUP_1_ID,
      {},
      db,
    );

    // Non-member rejected with 404 NOT_FOUND
    await expectAppError(
      toggleUpvote(PROJECT_1_ID, contrib.id, OUTSIDER_ID, GROUP_1_ID, db),
      "NOT_FOUND",
      404,
    );

    // Mismatched groupId rejected with 404 NOT_FOUND
    await expectAppError(
      toggleUpvote(PROJECT_1_ID, contrib.id, MEMBER_A_ID, GROUP_2_ID, db),
      "NOT_FOUND",
      404,
    );

    // Soft-deleted contribution rejected with 409 CONFLICT
    await expectAppError(
      toggleUpvote(
        PROJECT_1_ID,
        deletedContrib.id,
        MEMBER_B_ID,
        GROUP_1_ID,
        db,
      ),
      "CONFLICT",
      409,
      "Deleted contributions cannot be upvoted",
    );

    // Removed member immediately loses upvote permission
    state.group_members = state.group_members.filter(
      (gm) => !(gm.group_id === GROUP_1_ID && gm.user_id === MEMBER_B_ID),
    );
    await expectAppError(
      toggleUpvote(PROJECT_1_ID, contrib.id, MEMBER_B_ID, GROUP_1_ID, db),
      "NOT_FOUND",
      404,
    );
  });
});

describe("discussions service - security, IDOR 404s, and peer profile privacy", () => {
  it("returns uniform 404 NOT_FOUND on cross-group, cross-project, and non-member access", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    const otherThread = await createThread(
      PROJECT_2_ID,
      PP_OTHER_PROJECT_ID,
      OUTSIDER_ID,
      GROUP_2_ID,
      { title: "Outsider thread" },
      db,
    );
    const otherContrib = await postContribution(
      PROJECT_2_ID,
      otherThread.id,
      OUTSIDER_ID,
      GROUP_2_ID,
      {
        contributionType: "question",
        epistemicRole: "hypothesis",
        body: "Outsider secret question",
      },
      db,
    );

    // Group 1 owner accessing Group 2 project -> 404
    await expectAppError(
      listProjectThreads(PROJECT_2_ID, OWNER_ID, GROUP_2_ID, {}, db),
      "NOT_FOUND",
      404,
    );

    // Mismatched expectedGroupId -> 404
    await expectAppError(
      listPaperThreads(PROJECT_1_ID, PP_1_ID, OWNER_ID, GROUP_2_ID, {}, db),
      "NOT_FOUND",
      404,
    );

    // Cross-project projectPaperId in Project 1 -> 404
    await expectAppError(
      createThread(
        PROJECT_1_ID,
        PP_OTHER_PROJECT_ID,
        OWNER_ID,
        GROUP_1_ID,
        { title: "IDOR attempt" },
        db,
      ),
      "NOT_FOUND",
      404,
    );

    // Cross-project threadId in Project 1 -> 404
    await expectAppError(
      listThreadContributions(
        PROJECT_1_ID,
        otherThread.id,
        OWNER_ID,
        GROUP_1_ID,
        {},
        db,
      ),
      "NOT_FOUND",
      404,
    );

    // Cross-project contributionId in Project 1 -> 404
    await expectAppError(
      toggleUpvote(PROJECT_1_ID, otherContrib.id, OWNER_ID, GROUP_1_ID, db),
      "NOT_FOUND",
      404,
    );
    await expectAppError(
      editContribution(
        PROJECT_1_ID,
        otherContrib.id,
        OWNER_ID,
        GROUP_1_ID,
        {
          contributionType: "insight",
          epistemicRole: "interpretation",
          body: "Should fail",
        },
        db,
      ),
      "NOT_FOUND",
      404,
    );
    await expectAppError(
      softDeleteContribution(
        PROJECT_1_ID,
        otherContrib.id,
        OWNER_ID,
        GROUP_1_ID,
        {},
        db,
      ),
      "NOT_FOUND",
      404,
    );
  });

  it("falls back to 'Former member' for departed users without querying public.users or exposing emails", async () => {
    const state = createInitialState();
    const db = createStatefulMockClient(state);

    // Seed a thread & contribution authored by FORMER_MEMBER_ID (not in group_members)
    const threadId = globalThis.crypto.randomUUID();
    const contribId = globalThis.crypto.randomUUID();
    const ts = "2026-12-05T11:00:00.000Z";
    state.discussion_threads.push({
      id: threadId,
      project_id: PROJECT_1_ID,
      project_paper_id: PP_1_ID,
      created_by_user_id: FORMER_MEMBER_ID,
      title: "Historical thread",
      is_resolved: false,
      created_at: ts,
      updated_at: ts,
    });
    state.contributions.push({
      id: contribId,
      thread_id: threadId,
      parent_id: null,
      author_id: FORMER_MEMBER_ID,
      contribution_type: "observation",
      epistemic_role: "evidence",
      body: "Legacy observation",
      page_number: null,
      section_label: null,
      figure_or_table_label: null,
      passage_quote: null,
      is_edited: false,
      edited_at: null,
      deleted_at: null,
      created_at: ts,
    });

    const threads = await listPaperThreads(
      PROJECT_1_ID,
      PP_1_ID,
      OWNER_ID,
      GROUP_1_ID,
      {},
      db,
    );
    expect(threads.items[0]!.createdBy).toEqual({
      id: FORMER_MEMBER_ID,
      displayName: "Former member",
      avatarUrl: null,
    });

    const contribs = await listThreadContributions(
      PROJECT_1_ID,
      threadId,
      OWNER_ID,
      GROUP_1_ID,
      {},
      db,
    );
    expect(contribs.items[0]!.author).toEqual({
      id: FORMER_MEMBER_ID,
      displayName: "Former member",
      avatarUrl: null,
    });

    expect(state.selectCalls.some((c) => c.table === "users")).toBe(false);
    expect(JSON.stringify(contribs)).not.toContain("@");
  });
});
