import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import {
  listThreadContributions,
  softDeleteContribution,
  type DiscussionsDbClient,
} from "@/modules/discussions/service";
import {
  createCategorySchema,
  listMySavedItemsQuerySchema,
  listProjectSavedItemsQuerySchema,
  removeSavedItemSchema,
  SAVED_ITEM_SUMMARY_MAX_LENGTH,
  saveItemSchema,
  updateSavedItemSchema,
} from "@/modules/saved-items/schemas";
import {
  countProjectSavedItems,
  createCategory,
  ensureUserSavedCategories,
  fetchViewerSavedItemsByContributionIds,
  listMySavedItems,
  listProjectSavedItems,
  listSavedItemFilterOptions,
  listUserSavedCategories,
  removeSavedItem,
  saveItem,
  updateSavedItem,
  type SavedItemsDbClient,
} from "@/modules/saved-items/service";
import { STARTER_SAVED_CATEGORY_NAMES } from "@/modules/saved-items/types";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const USER_A_ID = "33333333-3333-4333-8333-333333333333";
const USER_B_ID = "44444444-4444-4444-8444-444444444444";
const OUTSIDER_ID = "66666666-6666-4666-8666-666666666666";

const GROUP_1_ID = "aaaa1111-1111-4111-8111-111111111111";
const GROUP_2_ID = "bbbb2222-2222-4222-8222-222222222222";

const PROJECT_1_ID = "cccc1111-1111-4111-8111-111111111111";
const PROJECT_2_ID = "dddd2222-2222-4222-8222-222222222222";

const PAPER_1_ID = "eeee1111-1111-4111-8111-111111111111";
const PAPER_2_ID = "eeee2222-2222-4222-8222-222222222222";

const PP_1_ID = "ffff1111-1111-4111-8111-111111111111";
const PP_2_ID = "ffff2222-2222-4222-8222-222222222222";

const THREAD_1_ID = "77771111-1111-4111-8111-111111111111";
const THREAD_2_ID = "77772222-2222-4222-8222-222222222222";

const CONTRIB_1_ID = "88881111-1111-4111-8111-111111111111";
const CONTRIB_2_ID = "88882222-2222-4222-8222-222222222222";
const CONTRIB_3_ID = "88883333-3333-4333-8333-333333333333";
const CONTRIB_P2_ID = "88884444-4444-4444-8444-444444444444";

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
  | "audit_logs";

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
  audit_logs: Record<string, unknown>[];
  onBeforeInsert?: (
    table: TableName,
    item: Record<string, unknown>,
  ) => { code: string; message: string } | null;
}

type FilterPredicate = (row: Record<string, unknown>) => boolean;

function createInitialState(): MockDbState {
  const ts = "2026-12-06T08:00:00.000Z";
  return {
    users: [
      { id: OWNER_ID, display_name: "Dr. Ada Lovelace", avatar_url: null },
      { id: ADMIN_ID, display_name: "Grace Hopper", avatar_url: null },
      { id: USER_A_ID, display_name: "Alice Turing", avatar_url: null },
      { id: USER_B_ID, display_name: "Bob Dijkstra", avatar_url: null },
      { id: OUTSIDER_ID, display_name: "Eve Outsider", avatar_url: null },
    ],
    groups: [
      { id: GROUP_1_ID, name: "Systems Lab", owner_id: OWNER_ID },
      { id: GROUP_2_ID, name: "Theory Lab", owner_id: OUTSIDER_ID },
    ],
    group_members: [
      { id: "m-1", group_id: GROUP_1_ID, user_id: OWNER_ID, role: "owner", joined_at: ts },
      { id: "m-2", group_id: GROUP_1_ID, user_id: ADMIN_ID, role: "admin", joined_at: ts },
      { id: "m-3", group_id: GROUP_1_ID, user_id: USER_A_ID, role: "member", joined_at: ts },
      { id: "m-4", group_id: GROUP_1_ID, user_id: USER_B_ID, role: "member", joined_at: ts },
      // USER_A also belongs to GROUP_2 so global /saved spans multiple groups/projects
      { id: "m-5", group_id: GROUP_2_ID, user_id: OUTSIDER_ID, role: "owner", joined_at: ts },
      { id: "m-6", group_id: GROUP_2_ID, user_id: USER_A_ID, role: "member", joined_at: ts },
    ],
    projects: [
      {
        id: PROJECT_1_ID,
        group_id: GROUP_1_ID,
        created_by_user_id: OWNER_ID,
        title: "Distributed Consensus",
        status: "literature_review",
        created_at: ts,
        updated_at: ts,
      },
      {
        id: PROJECT_2_ID,
        group_id: GROUP_2_ID,
        created_by_user_id: OUTSIDER_ID,
        title: "Zero-Knowledge Proofs",
        status: "exploring",
        created_at: ts,
        updated_at: ts,
      },
    ],
    papers: [
      { id: PAPER_1_ID, title: "In Search of an Understandable Consensus Algorithm (Raft)", year: 2014 },
      { id: PAPER_2_ID, title: "Succinct Non-Interactive Zero Knowledge for a von Neumann Architecture", year: 2014 },
    ],
    project_papers: [
      { id: PP_1_ID, project_id: PROJECT_1_ID, paper_id: PAPER_1_ID, added_by_user_id: OWNER_ID, created_at: ts, updated_at: ts },
      { id: PP_2_ID, project_id: PROJECT_2_ID, paper_id: PAPER_2_ID, added_by_user_id: OUTSIDER_ID, created_at: ts, updated_at: ts },
    ],
    discussion_threads: [
      {
        id: THREAD_1_ID,
        project_id: PROJECT_1_ID,
        project_paper_id: PP_1_ID,
        created_by_user_id: OWNER_ID,
        title: "Leader Election Safety",
        is_resolved: false,
        created_at: ts,
        updated_at: ts,
      },
      {
        id: THREAD_2_ID,
        project_id: PROJECT_2_ID,
        project_paper_id: PP_2_ID,
        created_by_user_id: OUTSIDER_ID,
        title: "Arithmetic Circuit Overhead",
        is_resolved: false,
        created_at: ts,
        updated_at: ts,
      },
    ],
    contributions: [
      {
        id: CONTRIB_1_ID,
        thread_id: THREAD_1_ID,
        parent_id: null,
        author_id: USER_B_ID,
        contribution_type: "research_gap_candidate",
        epistemic_role: "hypothesis",
        body: "Asymmetric partitions trigger repeated split votes under static timeouts.",
        page_number: 12,
        section_label: "6.3",
        figure_or_table_label: "Fig. 9",
        passage_quote: "Election timeouts are fixed across peers.",
        is_edited: false,
        edited_at: null,
        deleted_at: null,
        created_at: "2026-12-06T08:01:00.000Z",
      },
      {
        id: CONTRIB_2_ID,
        thread_id: THREAD_1_ID,
        parent_id: null,
        author_id: OWNER_ID,
        contribution_type: "insight",
        epistemic_role: "interpretation",
        body: "Pre-vote prevents partitioned followers from incrementing cluster term.",
        page_number: 14,
        section_label: "7.1",
        figure_or_table_label: null,
        passage_quote: null,
        is_edited: false,
        edited_at: null,
        deleted_at: null,
        created_at: "2026-12-06T08:02:00.000Z",
      },
      {
        id: CONTRIB_3_ID,
        thread_id: THREAD_1_ID,
        parent_id: null,
        author_id: ADMIN_ID,
        contribution_type: "observation",
        epistemic_role: "evidence",
        body: "Benchmark uses 5-node LAN cluster without WAN jitter.",
        page_number: 15,
        section_label: "8.2",
        figure_or_table_label: "Table 2",
        passage_quote: null,
        is_edited: false,
        edited_at: null,
        deleted_at: null,
        created_at: "2026-12-06T08:03:00.000Z",
      },
      {
        id: CONTRIB_P2_ID,
        thread_id: THREAD_2_ID,
        parent_id: null,
        author_id: OUTSIDER_ID,
        contribution_type: "critique",
        epistemic_role: "evidence",
        body: "Prover memory footprint grows superlinearly past 2^20 gates.",
        page_number: 9,
        section_label: "4.1",
        figure_or_table_label: "Table 1",
        passage_quote: null,
        is_edited: false,
        edited_at: null,
        deleted_at: null,
        created_at: "2026-12-06T08:04:00.000Z",
      },
    ],
    contribution_upvotes: [],
    user_saved_categories: [],
    promoted_candidates: [],
    audit_logs: [],
  };
}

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

