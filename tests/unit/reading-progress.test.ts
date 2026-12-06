import { describe, expect, it } from "vitest";
import {
  listAccessiblePapersQuerySchema,
  listProjectPapersQuerySchema,
  updateReadingStatusSchema,
} from "@/modules/papers/schemas";
import {
  addPaperToProject,
  getMyReadingStatus,
  getMyReadingStatusesForProjectPapers,
  getProjectPaperDetail,
  listAccessiblePapers,
  listProjectPapers,
  upsertReadingStatus,
  type PapersDbClient,
} from "@/modules/papers/service";

const USER_A_ID = "11111111-1111-4111-8111-111111111111";
const USER_B_ID = "22222222-2222-4222-8222-222222222222";
const OUTSIDER_ID = "33333333-3333-4333-8333-333333333333";

const GROUP_1_ID = "aaaa1111-1111-4111-8111-111111111111";
const GROUP_2_ID = "bbbb2222-2222-4222-8222-222222222222";

const PROJECT_1_ID = "cccc1111-1111-4111-8111-111111111111";
const PROJECT_2_ID = "dddd2222-2222-4222-8222-222222222222";

interface MockDbState {
  groups: Record<string, unknown>[];
  group_members: Record<string, unknown>[];
  projects: Record<string, unknown>[];
  papers: Record<string, unknown>[];
  project_papers: Record<string, unknown>[];
  reading_progress: Record<string, unknown>[];
  discussion_threads: Record<string, unknown>[];
  activity_events: Record<string, unknown>[];
  opsLog: Array<{ table: string; op: string; payload?: unknown }>;
  simulateNextReadingProgressInsertConflict: boolean;
}

function createInitialState(): MockDbState {
  const now = "2026-12-05T10:00:00.000Z";
  return {
    groups: [
      { id: GROUP_1_ID, name: "Systems Lab", owner_id: USER_A_ID },
      { id: GROUP_2_ID, name: "Theory Lab", owner_id: USER_B_ID },
    ],
    group_members: [
      {
        id: globalThis.crypto.randomUUID(),
        group_id: GROUP_1_ID,
        user_id: USER_A_ID,
        role: "owner",
        joined_at: now,
      },
      // USER_B_ID is also a member of GROUP_1_ID so we can test strict PO-07 isolation among peers
      {
        id: globalThis.crypto.randomUUID(),
        group_id: GROUP_1_ID,
        user_id: USER_B_ID,
        role: "member",
        joined_at: now,
      },
      {
        id: globalThis.crypto.randomUUID(),
        group_id: GROUP_2_ID,
        user_id: USER_B_ID,
        role: "owner",
        joined_at: now,
      },
    ],
    projects: [
      {
        id: PROJECT_1_ID,
        group_id: GROUP_1_ID,
        created_by_user_id: USER_A_ID,
        title: "Distributed Consensus",
        status: "literature_review",
        created_at: now,
        updated_at: now,
      },
      {
        id: PROJECT_2_ID,
        group_id: GROUP_2_ID,
        created_by_user_id: USER_B_ID,
        title: "Zero-Knowledge Circuits",
        status: "exploring",
        created_at: now,
        updated_at: now,
      },
    ],
    papers: [],
    project_papers: [],
    reading_progress: [],
    discussion_threads: [],
    activity_events: [],
    opsLog: [],
    simulateNextReadingProgressInsertConflict: false,
  };
}

type TableName =
  | "groups"
  | "group_members"
  | "projects"
  | "papers"
  | "project_papers"
  | "reading_progress"
  | "discussion_threads"
  | "activity_events";

type FilterPredicate = (row: Record<string, unknown>) => boolean;