/**
 * Stateful mock Supabase client bound to an authenticated viewer `authUserId`.
 * Enforces the unique constraints defined in the migration (`user_saved_categories`,
 * `promoted_candidates`, `contribution_upvotes`) while letting service-level
 * filters prove they never rely solely on RLS.
 */
function createClientAs(
  state: MockDbState,
  authUserId: string,
): SavedItemsDbClient {
  let seq = 0;
  const nextIso = () => {
    seq += 1;
    return new Date(Date.UTC(2026, 11, 6, 10, 0, seq)).toISOString();
  };

  function makeQueryBuilder(table: TableName) {
    let op: "select" | "insert" | "update" | "delete" = "select";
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
            const injected = state.onBeforeInsert(table, item);
            if (injected) {
              return { data: null, error: injected };
            }
          }

          const ts = nextIso();
          const record: Record<string, unknown> = {
            id: item.id ?? globalThis.crypto.randomUUID(),
            created_at: item.created_at ?? ts,
            updated_at: item.updated_at ?? ts,
            ...item,
          };

          if (table === "user_saved_categories") {
            const normalized = String(record.name ?? "").trim();
            record.name = normalized;
            const duplicate = state.user_saved_categories.find(
              (c) =>
                c.user_id === record.user_id &&
                String(c.name ?? "").toLowerCase() === normalized.toLowerCase(),
            );
            if (duplicate) {
              return {
                data: null,
                error: {
                  code: "23505",
                  message:
                    'duplicate key value violates unique constraint "idx_user_saved_categories_user_name_lower"',
                },
              };
            }
          }

          if (table === "promoted_candidates") {
            const duplicate = state.promoted_candidates.find(
              (r) =>
                r.user_id === record.user_id &&
                r.source_contribution_id === record.source_contribution_id,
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
          Object.assign(row, patch, {
            updated_at:
              typeof patch.updated_at === "string"
                ? patch.updated_at
                : nextIso(),
          });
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
      let rows = tableRows
        .map((r) => ({ ...r }))
        .filter((row) => predicates.every((fn) => fn(row)));

      if (orders.length > 0) {
        rows.sort((a, b) => {
          for (const ord of orders) {
            const av = a[ord.col];
            const bv = b[ord.col];
            if (typeof av === "number" && typeof bv === "number") {
              if (av !== bv) {
                return ord.ascending ? av - bv : bv - av;
              }
            } else {
              const as = String(av ?? "");
              const bs = String(bv ?? "");
              if (as !== bs) {
                return ord.ascending
                  ? as.localeCompare(bs)
                  : bs.localeCompare(as);
              }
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
        void cols;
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
              count?: number | null;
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
      if (fn === "ensure_default_saved_categories") {
        const existing = state.user_saved_categories.filter(
          (c) => c.user_id === authUserId,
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
              user_id: authUserId,
              name: starter.name,
              is_default: true,
              sort_order: starter.sort_order,
              created_at: ts,
              updated_at: ts,
            });
          }
        }
        const own = state.user_saved_categories
          .filter((c) => c.user_id === authUserId)
          .map((c) => ({ ...c }));
        return { data: own, error: null };
      }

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
          };
        });
        return { data: rows, error: null };
      }

      return { data: null, error: { message: `Unknown RPC ${fn}` } };
    },
  } as unknown as SavedItemsDbClient;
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

describe("saved-items module schemas", () => {
  it("validates category, save, update, remove, and query schemas", () => {
    const catOk = createCategorySchema.safeParse({ name: "  Baseline Check  " });
    expect(catOk.success).toBe(true);
    if (catOk.success) {
      expect(catOk.data.name).toBe("Baseline Check");
    }
    expect(createCategorySchema.safeParse({ name: "   " }).success).toBe(false);
    expect(
      createCategorySchema.safeParse({ name: "a".repeat(81) }).success,
    ).toBe(false);
    expect(createCategorySchema.safeParse({ name: "bad\0name" }).success).toBe(
      false,
    );

    const saveOk = saveItemSchema.safeParse({
      projectId: PROJECT_1_ID,
      sourceContributionId: CONTRIB_1_ID,
      categoryId: PAPER_1_ID,
      title: "  Asymmetric split votes  ",
      summary: "  Evaluate randomized timeouts under link asymmetry.  ",
      groupId: "",
    });
    expect(saveOk.success).toBe(true);
    if (saveOk.success) {
      expect(saveOk.data.title).toBe("Asymmetric split votes");
      expect(saveOk.data.summary).toBe(
        "Evaluate randomized timeouts under link asymmetry.",
      );
      expect(saveOk.data.groupId).toBeUndefined();
    }
    expect(SAVED_ITEM_SUMMARY_MAX_LENGTH).toBe(8000);
    expect(
      saveItemSchema.safeParse({
        projectId: PROJECT_1_ID,
        sourceContributionId: CONTRIB_1_ID,
        categoryId: PAPER_1_ID,
        title: "Valid long LaTeX summary",
        summary: "a".repeat(SAVED_ITEM_SUMMARY_MAX_LENGTH),
      }).success,
    ).toBe(true);
    expect(
      saveItemSchema.safeParse({
        projectId: PROJECT_1_ID,
        sourceContributionId: CONTRIB_1_ID,
        categoryId: PAPER_1_ID,
        title: "Valid",
        summary: "a".repeat(SAVED_ITEM_SUMMARY_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      updateSavedItemSchema.safeParse({
        savedItemId: CONTRIB_1_ID,
        categoryId: PAPER_1_ID,
        title: "Updated",
        summary: "a".repeat(SAVED_ITEM_SUMMARY_MAX_LENGTH),
      }).success,
    ).toBe(true);
    expect(
      updateSavedItemSchema.safeParse({
        savedItemId: CONTRIB_1_ID,
        categoryId: PAPER_1_ID,
        title: "Updated",
        summary: "a".repeat(SAVED_ITEM_SUMMARY_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(
      removeSavedItemSchema.safeParse({ savedItemId: "not-a-uuid" }).success,
    ).toBe(false);
    expect(
      listProjectSavedItemsQuerySchema.safeParse({ categoryId: "", limit: 10 })
        .success,
    ).toBe(true);
    expect(
      listMySavedItemsQuerySchema.safeParse({
        categoryId: "",
        projectId: PROJECT_1_ID,
        limit: 20,
      }).success,
    ).toBe(true);
  });
});

describe("saved-items service - starter defaults & custom category creation", () => {
  it("auto-ensures starter defaults, creates trimmed custom categories, rejects case-insensitive duplicates, and isolates per user", async () => {
    const state = createInitialState();
    const dbA = createClientAs(state, USER_A_ID);
    const dbB = createClientAs(state, USER_B_ID);

    // Starter defaults auto-ensured in deterministic order
    const startersA = await listUserSavedCategories(USER_A_ID, dbA);
    expect(startersA.map((c) => c.name)).toEqual([
      ...STARTER_SAVED_CATEGORY_NAMES,
    ]);
    expect(startersA.every((c) => c.isDefault)).toBe(true);
    expect(startersA.map((c) => c.sortOrder)).toEqual([10, 20, 30]);

    // Custom category creation with trimming
    const customA = await createCategory(
      USER_A_ID,
      { name: "  Baseline Comparison  " },
      dbA,
    );
    expect(customA.name).toBe("Baseline Comparison");
    expect(customA.isDefault).toBe(false);
    expect(customA.sortOrder).toBe(100);

    // Validation bounds: blank, >80 chars, NUL byte
    await expectAppError(
      createCategory(USER_A_ID, { name: "   " }, dbA),
      "VALIDATION_ERROR",
      400,
    );
    await expectAppError(
      createCategory(USER_A_ID, { name: "x".repeat(81) }, dbA),
      "VALIDATION_ERROR",
      400,
    );
    await expectAppError(
      createCategory(USER_A_ID, { name: "foo\0bar" }, dbA),
      "VALIDATION_ERROR",
      400,
    );

    // Case-insensitive duplicate rejection against both starter and custom categories
    await expectAppError(
      createCategory(USER_A_ID, { name: "research gap" }, dbA),
      "CONFLICT",
      409,
      "already exists",
    );
    await expectAppError(
      createCategory(USER_A_ID, { name: "  BASELINE COMPARISON " }, dbA),
      "CONFLICT",
      409,
      "already exists",
    );

    // Concurrent DB 23505 duplicate category insert maps cleanly to CONFLICT 409
    state.onBeforeInsert = (table) => {
      if (table === "user_saved_categories") {
        state.onBeforeInsert = undefined;
        return {
          code: "23505",
          message:
            'duplicate key value violates unique constraint "idx_user_saved_categories_user_name_lower"',
        };
      }
      return null;
    };
    await expectAppError(
      createCategory(USER_A_ID, { name: "Concurrent Race Name" }, dbA),
      "CONFLICT",
      409,
      "already exists",
    );

    // Per-user isolation: USER_B does NOT see USER_A's custom category and can create the exact same name
    const listB = await listUserSavedCategories(USER_B_ID, dbB);
    expect(listB.map((c) => c.name)).toEqual([...STARTER_SAVED_CATEGORY_NAMES]);

    const customB = await createCategory(
      USER_B_ID,
      { name: "Baseline Comparison" },
      dbB,
    );
    expect(customB.name).toBe("Baseline Comparison");
    expect(customB.id).not.toBe(customA.id);
  });
});

describe("saved-items service - save, update, remove, 1:1 upsert, and query helpers", () => {
  it("saves with provenance, enforces 1:1 per (user, contribution), recovers from 23505, updates, removes, and supports project/global filtering", async () => {
    const state = createInitialState();
    const dbA = createClientAs(state, USER_A_ID);
    const dbB = createClientAs(state, USER_B_ID);

    const catsA = await ensureUserSavedCategories(USER_A_ID, dbA);
    const gapCatA = catsA.find((c) => c.name === "Research Gap")!;
    const ideaCatA = catsA.find((c) => c.name === "Key Idea")!;
    const customCatA = await createCategory(
      USER_A_ID,
      { name: "WAN Experiments" },
      dbA,
    );

    // Save CONTRIB_1 in PROJECT_1
    const saved1 = await saveItem(
      USER_A_ID,
      {
        projectId: PROJECT_1_ID,
        groupId: GROUP_1_ID,
        sourceContributionId: CONTRIB_1_ID,
        categoryId: gapCatA.id,
        title: "Asymmetric partition election storms",
        summary: "Test adaptive timeouts under one-way drops.",
      },
      dbA,
    );

    expect(saved1).toMatchObject({
      projectId: PROJECT_1_ID,
      projectTitle: "Distributed Consensus",
      groupId: GROUP_1_ID,
      groupName: "Systems Lab",
      sourceContributionId: CONTRIB_1_ID,
      threadId: THREAD_1_ID,
      threadTitle: "Leader Election Safety",
      projectPaperId: PP_1_ID,
      paperId: PAPER_1_ID,
      paperTitle: "In Search of an Understandable Consensus Algorithm (Raft)",
      categoryId: gapCatA.id,
      categoryName: "Research Gap",
      title: "Asymmetric partition election storms",
      summary: "Test adaptive timeouts under one-way drops.",
      sourceAuthorDisplayName: "Bob Dijkstra",
      sourceContributionType: "research_gap_candidate",
      sourceEpistemicRole: "hypothesis",
      sourceAnchor: {
        pageNumber: 12,
        sectionLabel: "6.3",
        figureOrTableLabel: "Fig. 9",
      },
      isSourceDeleted: false,
    });

    // 1:1 per (user_id, source_contribution_id): re-saving same contribution updates in place
    const resaved1 = await saveItem(
      USER_A_ID,
      {
        projectId: PROJECT_1_ID,
        groupId: GROUP_1_ID,
        sourceContributionId: CONTRIB_1_ID,
        categoryId: customCatA.id,
        title: "Refined partition timeout gap",
        summary: "Updated takeaway with WAN context.",
      },
      dbA,
    );
    expect(resaved1.id).toBe(saved1.id);
    expect(resaved1.categoryId).toBe(customCatA.id);
    expect(resaved1.categoryName).toBe("WAN Experiments");
    expect(resaved1.title).toBe("Refined partition timeout gap");
    expect(
      state.promoted_candidates.filter(
        (r) =>
          r.user_id === USER_A_ID && r.source_contribution_id === CONTRIB_1_ID,
      ),
    ).toHaveLength(1);

    // Concurrent 23505 insert recovery on saveItem
    state.onBeforeInsert = (table, item) => {
      if (
        table === "promoted_candidates" &&
        item.user_id === USER_A_ID &&
        item.source_contribution_id === CONTRIB_2_ID
      ) {
        const racedTs = "2026-12-06T10:00:07.500Z";
        state.promoted_candidates.push({
          id: globalThis.crypto.randomUUID(),
          project_id: PROJECT_1_ID,
          source_contribution_id: CONTRIB_2_ID,
          user_id: USER_A_ID,
          category_id: ideaCatA.id,
          title: "Raced initial insert",
          summary: "Raced initial summary",
          created_at: racedTs,
          updated_at: racedTs,
        });
        state.onBeforeInsert = undefined;
        return {
          code: "23505",
          message:
            'duplicate key value violates unique constraint "uq_promoted_candidates_user_source"',
        };
      }
      return null;
    };
    const saved2 = await saveItem(
      USER_A_ID,
      {
        projectId: PROJECT_1_ID,
        groupId: GROUP_1_ID,
        sourceContributionId: CONTRIB_2_ID,
        categoryId: ideaCatA.id,
        title: "Pre-vote stabilization",
        summary: "Recovered cleanly from 23505.",
      },
      dbA,
    );
    expect(saved2.title).toBe("Pre-vote stabilization");
    expect(saved2.summary).toBe("Recovered cleanly from 23505.");

    // Save CONTRIB_P2 in PROJECT_2 (different group!) for global /saved testing
    const savedP2 = await saveItem(
      USER_A_ID,
      {
        projectId: PROJECT_2_ID,
        groupId: GROUP_2_ID,
        sourceContributionId: CONTRIB_P2_ID,
        categoryId: customCatA.id,
        title: "SNARK prover memory wall",
        summary: "Check streaming witness generation past 2^20 gates.",
      },
      dbA,
    );
    expect(savedP2.projectTitle).toBe("Zero-Knowledge Proofs");
    expect(savedP2.groupName).toBe("Theory Lab");
    expect(savedP2.projectPaperId).toBe(PP_2_ID);
    expect(savedP2.threadId).toBe(THREAD_2_ID);

    // USER_B independently saves CONTRIB_1 without colliding with USER_A
    const catsB = await ensureUserSavedCategories(USER_B_ID, dbB);
    const savedB = await saveItem(
      USER_B_ID,
      {
        projectId: PROJECT_1_ID,
        groupId: GROUP_1_ID,
        sourceContributionId: CONTRIB_1_ID,
        categoryId: catsB[0]!.id,
        title: "Bob's private note",
        summary: "Bob's private summary",
      },
      dbB,
    );
    expect(savedB.id).not.toBe(saved1.id);

    // updateSavedItem updates category, title, and summary
    const updated2 = await updateSavedItem(
      USER_A_ID,
      {
        savedItemId: saved2.id,
        categoryId: gapCatA.id,
        title: "Pre-vote edge cases",
        summary: "Re-categorized as a Research Gap.",
      },
      dbA,
    );
    expect(updated2.categoryId).toBe(gapCatA.id);
    expect(updated2.categoryName).toBe("Research Gap");
    expect(updated2.title).toBe("Pre-vote edge cases");

    // listProjectSavedItems: scoped to PROJECT_1 + USER_A, DESC cursor pagination + categoryId filter
    expect(
      await countProjectSavedItems(PROJECT_1_ID, USER_A_ID, GROUP_1_ID, dbA),
    ).toBe(2);
    expect(
      await countProjectSavedItems(PROJECT_2_ID, USER_A_ID, GROUP_2_ID, dbA),
    ).toBe(1);
    expect(
      await countProjectSavedItems(PROJECT_1_ID, USER_B_ID, GROUP_1_ID, dbB),
    ).toBe(1);

    const projPage1 = await listProjectSavedItems(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { limit: 1 },
      dbA,
    );
    expect(projPage1.items.map((i) => i.id)).toEqual([saved2.id]);
    expect(projPage1.hasMore).toBe(true);
    expect(projPage1.nextCursor).not.toBeNull();

    const projPage2 = await listProjectSavedItems(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { limit: 1, cursor: projPage1.nextCursor! },
      dbA,
    );
    expect(projPage2.items.map((i) => i.id)).toEqual([saved1.id]);
    expect(projPage2.hasMore).toBe(false);

    const projByCat = await listProjectSavedItems(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { categoryId: customCatA.id },
      dbA,
    );
    expect(projByCat.items.map((i) => i.id)).toEqual([saved1.id]);

    // listMySavedItems: global across PROJECT_1 and PROJECT_2, filterable by categoryId & projectId
    const allMine = await listMySavedItems(USER_A_ID, {}, dbA);
    expect(allMine.items.map((i) => i.id)).toEqual([
      savedP2.id,
      saved2.id,
      saved1.id,
    ]);
    // Direct link provenance fields present on every item
    for (const item of allMine.items) {
      expect(item.groupId).toBeTruthy();
      expect(item.projectId).toBeTruthy();
      expect(item.projectPaperId).toBeTruthy();
      expect(item.threadId).toBeTruthy();
      expect(item.sourceContributionId).toBeTruthy();
      expect(item.paperTitle).toBeTruthy();
    }

    const mineByCategory = await listMySavedItems(
      USER_A_ID,
      { categoryId: customCatA.id },
      dbA,
    );
    expect(mineByCategory.items.map((i) => i.id)).toEqual([
      savedP2.id,
      saved1.id,
    ]);

    const mineByProject = await listMySavedItems(
      USER_A_ID,
      { projectId: PROJECT_2_ID },
      dbA,
    );
    expect(mineByProject.items.map((i) => i.id)).toEqual([savedP2.id]);

    const mineByBoth = await listMySavedItems(
      USER_A_ID,
      { categoryId: customCatA.id, projectId: PROJECT_1_ID },
      dbA,
    );
    expect(mineByBoth.items.map((i) => i.id)).toEqual([saved1.id]);

    // listSavedItemFilterOptions: accurate counts per category and per project
    const filterOpts = await listSavedItemFilterOptions(USER_A_ID, dbA);
    expect(filterOpts.totalSavedCount).toBe(3);
    expect(
      filterOpts.categories.find((c) => c.id === customCatA.id)?.savedItemCount,
    ).toBe(2);
    expect(
      filterOpts.categories.find((c) => c.id === gapCatA.id)?.savedItemCount,
    ).toBe(1);
    expect(
      filterOpts.categories.find((c) => c.id === ideaCatA.id)?.savedItemCount,
    ).toBe(0);
    expect(
      filterOpts.projects.find((p) => p.projectId === PROJECT_1_ID)
        ?.savedItemCount,
    ).toBe(2);
    expect(
      filterOpts.projects.find((p) => p.projectId === PROJECT_2_ID)
        ?.savedItemCount,
    ).toBe(1);

    // Reject saving a soft-deleted contribution, while previously-saved items stay readable with isSourceDeleted=true
    await softDeleteContribution(
      PROJECT_1_ID,
      CONTRIB_3_ID,
      ADMIN_ID,
      GROUP_1_ID,
      {},
      dbA as unknown as DiscussionsDbClient,
    );
    await expectAppError(
      saveItem(
        USER_A_ID,
        {
          projectId: PROJECT_1_ID,
          groupId: GROUP_1_ID,
          sourceContributionId: CONTRIB_3_ID,
          categoryId: gapCatA.id,
          title: "Should fail",
          summary: "Deleted contribution cannot be saved",
        },
        dbA,
      ),
      "CONFLICT",
      409,
    );

    // Soft-deleting CONTRIB_1 after it was already saved redacts sourceAnchor and flags isSourceDeleted
    await softDeleteContribution(
      PROJECT_1_ID,
      CONTRIB_1_ID,
      USER_B_ID,
      GROUP_1_ID,
      {},
      dbB as unknown as DiscussionsDbClient,
    );
    const afterDeleteList = await listProjectSavedItems(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { categoryId: customCatA.id },
      dbA,
    );
    expect(afterDeleteList.items[0]!.isSourceDeleted).toBe(true);
    expect(afterDeleteList.items[0]!.sourceAnchor).toEqual({
      pageNumber: null,
      sectionLabel: null,
      figureOrTableLabel: null,
    });

    // removeSavedItem returns full metadata and deletes only USER_A's item
    const removed = await removeSavedItem(USER_A_ID, saved1.id, dbA);
    expect(removed).toEqual({
      deleted: true,
      savedItemId: saved1.id,
      projectId: PROJECT_1_ID,
      groupId: GROUP_1_ID,
      projectPaperId: PP_1_ID,
      sourceContributionId: CONTRIB_1_ID,
    });
    expect(
      await countProjectSavedItems(PROJECT_1_ID, USER_A_ID, GROUP_1_ID, dbA),
    ).toBe(1);
    // Bob's saved item on CONTRIB_1 is completely unaffected
    expect(
      await countProjectSavedItems(PROJECT_1_ID, USER_B_ID, GROUP_1_ID, dbB),
    ).toBe(1);
    const bobItems = await listProjectSavedItems(
      PROJECT_1_ID,
      USER_B_ID,
      GROUP_1_ID,
      {},
      dbB,
    );
    expect(bobItems.items.map((i) => i.id)).toEqual([savedB.id]);
  });
});

describe("saved-items service - strict privacy isolation, cross-user & removed-member rejection", () => {
  it("hides User A's saved items and custom categories from peer, group admin, AND group owner across all queries", async () => {
    const state = createInitialState();
    const dbA = createClientAs(state, USER_A_ID);
    const dbB = createClientAs(state, USER_B_ID);
    const dbAdmin = createClientAs(state, ADMIN_ID);
    const dbOwner = createClientAs(state, OWNER_ID);

    const secretCatA = await createCategory(
      USER_A_ID,
      { name: "Alice Private Thesis Angle" },
      dbA,
    );
    const savedA = await saveItem(
      USER_A_ID,
      {
        projectId: PROJECT_1_ID,
        groupId: GROUP_1_ID,
        sourceContributionId: CONTRIB_1_ID,
        categoryId: secretCatA.id,
        title: "Alice Private Insight",
        summary: "Strictly private draft note.",
      },
      dbA,
    );

    // 1. listThreadContributions: visible to USER_A, strictly null for USER_B, ADMIN, OWNER
    const threadAsA = await listThreadContributions(
      PROJECT_1_ID,
      THREAD_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      {},
      dbA as unknown as DiscussionsDbClient,
    );
    expect(
      threadAsA.items.find((c) => c.id === CONTRIB_1_ID)?.viewerSavedItem,
    ).toMatchObject({
      id: savedA.id,
      categoryId: secretCatA.id,
      categoryName: "Alice Private Thesis Angle",
      title: "Alice Private Insight",
    });

    for (const [viewerId, viewerDb] of [
      [USER_B_ID, dbB],
      [ADMIN_ID, dbAdmin],
      [OWNER_ID, dbOwner],
    ] as const) {
      const threadView = await listThreadContributions(
        PROJECT_1_ID,
        THREAD_1_ID,
        viewerId,
        GROUP_1_ID,
        {},
        viewerDb as unknown as DiscussionsDbClient,
      );
      expect(
        threadView.items.every((c) => c.viewerSavedItem === null),
      ).toBe(true);

      // 2. listProjectSavedItems & countProjectSavedItems
      const projectSaved = await listProjectSavedItems(
        PROJECT_1_ID,
        viewerId,
        GROUP_1_ID,
        {},
        viewerDb,
      );
      expect(projectSaved.items).toEqual([]);
      expect(
        await countProjectSavedItems(
          PROJECT_1_ID,
          viewerId,
          GROUP_1_ID,
          viewerDb,
        ),
      ).toBe(0);

      // 3. listMySavedItems
      const mySaved = await listMySavedItems(viewerId, {}, viewerDb);
      expect(mySaved.items).toEqual([]);

      // 4. listSavedItemFilterOptions
      const opts = await listSavedItemFilterOptions(viewerId, viewerDb);
      expect(opts.totalSavedCount).toBe(0);
      expect(
        opts.categories.some((c) => c.name === "Alice Private Thesis Angle"),
      ).toBe(false);

      // 5. fetchViewerSavedItemsByContributionIds
      const map = await fetchViewerSavedItemsByContributionIds(
        viewerDb,
        viewerId,
        PROJECT_1_ID,
        [CONTRIB_1_ID],
      );
      expect(map.size).toBe(0);
    }
  });

  it("rejects cross-user update, remove, and foreign categoryId usage — even by group admin or owner", async () => {
    const state = createInitialState();
    const dbA = createClientAs(state, USER_A_ID);
    const dbB = createClientAs(state, USER_B_ID);
    const dbAdmin = createClientAs(state, ADMIN_ID);
    const dbOwner = createClientAs(state, OWNER_ID);

    const catA = await createCategory(
      USER_A_ID,
      { name: "Alice Exclusive" },
      dbA,
    );
    const savedA = await saveItem(
      USER_A_ID,
      {
        projectId: PROJECT_1_ID,
        groupId: GROUP_1_ID,
        sourceContributionId: CONTRIB_1_ID,
        categoryId: catA.id,
        title: "Alice Saved Item",
        summary: "Cannot be tampered with by anyone else.",
      },
      dbA,
    );

    for (const [attackerId, attackerDb] of [
      [USER_B_ID, dbB],
      [ADMIN_ID, dbAdmin],
      [OWNER_ID, dbOwner],
    ] as const) {
      const attackerCats = await ensureUserSavedCategories(
        attackerId,
        attackerDb,
      );
      const attackerOwnCat = attackerCats[0]!;

      // Cannot update Alice's saved item
      await expectAppError(
        updateSavedItem(
          attackerId,
          {
            savedItemId: savedA.id,
            categoryId: attackerOwnCat.id,
            title: "Hijacked",
            summary: "Hijacked summary",
          },
          attackerDb,
        ),
        "NOT_FOUND",
        404,
      );

      // Cannot remove Alice's saved item
      await expectAppError(
        removeSavedItem(attackerId, savedA.id, attackerDb),
        "NOT_FOUND",
        404,
      );

      // Cannot save a new item using Alice's categoryId
      await expectAppError(
        saveItem(
          attackerId,
          {
            projectId: PROJECT_1_ID,
            groupId: GROUP_1_ID,
            sourceContributionId: CONTRIB_2_ID,
            categoryId: catA.id,
            title: "Foreign category exploit",
            summary: "Should fail",
          },
          attackerDb,
        ),
        "VALIDATION_ERROR",
        400,
      );

      // Create own saved item, then verify attacker cannot update it to Alice's categoryId
      const attackerItem = await saveItem(
        attackerId,
        {
          projectId: PROJECT_1_ID,
          groupId: GROUP_1_ID,
          sourceContributionId: CONTRIB_2_ID,
          categoryId: attackerOwnCat.id,
          title: "Own item",
          summary: "Own summary",
        },
        attackerDb,
      );
      await expectAppError(
        updateSavedItem(
          attackerId,
          {
            savedItemId: attackerItem.id,
            categoryId: catA.id,
            title: "Switch to foreign category",
            summary: "Should fail",
          },
          attackerDb,
        ),
        "VALIDATION_ERROR",
        400,
      );
    }

    // Verify Alice's item is completely untouched
    const verifyA = await listProjectSavedItems(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      {},
      dbA,
    );
    expect(verifyA.items).toHaveLength(1);
    expect(verifyA.items[0]!.title).toBe("Alice Saved Item");
  });

  it("rejects non-members and immediately revokes access for removed members across save, update, remove, and list", async () => {
    const state = createInitialState();
    const dbA = createClientAs(state, USER_A_ID);
    const dbOutsider = createClientAs(state, OUTSIDER_ID);

    const outsiderCats = await ensureUserSavedCategories(
      OUTSIDER_ID,
      dbOutsider,
    );
    // Outsider cannot save or list in PROJECT_1
    await expectAppError(
      saveItem(
        OUTSIDER_ID,
        {
          projectId: PROJECT_1_ID,
          groupId: GROUP_1_ID,
          sourceContributionId: CONTRIB_1_ID,
          categoryId: outsiderCats[0]!.id,
          title: "Unauthorized save",
          summary: "Should fail",
        },
        dbOutsider,
      ),
      "NOT_FOUND",
      404,
    );
    await expectAppError(
      listProjectSavedItems(
        PROJECT_1_ID,
        OUTSIDER_ID,
        GROUP_1_ID,
        {},
        dbOutsider,
      ),
      "NOT_FOUND",
      404,
    );
    await expectAppError(
      countProjectSavedItems(PROJECT_1_ID, OUTSIDER_ID, GROUP_1_ID, dbOutsider),
      "NOT_FOUND",
      404,
    );
    await expectAppError(
      countProjectSavedItems(PROJECT_1_ID, USER_A_ID, GROUP_2_ID, dbA),
      "NOT_FOUND",
      404,
    );

    // Alice saves one item in PROJECT_1 (GROUP_1) and one in PROJECT_2 (GROUP_2)
    const catsA = await ensureUserSavedCategories(USER_A_ID, dbA);
    const savedG1 = await saveItem(
      USER_A_ID,
      {
        projectId: PROJECT_1_ID,
        groupId: GROUP_1_ID,
        sourceContributionId: CONTRIB_1_ID,
        categoryId: catsA[0]!.id,
        title: "Group 1 Saved",
        summary: "Saved before removal",
      },
      dbA,
    );
    const savedG2 = await saveItem(
      USER_A_ID,
      {
        projectId: PROJECT_2_ID,
        groupId: GROUP_2_ID,
        sourceContributionId: CONTRIB_P2_ID,
        categoryId: catsA[0]!.id,
        title: "Group 2 Saved",
        summary: "Remains accessible in Group 2",
      },
      dbA,
    );

    // Remove Alice from GROUP_1
    state.group_members = state.group_members.filter(
      (gm) => !(gm.group_id === GROUP_1_ID && gm.user_id === USER_A_ID),
    );

    // Removed member rejected on save, update, remove, and project list in GROUP_1
    await expectAppError(
      saveItem(
        USER_A_ID,
        {
          projectId: PROJECT_1_ID,
          groupId: GROUP_1_ID,
          sourceContributionId: CONTRIB_2_ID,
          categoryId: catsA[0]!.id,
          title: "After removal",
          summary: "Should fail",
        },
        dbA,
      ),
      "NOT_FOUND",
      404,
    );
    await expectAppError(
      updateSavedItem(
        USER_A_ID,
        {
          savedItemId: savedG1.id,
          categoryId: catsA[1]!.id,
          title: "Update after removal",
          summary: "Should fail",
        },
        dbA,
      ),
      "NOT_FOUND",
      404,
    );
    await expectAppError(
      removeSavedItem(USER_A_ID, savedG1.id, dbA),
      "NOT_FOUND",
      404,
    );
    await expectAppError(
      listProjectSavedItems(PROJECT_1_ID, USER_A_ID, GROUP_1_ID, {}, dbA),
      "NOT_FOUND",
      404,
    );
    await expectAppError(
      countProjectSavedItems(PROJECT_1_ID, USER_A_ID, GROUP_1_ID, dbA),
      "NOT_FOUND",
      404,
    );

    // Global /saved and filter options immediately exclude GROUP_1 items while keeping GROUP_2
    const globalAfterRemoval = await listMySavedItems(USER_A_ID, {}, dbA);
    expect(globalAfterRemoval.items.map((i) => i.id)).toEqual([savedG2.id]);

    const filterAfterRemoval = await listSavedItemFilterOptions(USER_A_ID, dbA);
    expect(filterAfterRemoval.totalSavedCount).toBe(1);
    expect(filterAfterRemoval.projects.map((p) => p.projectId)).toEqual([
      PROJECT_2_ID,
    ]);
  });
});

describe("SQL migration & RLS security policy static verification", () => {
  const migrationPath = resolve(
    process.cwd(),
    "supabase/migrations/20261206000001_upvotes_and_private_saved_items.sql",
  );
  const sql = readFileSync(migrationPath, "utf8");

  it("enforces uniqueness constraints on contribution_upvotes, user_saved_categories, and promoted_candidates", () => {
    expect(sql).toMatch(
      /CONSTRAINT\s+uq_contribution_upvotes_user_contribution\s+UNIQUE\s*\(\s*user_id\s*,\s*contribution_id\s*\)/i,
    );
    expect(sql).toMatch(
      /CREATE\s+UNIQUE\s+INDEX\s+idx_user_saved_categories_user_name_lower\s+ON\s+public\.user_saved_categories\s*\(\s*user_id\s*,\s*lower\(name\)\s*\)/i,
    );
    expect(sql).toMatch(
      /CREATE\s+UNIQUE\s+INDEX\s+idx_promoted_user_source\s+ON\s+public\.promoted_candidates\s*\(\s*user_id\s*,\s*source_contribution_id\s*\)/i,
    );
    expect(sql).toMatch(
      /ADD\s+CONSTRAINT\s+uq_promoted_candidates_user_source\s+UNIQUE\s+USING\s+INDEX\s+idx_promoted_user_source/i,
    );
    expect(sql).toMatch(
      /CONSTRAINT\s+fk_promoted_candidates_category_owner\s+FOREIGN\s+KEY\s*\(\s*category_id\s*,\s*user_id\s*\)\s+REFERENCES\s+public\.user_saved_categories\s*\(\s*id\s*,\s*user_id\s*\)/i,
    );
  });

  it("drops all legacy group-readable/moderator-editable promoted_candidates policies", () => {
    expect(sql).toMatch(
      /DROP\s+POLICY\s+IF\s+EXISTS\s+promoted_candidates_select_member\s+ON\s+public\.promoted_candidates/i,
    );
    expect(sql).toMatch(
      /DROP\s+POLICY\s+IF\s+EXISTS\s+promoted_candidates_insert_member\s+ON\s+public\.promoted_candidates/i,
    );
    expect(sql).toMatch(
      /DROP\s+POLICY\s+IF\s+EXISTS\s+promoted_candidates_update_owner_or_mod\s+ON\s+public\.promoted_candidates/i,
    );
    expect(sql).toMatch(
      /DROP\s+POLICY\s+IF\s+EXISTS\s+promoted_candidates_delete_owner_or_mod\s+ON\s+public\.promoted_candidates/i,
    );
  });

  it("enables RLS, revokes anon, enforces strict user_id = auth.uid() & active membership policies, and has zero USING (true) policies", () => {
    expect(sql).toMatch(
      /ALTER\s+TABLE\s+public\.contribution_upvotes\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i,
    );
    expect(sql).toMatch(
      /ALTER\s+TABLE\s+public\.user_saved_categories\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i,
    );
    expect(sql).toMatch(
      /REVOKE\s+ALL\s+ON\s+public\.contribution_upvotes\s+FROM\s+anon/i,
    );
    expect(sql).toMatch(
      /REVOKE\s+ALL\s+ON\s+public\.user_saved_categories\s+FROM\s+anon/i,
    );
    expect(sql).toMatch(
      /REVOKE\s+ALL\s+ON\s+public\.promoted_candidates\s+FROM\s+anon/i,
    );

    // Strict user_id = auth.uid() on all 4 user_saved_categories policies
    expect(sql).toMatch(
      /CREATE\s+POLICY\s+user_saved_categories_select_own[\s\S]*?USING\s*\(\s*user_id\s*=\s*auth\.uid\(\)\s*\)/i,
    );
    expect(sql).toMatch(
      /CREATE\s+POLICY\s+user_saved_categories_insert_own[\s\S]*?WITH\s+CHECK\s*\(\s*user_id\s*=\s*auth\.uid\(\)\s*\)/i,
    );
    expect(sql).toMatch(
      /CREATE\s+POLICY\s+user_saved_categories_update_own[\s\S]*?USING\s*\(\s*user_id\s*=\s*auth\.uid\(\)\s*\)[\s\S]*?WITH\s+CHECK\s*\(\s*user_id\s*=\s*auth\.uid\(\)\s*\)/i,
    );
    expect(sql).toMatch(
      /CREATE\s+POLICY\s+user_saved_categories_delete_own[\s\S]*?USING\s*\(\s*user_id\s*=\s*auth\.uid\(\)\s*\)/i,
    );

    // Strict user_id = auth.uid() AND is_project_member(project_id) on all 4 promoted_candidates policies
    expect(sql).toMatch(
      /CREATE\s+POLICY\s+promoted_candidates_select_own[\s\S]*?user_id\s*=\s*auth\.uid\(\)[\s\S]*?public\.is_project_member\(project_id\)/i,
    );
    expect(sql).toMatch(
      /CREATE\s+POLICY\s+promoted_candidates_insert_own[\s\S]*?user_id\s*=\s*auth\.uid\(\)[\s\S]*?public\.is_project_member\(project_id\)[\s\S]*?usc\.user_id\s*=\s*auth\.uid\(\)[\s\S]*?c\.deleted_at\s+IS\s+NULL/i,
    );
    expect(sql).toMatch(
      /CREATE\s+POLICY\s+promoted_candidates_update_own[\s\S]*?user_id\s*=\s*auth\.uid\(\)[\s\S]*?public\.is_project_member\(project_id\)[\s\S]*?usc\.user_id\s*=\s*auth\.uid\(\)/i,
    );
    expect(sql).toMatch(
      /CREATE\s+POLICY\s+promoted_candidates_delete_own[\s\S]*?user_id\s*=\s*auth\.uid\(\)[\s\S]*?public\.is_project_member\(project_id\)/i,
    );

    // Active membership & non-deleted checks on contribution_upvotes policies
    expect(sql).toMatch(
      /CREATE\s+POLICY\s+contribution_upvotes_select_member[\s\S]*?public\.is_contribution_member\(contribution_id\)/i,
    );
    expect(sql).toMatch(
      /CREATE\s+POLICY\s+contribution_upvotes_insert_member_own[\s\S]*?user_id\s*=\s*auth\.uid\(\)[\s\S]*?public\.can_upvote_contribution\(contribution_id\)/i,
    );
    expect(sql).toMatch(
      /CREATE\s+POLICY\s+contribution_upvotes_delete_member_own[\s\S]*?user_id\s*=\s*auth\.uid\(\)[\s\S]*?public\.is_contribution_member\(contribution_id\)/i,
    );

    // Zero permissive USING (true) or WITH CHECK (true) policies
    expect(sql).not.toMatch(/USING\s*\(\s*true\s*\)/i);
    expect(sql).not.toMatch(/WITH\s+CHECK\s*\(\s*true\s*\)/i);
  });
});