function createMockClient(state: MockDbState): PapersDbClient {
  let seq = 0;
  const nextIso = () => {
    seq += 1;
    return new Date(Date.UTC(2026, 11, 5, 14, 0, seq)).toISOString();
  };

  function makeQueryBuilder(table: TableName) {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let selectCols = "*";
    let payload: Record<string, unknown> | Record<string, unknown>[] | null =
      null;
    const predicates: FilterPredicate[] = [];
    const orders: Array<{ col: string; ascending: boolean }> = [];
    let limitCount: number | null = null;
    let expectSingle = false;
    let expectMaybeSingle = false;

    const execute = async (): Promise<{ data: unknown; error: unknown }> => {
      state.opsLog.push({ table, op, payload });
      const tableRows = state[table];

      if (op === "insert") {
        const items = Array.isArray(payload)
          ? payload
          : payload
            ? [payload]
            : [];
        const insertedRows: Record<string, unknown>[] = [];

        for (const item of items) {
          if (table === "reading_progress") {
            if (state.simulateNextReadingProgressInsertConflict) {
              state.simulateNextReadingProgressInsertConflict = false;
              const ts = nextIso();
              // Simulate a concurrent request inserting the row right before us
              tableRows.push({
                id: globalThis.crypto.randomUUID(),
                project_paper_id: item.project_paper_id,
                user_id: item.user_id,
                status: "reading",
                updated_at: ts,
              });
              return {
                data: null,
                error: {
                  code: "23505",
                  message:
                    "duplicate key value violates unique constraint idx_reading_progress_pp_user",
                },
              };
            }

            const duplicate = tableRows.some(
              (r) =>
                r.project_paper_id === item.project_paper_id &&
                r.user_id === item.user_id,
            );
            if (duplicate) {
              return {
                data: null,
                error: { code: "23505", message: "duplicate key" },
              };
            }
          }

          const ts = nextIso();
          const record: Record<string, unknown> = {
            id: item.id ?? globalThis.crypto.randomUUID(),
            created_at: item.created_at ?? ts,
            updated_at: item.updated_at ?? ts,
            ...item,
          };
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

        // Enforce GRANT UPDATE (status) ONLY on reading_progress (RLS column-level security)
        if (table === "reading_progress") {
          const patchKeys = Object.keys(patch);
          if (patchKeys.some((k) => k !== "status")) {
            return {
              data: null,
              error: {
                code: "42501",
                message: "permission denied for table reading_progress",
              },
            };
          }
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

      if (table === "project_papers" && selectCols.includes("papers!inner")) {
        rows = rows.flatMap((pp) => {
          const paper = state.papers.find((p) => p.id === pp.paper_id);
          if (!paper) {
            return [];
          }
          const projectedPaper = selectCols.includes("abstract")
            ? { ...paper }
            : {
                id: paper.id,
                visibility_scope: paper.visibility_scope,
                owner_group_id: paper.owner_group_id,
                doi: paper.doi,
                arxiv_id: paper.arxiv_id,
                canonical_url: paper.canonical_url,
                title: paper.title,
                authors: paper.authors,
                authors_text: paper.authors_text,
                year: paper.year,
                venue: paper.venue,
                metadata_source: paper.metadata_source,
                metadata_verification_state: paper.metadata_verification_state,
              };
          return [{ ...pp, papers: projectedPaper }];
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

      if (limitCount !== null) {
        rows = rows.slice(0, limitCount);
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
      return { data: rows, error: null };
    };

    const builder = {
      select(cols = "*") {
        selectCols = cols;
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
      upsert() {
        throw new Error(
          "FORBIDDEN: .upsert() must NEVER be used on reading_progress",
        );
      },
      delete() {
        op = "delete";
        return builder;
      },
      eq(col: string, val: unknown) {
        if (col.startsWith("papers.")) {
          const nestedCol = col.slice("papers.".length);
          predicates.push((row) => {
            const paper = row.papers as Record<string, unknown> | undefined;
            return paper ? paper[nestedCol] === val : false;
          });
        } else {
          predicates.push((row) => row[col] === val);
        }
        return builder;
      },
      in(col: string, values: unknown[]) {
        const set = new Set(values);
        predicates.push((row) => set.has(row[col]));
        return builder;
      },
      not(col: string, operator: string, value: unknown) {
        if (operator === "in" && typeof value === "string") {
          const inner = value.replace(/^\(/, "").replace(/\)$/, "");
          const excluded = new Set(
            inner
              .split(",")
              .map((part) => part.trim().replace(/^"|"$/g, ""))
              .filter(Boolean),
          );
          predicates.push((row) => !excluded.has(String(row[col] ?? "")));
        }
        return builder;
      },
      or() {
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
  } as unknown as PapersDbClient;
}

describe("reading_progress schemas", () => {
  it("validates updateReadingStatusSchema and readingStatus query filters", () => {
    for (const status of ["unread", "reading", "read", "reviewed"]) {
      expect(updateReadingStatusSchema.safeParse({ status }).success).toBe(
        true,
      );
      expect(
        listProjectPapersQuerySchema.safeParse({ readingStatus: status })
          .success,
      ).toBe(true);
      expect(
        listAccessiblePapersQuerySchema.safeParse({ readingStatus: status })
          .success,
      ).toBe(true);
    }

    expect(
      updateReadingStatusSchema.safeParse({ status: "archived" }).success,
    ).toBe(false);
    expect(updateReadingStatusSchema.safeParse({}).success).toBe(false);

    const emptyFilter = listProjectPapersQuerySchema.parse({
      readingStatus: "",
    });
    expect(emptyFilter.readingStatus).toBeUndefined();

    const emptyLibFilter = listAccessiblePapersQuerySchema.parse({
      readingStatus: "   ",
    });
    expect(emptyLibFilter.readingStatus).toBeUndefined();
  });
});

describe("reading_progress service (PO-07)", () => {
  it("defaults lazily to unread without creating rows, and performs update-first + 23505 race retry", async () => {
    const state = createInitialState();
    const client = createMockClient(state);

    const added = await addPaperToProject(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      {
        mode: "manual",
        title: "Raft In Practice",
        authors: "Diego Ongaro",
        abstract: "Detailed consensus analysis",
      },
      client,
      client,
    );

    // Lazy default: no reading_progress row exists yet
    expect(state.reading_progress).toHaveLength(0);
    expect(
      await getMyReadingStatus(added.projectPaperId, USER_A_ID, client),
    ).toBe("unread");

    const batchBefore = await getMyReadingStatusesForProjectPapers(
      [added.projectPaperId],
      USER_A_ID,
      client,
    );
    expect(batchBefore.get(added.projectPaperId)).toBeUndefined();

    // First upsert: update-first (0 rows) -> insert
    state.opsLog.length = 0;
    const first = await upsertReadingStatus(
      PROJECT_1_ID,
      added.projectPaperId,
      USER_A_ID,
      GROUP_1_ID,
      { status: "reading" },
      client,
    );
    expect(first).toMatchObject({
      projectPaperId: added.projectPaperId,
      projectId: PROJECT_1_ID,
      groupId: GROUP_1_ID,
      status: "reading",
    });
    expect(state.reading_progress).toHaveLength(1);

    const rpOpsFirst = state.opsLog.filter(
      (entry) => entry.table === "reading_progress",
    );
    expect(rpOpsFirst.map((entry) => entry.op)).toEqual(["update", "insert"]);
    expect(rpOpsFirst[0]!.payload).toEqual({ status: "reading" });

    // Second upsert: update-first succeeds in 1 query without insert
    state.opsLog.length = 0;
    const second = await upsertReadingStatus(
      PROJECT_1_ID,
      added.projectPaperId,
      USER_A_ID,
      GROUP_1_ID,
      { status: "reviewed" },
      client,
    );
    expect(second.status).toBe("reviewed");
    const rpOpsSecond = state.opsLog.filter(
      (entry) => entry.table === "reading_progress",
    );
    expect(rpOpsSecond.map((entry) => entry.op)).toEqual(["update"]);
    expect(rpOpsSecond[0]!.payload).toEqual({ status: "reviewed" });

    // Race retry: USER_B_ID triggers 23505 on insert -> retries update({ status })
    state.opsLog.length = 0;
    state.simulateNextReadingProgressInsertConflict = true;
    const raceRecovered = await upsertReadingStatus(
      PROJECT_1_ID,
      added.projectPaperId,
      USER_B_ID,
      GROUP_1_ID,
      { status: "read" },
      client,
    );
    expect(raceRecovered.status).toBe("read");
    const rpOpsRace = state.opsLog.filter(
      (entry) => entry.table === "reading_progress",
    );
    expect(rpOpsRace.map((entry) => entry.op)).toEqual([
      "update",
      "insert",
      "update",
    ]);
    expect(
      await getMyReadingStatus(added.projectPaperId, USER_B_ID, client),
    ).toBe("read");
  });

  it("enforces strict PO-07 per-user isolation across User A & User B and supports readingStatus filters", async () => {
    const state = createInitialState();
    const client = createMockClient(state);

    const paper1 = await addPaperToProject(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { mode: "manual", title: "Paper One" },
      client,
      client,
    );
    const paper2 = await addPaperToProject(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { mode: "manual", title: "Paper Two" },
      client,
      client,
    );
    const paper3 = await addPaperToProject(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { mode: "manual", title: "Paper Three" },
      client,
      client,
    );

    // Seed discussion threads to verify batch threadCount hydration
    state.discussion_threads.push(
      {
        id: globalThis.crypto.randomUUID(),
        project_id: PROJECT_1_ID,
        project_paper_id: paper1.projectPaperId,
        created_by_user_id: USER_A_ID,
        title: "Thread 1",
      },
      {
        id: globalThis.crypto.randomUUID(),
        project_id: PROJECT_1_ID,
        project_paper_id: paper1.projectPaperId,
        created_by_user_id: USER_B_ID,
        title: "Thread 2",
      },
      {
        id: globalThis.crypto.randomUUID(),
        project_id: PROJECT_1_ID,
        project_paper_id: paper2.projectPaperId,
        created_by_user_id: USER_A_ID,
        title: "Thread 3",
      },
    );

    // User A marks paper1 = reviewed, paper2 = reading, leaves paper3 = unread
    await upsertReadingStatus(
      PROJECT_1_ID,
      paper1.projectPaperId,
      USER_A_ID,
      GROUP_1_ID,
      { status: "reviewed" },
      client,
    );
    await upsertReadingStatus(
      PROJECT_1_ID,
      paper2.projectPaperId,
      USER_A_ID,
      GROUP_1_ID,
      { status: "reading" },
      client,
    );

    // User B (same group!) marks paper2 = read, leaves paper1 & paper3 = unread
    await upsertReadingStatus(
      PROJECT_1_ID,
      paper2.projectPaperId,
      USER_B_ID,
      GROUP_1_ID,
      { status: "read" },
      client,
    );

    // Verify User A's view
    state.opsLog.length = 0;
    const userAList = await listProjectPapers(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      {},
      client,
    );
    expect(userAList.items).toHaveLength(3);
    const byIdA = new Map(
      userAList.items.map((item) => [item.projectPaperId, item]),
    );
    expect(byIdA.get(paper1.projectPaperId)?.myReadingStatus).toBe("reviewed");
    expect(byIdA.get(paper1.projectPaperId)?.threadCount).toBe(2);
    expect(byIdA.get(paper2.projectPaperId)?.myReadingStatus).toBe("reading");
    expect(byIdA.get(paper2.projectPaperId)?.threadCount).toBe(1);
    expect(byIdA.get(paper3.projectPaperId)?.myReadingStatus).toBe("unread");
    expect(byIdA.get(paper3.projectPaperId)?.threadCount).toBe(0);

    // O(1) batch query check: exactly 1 select on reading_progress and 1 select on discussion_threads
    expect(
      state.opsLog.filter(
        (e) => e.table === "reading_progress" && e.op === "select",
      ),
    ).toHaveLength(1);
    expect(
      state.opsLog.filter(
        (e) => e.table === "discussion_threads" && e.op === "select",
      ),
    ).toHaveLength(1);

    // Verify User B's view is completely isolated from User A
    const userBList = await listProjectPapers(
      PROJECT_1_ID,
      USER_B_ID,
      GROUP_1_ID,
      {},
      client,
    );
    const byIdB = new Map(
      userBList.items.map((item) => [item.projectPaperId, item]),
    );
    expect(byIdB.get(paper1.projectPaperId)?.myReadingStatus).toBe("unread");
    expect(byIdB.get(paper2.projectPaperId)?.myReadingStatus).toBe("read");
    expect(byIdB.get(paper3.projectPaperId)?.myReadingStatus).toBe("unread");

    // Filter readingStatus: "reviewed" for User A vs User B
    const userAReviewed = await listProjectPapers(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { readingStatus: "reviewed" },
      client,
    );
    expect(userAReviewed.items.map((i) => i.projectPaperId)).toEqual([
      paper1.projectPaperId,
    ]);

    const userBReviewed = await listProjectPapers(
      PROJECT_1_ID,
      USER_B_ID,
      GROUP_1_ID,
      { readingStatus: "reviewed" },
      client,
    );
    expect(userBReviewed.items).toEqual([]);

    // Filter readingStatus: "unread" for User A (only paper3) vs User B (paper1 & paper3)
    const userAUnread = await listProjectPapers(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { readingStatus: "unread" },
      client,
    );
    expect(userAUnread.items.map((i) => i.projectPaperId)).toEqual([
      paper3.projectPaperId,
    ]);

    const userBUnread = await listProjectPapers(
      PROJECT_1_ID,
      USER_B_ID,
      GROUP_1_ID,
      { readingStatus: "unread" },
      client,
    );
    expect(
      userBUnread.items.map((i) => i.projectPaperId).sort(),
    ).toEqual([paper1.projectPaperId, paper3.projectPaperId].sort());

    // Filter in listAccessiblePapers as well
    const libAReading = await listAccessiblePapers(
      USER_A_ID,
      { readingStatus: "reading" },
      client,
    );
    expect(libAReading.items.map((i) => i.projectPaperId)).toEqual([
      paper2.projectPaperId,
    ]);

    const libAUnread = await listAccessiblePapers(
      USER_A_ID,
      { readingStatus: "unread" },
      client,
    );
    expect(libAUnread.items.map((i) => i.projectPaperId)).toEqual([
      paper3.projectPaperId,
    ]);
  });

  it("loads getProjectPaperDetail with full metadata, private myReadingStatus, threadCount, and enforces IDOR 404s", async () => {
    const state = createInitialState();
    const client = createMockClient(state);

    const paper1 = await addPaperToProject(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      {
        mode: "manual",
        title: "Byzantine Fault Tolerance",
        authors: "Miguel Castro, Barbara Liskov",
        year: 1999,
        venue: "OSDI",
        abstract: "Full abstract visible on detail workspace.",
        keywords: "bft, replication",
        localSummaryNote: "Compare view-change protocol",
        localTags: "bft, core",
      },
      client,
      client,
    );

    state.discussion_threads.push({
      id: globalThis.crypto.randomUUID(),
      project_id: PROJECT_1_ID,
      project_paper_id: paper1.projectPaperId,
      created_by_user_id: USER_A_ID,
      title: "View change latency",
    });

    await upsertReadingStatus(
      PROJECT_1_ID,
      paper1.projectPaperId,
      USER_A_ID,
      GROUP_1_ID,
      { status: "read" },
      client,
    );

    const detailA = await getProjectPaperDetail(
      PROJECT_1_ID,
      paper1.projectPaperId,
      USER_A_ID,
      GROUP_1_ID,
      client,
    );
    expect(detailA).toMatchObject({
      projectPaperId: paper1.projectPaperId,
      paperId: paper1.paperId,
      projectId: PROJECT_1_ID,
      projectTitle: "Distributed Consensus",
      groupId: GROUP_1_ID,
      groupName: "Systems Lab",
      myRole: "owner",
      title: "Byzantine Fault Tolerance",
      authors: ["Miguel Castro", "Barbara Liskov"],
      authorsSummary: "Miguel Castro, Barbara Liskov",
      abstract: "Full abstract visible on detail workspace.",
      year: 1999,
      venue: "OSDI",
      keywords: ["bft", "replication"],
      localSummaryNote: "Compare view-change protocol",
      localTags: ["bft", "core"],
      myReadingStatus: "read",
      threadCount: 1,
    });

    // User B (member in same group) sees member role and unread status
    const detailB = await getProjectPaperDetail(
      PROJECT_1_ID,
      paper1.projectPaperId,
      USER_B_ID,
      GROUP_1_ID,
      client,
    );
    expect(detailB.myRole).toBe("member");
    expect(detailB.myReadingStatus).toBe("unread");
    expect(detailB.threadCount).toBe(1);

    // Outsider -> uniform 404
    await expect(
      getProjectPaperDetail(
        PROJECT_1_ID,
        paper1.projectPaperId,
        OUTSIDER_ID,
        GROUP_1_ID,
        client,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    await expect(
      upsertReadingStatus(
        PROJECT_1_ID,
        paper1.projectPaperId,
        OUTSIDER_ID,
        GROUP_1_ID,
        { status: "reading" },
        client,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Mismatched expectedGroupId -> uniform 404
    await expect(
      getProjectPaperDetail(
        PROJECT_1_ID,
        paper1.projectPaperId,
        USER_A_ID,
        GROUP_2_ID,
        client,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    await expect(
      upsertReadingStatus(
        PROJECT_1_ID,
        paper1.projectPaperId,
        USER_A_ID,
        GROUP_2_ID,
        { status: "reading" },
        client,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Cross-project IDOR: Group 2 owner passing Project 2 with Group 1's projectPaperId -> 404
    await expect(
      getProjectPaperDetail(
        PROJECT_2_ID,
        paper1.projectPaperId,
        USER_B_ID,
        GROUP_2_ID,
        client,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    await expect(
      upsertReadingStatus(
        PROJECT_2_ID,
        paper1.projectPaperId,
        USER_B_ID,
        GROUP_2_ID,
        { status: "reviewed" },
        client,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Invalid UUIDs -> 404
    await expect(
      getProjectPaperDetail(
        PROJECT_1_ID,
        "invalid-uuid",
        USER_A_ID,
        GROUP_1_ID,
        client,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    await expect(
      upsertReadingStatus(
        PROJECT_1_ID,
        "invalid-uuid",
        USER_A_ID,
        GROUP_1_ID,
        { status: "read" },
        client,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  });
});
