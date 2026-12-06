import { describe, expect, it, vi } from "vitest";
import type { AuthAndDbClientLike } from "@/lib/authz/guards";
import type { RateLimitRpcExecutor } from "@/lib/rate-limit/postgres";
import type { FetchLike } from "@/integrations/metadata/types";
import {
  handleResolvePaperRequest,
  METADATA_ONLY_NOTICE,
} from "@/modules/papers/resolve-handler";
import {
  addManualPaperSchema,
  listProjectPapersQuerySchema,
  resolvePaperInputSchema,
  updateProjectPaperSchema,
} from "@/modules/papers/schemas";
import {
  addPaperToProject,
  getProjectLinkedPaperKeys,
  listAccessiblePapers,
  listProjectPapers,
  listUserWritableProjects,
  matchesProjectPaperKeys,
  removePaperFromProject,
  updateProjectPaperNote,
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
  selectCalls: Array<{ table: string; columns: string }>;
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
    selectCalls: [],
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

function parseOrKeysetFilter(orExpr: string): FilterPredicate {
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

function parseReferencedPaperSearchOr(orExpr: string): FilterPredicate {
  // Matches `title.ilike."%term%",authors_text.ilike."%term%",doi.ilike."%term%",arxiv_id.ilike."%term%"`
  const match = /^title\.ilike\."%(.+?)%",/.exec(orExpr);
  if (!match) {
    return () => true;
  }
  const rawTerm = match[1]!
    .replace(/\\%/g, "%")
    .replace(/\\_/g, "_")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\")
    .toLowerCase();

  return (row) => {
    const paper = row.papers as Record<string, unknown> | undefined;
    if (!paper) {
      return false;
    }
    const fields = [paper.title, paper.authors_text, paper.doi, paper.arxiv_id];
    return fields.some(
      (val) => typeof val === "string" && val.toLowerCase().includes(rawTerm),
    );
  };
}

function createStatefulMockClient(state: MockDbState): PapersDbClient {
  let seq = 0;
  const nextIso = () => {
    seq += 1;
    return new Date(Date.UTC(2026, 11, 5, 12, 0, seq)).toISOString();
  };

  function makeQueryBuilder(table: TableName) {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let selectCols = "*";
    let payload: Record<string, unknown> | Record<string, unknown>[] | null = null;
    const predicates: FilterPredicate[] = [];
    const orders: Array<{ col: string; ascending: boolean }> = [];
    let limitCount: number | null = null;
    let expectSingle = false;
    let expectMaybeSingle = false;

    const execute = async (): Promise<{
      data: unknown;
      error: unknown;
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

          if (table === "papers") {
            if ("raw_provider_payload" in record) {
              return {
                data: null,
                error: { code: "42703", message: "raw_provider_payload does not exist" },
              };
            }
            const scope = record.visibility_scope;
            const ownerGroup = record.owner_group_id ?? null;
            const hasIdentifier = record.doi != null || record.arxiv_id != null;
            const validPublic =
              scope === "public_cached" && ownerGroup === null && hasIdentifier;
            const validPrivate =
              scope === "group_private" && ownerGroup !== null;
            if (!validPublic && !validPrivate) {
              return {
                data: null,
                error: {
                  code: "23514",
                  message: "chk_papers_visibility_scope violated",
                },
              };
            }
          }

          if (table === "project_papers") {
            const duplicate = tableRows.some(
              (r) =>
                r.project_id === record.project_id &&
                r.paper_id === record.paper_id,
            );
            if (duplicate) {
              return {
                data: null,
                error: {
                  code: "23505",
                  message: "duplicate key value violates unique constraint",
                },
              };
            }
          }

          if (table === "activity_events") {
            const allowedEvents = [
              "member_joined",
              "paper_added",
              "thread_created",
              "contribution_posted",
              "project_updated",
            ];
            if (!allowedEvents.includes(String(record.event_type))) {
              return {
                data: null,
                error: { code: "23514", message: "Invalid event_type" },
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
        const patch = (payload && !Array.isArray(payload) ? payload : {}) as Record<
          string,
          unknown
        >;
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
      state.selectCalls.push({ table, columns: selectCols });

      let rows = tableRows.map((r) => ({ ...r }));

      if (table === "project_papers" && selectCols.includes("papers!inner")) {
        rows = rows.flatMap((pp) => {
          const paper = state.papers.find((p) => p.id === pp.paper_id);
          if (!paper) {
            return [];
          }
          // Project out only requested fields on `papers` (explicitly omitting `abstract` when not selected)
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
      or(expr: string, opts?: { referencedTable?: string }) {
        if (opts?.referencedTable === "papers") {
          predicates.push(parseReferencedPaperSearchOr(expr));
        } else {
          predicates.push(parseOrKeysetFilter(expr));
        }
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
          | ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>)
          | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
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

describe("papers module schemas", () => {
  it("validates resolve, manual, update, and list query schemas", () => {
    expect(resolvePaperInputSchema.safeParse({ query: "  10.1000/xyz  " }).success).toBe(true);
    expect(resolvePaperInputSchema.safeParse({ query: "   " }).success).toBe(false);

    const manualOk = addManualPaperSchema.safeParse({
      mode: "manual",
      title: "  Raft Consensus  ",
      authors: "Diego Ongaro, John Ousterhout\nDiego Ongaro",
      year: "",
      venue: "USENIX ATC",
      canonicalUrl: "",
      doi: "",
      arxivId: "",
      keywords: "consensus, distributed systems",
      localSummaryNote: "  Key baseline paper  ",
      localTags: "core, consensus, Core",
    });
    expect(manualOk.success).toBe(true);
    if (manualOk.success) {
      expect(manualOk.data.title).toBe("Raft Consensus");
      expect(manualOk.data.authors).toEqual(["Diego Ongaro", "John Ousterhout"]);
      expect(manualOk.data.year).toBeNull();
      expect(manualOk.data.canonicalUrl).toBeNull();
      expect(manualOk.data.doi).toBeNull();
      expect(manualOk.data.localTags).toEqual(["core", "consensus"]);
      expect(manualOk.data.localSummaryNote).toBe("Key baseline paper");
    }

    expect(
      addManualPaperSchema.safeParse({
        mode: "manual",
        title: "Bad URL",
        canonicalUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      addManualPaperSchema.safeParse({
        mode: "manual",
        title: "Bad Year",
        year: "1200",
      }).success,
    ).toBe(false);

    expect(
      updateProjectPaperSchema.safeParse({
        localSummaryNote: "Updated",
        localTags: Array.from({ length: 11 }, (_, i) => `tag-${i}`),
      }).success,
    ).toBe(false);

    expect(
      listProjectPapersQuerySchema.safeParse({ limit: 51 }).success,
    ).toBe(false);
    expect(
      listProjectPapersQuerySchema.safeParse({ limit: 0 }).success,
    ).toBe(false);
  });
});

describe("papers module service", () => {
  it("supports canonical paper add, duplicate 409 conflict, and paper_added activity", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state);

    const publicPaperId = globalThis.crypto.randomUUID();
    state.papers.push({
      id: publicPaperId,
      visibility_scope: "public_cached",
      owner_group_id: null,
      doi: "10.1145/1234567.1234568",
      arxiv_id: null,
      canonical_url: "https://doi.org/10.1145/1234567.1234568",
      title: "Paxos Made Simple",
      authors: ["Leslie Lamport"],
      authors_text: "Leslie Lamport",
      abstract: "Confidential abstract that must never leak in list DTOs.",
      year: 2001,
      venue: "ACM SIGACT News",
      keywords: ["consensus"],
      metadata_source: "crossref",
      provider_record_id: "10.1145/1234567.1234568",
      metadata_verification_state: "provider_verified",
    });

    const added = await addPaperToProject(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      {
        mode: "canonical",
        paperId: publicPaperId,
        localSummaryNote: "Classic baseline",
        localTags: "consensus, foundational",
      },
      userClient,
      adminClient,
    );

    expect(added).toMatchObject({
      paperId: publicPaperId,
      projectId: PROJECT_1_ID,
      groupId: GROUP_1_ID,
      title: "Paxos Made Simple",
    });

    expect(state.activity_events).toHaveLength(1);
    expect(state.activity_events[0]).toMatchObject({
      group_id: GROUP_1_ID,
      project_id: PROJECT_1_ID,
      actor_user_id: USER_A_ID,
      event_type: "paper_added",
      entity_type: "project_paper",
      entity_id: added.projectPaperId,
      metadata: { title: "Paxos Made Simple" },
    });

    // Duplicate add to the same project returns 409 CONFLICT
    await expect(
      addPaperToProject(
        PROJECT_1_ID,
        USER_A_ID,
        GROUP_1_ID,
        { mode: "canonical", paperId: publicPaperId },
        userClient,
        adminClient,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
  });

  it("creates manual group_private papers bound to owner_group_id and blocks cross-group linking with 404", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state);

    const addedManual = await addPaperToProject(
      PROJECT_2_ID,
      USER_B_ID,
      GROUP_2_ID,
      {
        mode: "manual",
        title: "Internal Circuit Draft",
        authors: "Bob Researcher, Alice Collaborator",
        year: 2026,
        venue: "Workshop Draft",
        abstract: "Private draft abstract",
        canonicalUrl: "https://example.org/internal-draft",
        keywords: ["zk", "circuits"],
        localSummaryNote: "Check soundness lemma",
        localTags: "draft, priority",
      },
      userClient,
      adminClient,
    );

    const storedPaper = state.papers.find((p) => p.id === addedManual.paperId)!;
    expect(storedPaper).toBeDefined();
    expect(storedPaper.visibility_scope).toBe("group_private");
    expect(storedPaper.owner_group_id).toBe(GROUP_2_ID);
    expect(storedPaper.metadata_source).toBe("manual");
    expect(storedPaper.metadata_verification_state).toBe("manual_unverified");
    expect("raw_provider_payload" in storedPaper).toBe(false);

    // Group 1 member attempting to link Group 2's group_private paper must receive uniform 404
    await expect(
      addPaperToProject(
        PROJECT_1_ID,
        USER_A_ID,
        GROUP_1_ID,
        { mode: "canonical", paperId: addedManual.paperId },
        userClient,
        adminClient,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Same-group linking of a group_private paper into another project in Group 2 is allowed
    const project2bId = globalThis.crypto.randomUUID();
    state.projects.push({
      id: project2bId,
      group_id: GROUP_2_ID,
      created_by_user_id: USER_B_ID,
      title: "ZK Verification",
      status: "exploring",
    });

    const linkedSameGroup = await addPaperToProject(
      project2bId,
      USER_B_ID,
      GROUP_2_ID,
      { mode: "canonical", paperId: addedManual.paperId },
      userClient,
      adminClient,
    );
    expect(linkedSameGroup.paperId).toBe(addedManual.paperId);
  });

  it("enforces uniform 404 for non-members, mismatched expectedGroupId, and invalid UUIDs", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state);

    // Non-member (OUTSIDER_ID)
    await expect(
      listProjectPapers(PROJECT_1_ID, OUTSIDER_ID, GROUP_1_ID, {}, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    await expect(
      addPaperToProject(
        PROJECT_1_ID,
        OUTSIDER_ID,
        GROUP_1_ID,
        { mode: "manual", title: "Unauthorized" },
        userClient,
        adminClient,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Mismatched expectedGroupId (GROUP_2_ID passed for PROJECT_1_ID which belongs to GROUP_1_ID)
    await expect(
      listProjectPapers(PROJECT_1_ID, USER_A_ID, GROUP_2_ID, {}, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    await expect(
      addPaperToProject(
        PROJECT_1_ID,
        USER_A_ID,
        GROUP_2_ID,
        { mode: "manual", title: "Mismatched Group" },
        userClient,
        adminClient,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Invalid UUIDs
    await expect(
      listProjectPapers("not-a-uuid", USER_A_ID, GROUP_1_ID, {}, userClient),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    await expect(
      removePaperFromProject(
        PROJECT_1_ID,
        "not-a-uuid",
        USER_A_ID,
        GROUP_1_ID,
        userClient,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Writable projects strictly scoped to live group_members
    expect(await listUserWritableProjects(OUTSIDER_ID, userClient)).toEqual([]);
    const userAProjects = await listUserWritableProjects(USER_A_ID, userClient);
    expect(userAProjects).toEqual([
      {
        id: PROJECT_1_ID,
        groupId: GROUP_1_ID,
        groupName: "Systems Lab",
        title: "Distributed Consensus",
      },
    ]);
  });

  it("supports keyset pagination, search/verification filters, and omits abstract from list DTOs", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state);

    // Seed 5 papers into PROJECT_1_ID with distinct timestamps
    const addedIds: string[] = [];
    for (let i = 1; i <= 5; i += 1) {
      const pid = globalThis.crypto.randomUUID();
      state.papers.push({
        id: pid,
        visibility_scope: "public_cached",
        owner_group_id: null,
        doi: `10.1000/paper-${i}`,
        arxiv_id: i === 5 ? "2401.00005" : null,
        canonical_url: `https://doi.org/10.1000/paper-${i}`,
        title: i === 3 ? "Attention Is All You Need" : `Systems Paper ${i}`,
        authors:
          i === 1
            ? ["Author One", "Author Two", "Author Three", "Author Four"]
            : ["Author Alpha", "Author Beta"],
        authors_text:
          i === 1
            ? "Author One, Author Two, Author Three, Author Four"
            : "Author Alpha, Author Beta",
        abstract: `Long abstract ${i} that must never appear in list DTOs.`,
        year: 2020 + i,
        venue: "NeurIPS",
        keywords: [],
        metadata_source: i === 5 ? "arxiv" : "crossref",
        provider_record_id: `10.1000/paper-${i}`,
        metadata_verification_state:
          i % 2 === 0 ? "partial_unverified" : "provider_verified",
      });

      const res = await addPaperToProject(
        PROJECT_1_ID,
        USER_A_ID,
        GROUP_1_ID,
        { mode: "canonical", paperId: pid },
        userClient,
        adminClient,
      );
      addedIds.push(res.projectPaperId);
    }

    // Also seed 1 paper in Group 2 to verify listAccessiblePapers never leaks it to USER_A_ID
    await addPaperToProject(
      PROJECT_2_ID,
      USER_B_ID,
      GROUP_2_ID,
      { mode: "manual", title: "Secret Group 2 Paper", abstract: "Hidden" },
      userClient,
      adminClient,
    );

    // Page 1 (limit 2)
    const page1 = await listProjectPapers(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { limit: 2 },
      userClient,
    );
    expect(page1.items).toHaveLength(2);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toBeTruthy();

    // Verify compact projection: "abstract" must NOT exist on any item or in SQL select
    // Also verify default reading progress & thread count hydration
    for (const item of page1.items) {
      expect("abstract" in item).toBe(false);
      expect(item.myReadingStatus).toBe("unread");
      expect(item.threadCount).toBe(0);
    }
    const projectPaperSelects = state.selectCalls.filter(
      (call) => call.table === "project_papers",
    );
    expect(projectPaperSelects.length).toBeGreaterThan(0);
    for (const call of projectPaperSelects) {
      expect(call.columns).not.toContain("abstract");
    }

    // Page 2 (limit 2)
    const page2 = await listProjectPapers(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { limit: 2, cursor: page1.nextCursor ?? undefined },
      userClient,
    );
    expect(page2.items).toHaveLength(2);
    expect(page2.hasMore).toBe(true);
    expect(page2.nextCursor).toBeTruthy();

    // Page 3 (limit 2 -> remaining 1)
    const page3 = await listProjectPapers(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { limit: 2, cursor: page2.nextCursor ?? undefined },
      userClient,
    );
    expect(page3.items).toHaveLength(1);
    expect(page3.hasMore).toBe(false);
    expect(page3.nextCursor).toBeNull();

    const allPaginatedIds = [
      ...page1.items,
      ...page2.items,
      ...page3.items,
    ].map((item) => item.projectPaperId);
    expect(allPaginatedIds).toEqual([...addedIds].reverse());

    // Check authorsSummary truncation ("et al." when > 3 authors)
    const fourAuthorPaper = page3.items[0]!;
    expect(fourAuthorPaper.authorsSummary).toBe(
      "Author One, Author Two, Author Three et al.",
    );

    // Search filter `q` and `verification` filter
    const filteredByTitle = await listProjectPapers(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { q: "attention" },
      userClient,
    );
    expect(filteredByTitle.items).toHaveLength(1);
    expect(filteredByTitle.items[0]!.title).toBe("Attention Is All You Need");

    const filteredByArxivAndVerif = await listProjectPapers(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { q: "2401.00005", verification: "provider_verified" },
      userClient,
    );
    expect(filteredByArxivAndVerif.items).toHaveLength(1);
    expect(filteredByArxivAndVerif.items[0]!.arxivId).toBe("2401.00005");

    // listAccessiblePapers only returns Group 1 papers for USER_A_ID and omits abstract
    const accessible = await listAccessiblePapers(
      USER_A_ID,
      { limit: 20 },
      userClient,
    );
    expect(accessible.items).toHaveLength(5);
    for (const item of accessible.items) {
      expect("abstract" in item).toBe(false);
      expect(item.groupId).toBe(GROUP_1_ID);
      expect(item.myReadingStatus).toBe("unread");
      expect(item.threadCount).toBe(0);
    }

    // Filtering listAccessiblePapers to another group's projectId returns empty
    const crossProjectFilter = await listAccessiblePapers(
      USER_A_ID,
      { projectId: PROJECT_2_ID },
      userClient,
    );
    expect(crossProjectFilter).toEqual({
      items: [],
      nextCursor: null,
      hasMore: false,
    });
  });

  it("enforces authorization and scoping for updateProjectPaperNote and removePaperFromProject", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state);

    const added = await addPaperToProject(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      { mode: "manual", title: "Note Test Paper" },
      userClient,
      adminClient,
    );

    // Outsider and mismatched group are rejected with uniform 404
    await expect(
      updateProjectPaperNote(
        PROJECT_1_ID,
        added.projectPaperId,
        OUTSIDER_ID,
        GROUP_1_ID,
        { localSummaryNote: "Hack", localTags: ["x"] },
        userClient,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    await expect(
      updateProjectPaperNote(
        PROJECT_1_ID,
        added.projectPaperId,
        USER_A_ID,
        GROUP_2_ID,
        { localSummaryNote: "Mismatch", localTags: [] },
        userClient,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Valid member update succeeds
    const updated = await updateProjectPaperNote(
      PROJECT_1_ID,
      added.projectPaperId,
      USER_A_ID,
      GROUP_1_ID,
      { localSummaryNote: "Updated summary", localTags: "systems, ml" },
      userClient,
    );
    expect(updated.localSummaryNote).toBe("Updated summary");
    expect(updated.localTags).toEqual(["systems", "ml"]);

    // Cross-project removal using PROJECT_2_ID (USER_B_ID) with Group 1 projectPaperId fails with 404
    await expect(
      removePaperFromProject(
        PROJECT_2_ID,
        added.projectPaperId,
        USER_B_ID,
        GROUP_2_ID,
        userClient,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Outsider removal fails with 404
    await expect(
      removePaperFromProject(
        PROJECT_1_ID,
        added.projectPaperId,
        OUTSIDER_ID,
        GROUP_1_ID,
        userClient,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Valid removal succeeds and second removal returns 404
    const removed = await removePaperFromProject(
      PROJECT_1_ID,
      added.projectPaperId,
      USER_A_ID,
      GROUP_1_ID,
      userClient,
    );
    expect(removed).toEqual({
      removed: true,
      projectPaperId: added.projectPaperId,
      projectId: PROJECT_1_ID,
      groupId: GROUP_1_ID,
    });

    await expect(
      removePaperFromProject(
        PROJECT_1_ID,
        added.projectPaperId,
        USER_A_ID,
        GROUP_1_ID,
        userClient,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  });
});

function createAuthClient(userId: string | null): AuthAndDbClientLike {
  return {
    auth: {
      async getUser() {
        return {
          data: {
            user: userId ? { id: userId, email: "researcher@university.edu" } : null,
          },
          error: null,
        };
      },
    },
    from() {
      return {
        select() {
          return {
            eq() {
              return this;
            },
            async maybeSingle() {
              return { data: null, error: null };
            },
          };
        },
      };
    },
  };
}

function makeResolveRequest(
  body: string | Record<string, unknown>,
  options: { origin?: string } = {},
): Request {
  const origin = options.origin ?? "http://localhost:3000";
  return new Request("http://localhost:3000/api/v1/papers/resolve", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/v1/papers/resolve handler", () => {
  const allowRateLimit: RateLimitRpcExecutor = async () => ({
    data: {
      allowed: true,
      remaining: 14,
      reset_at: "2026-12-05T12:01:00.000Z",
    },
    error: null,
  });

  it("rejects cross-origin requests with 403 FORBIDDEN", async () => {
    const req = makeResolveRequest(
      { query: "10.1145/12345" },
      { origin: "https://evil.example" },
    );

    const res = await handleResolvePaperRequest(req, {
      allowedOrigin: "http://localhost:3000",
      requireSessionOpts: { client: createAuthClient(USER_A_ID) },
      rateLimitExecutor: allowRateLimit,
    });

    expect(res.status).toBe(403);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("FORBIDDEN");
  });

  it("rejects unauthenticated requests with 401 UNAUTHENTICATED", async () => {
    const req = makeResolveRequest({ query: "10.1145/12345" });

    const res = await handleResolvePaperRequest(req, {
      allowedOrigin: "http://localhost:3000",
      requireSessionOpts: { client: createAuthClient(null) },
      rateLimitExecutor: allowRateLimit,
    });

    expect(res.status).toBe(401);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("UNAUTHENTICATED");
  });

  it("enforces rate limit with 429 RATE_LIMITED and Retry-After header", async () => {
    const denyRateLimit: RateLimitRpcExecutor = async () => ({
      data: {
        allowed: false,
        remaining: 0,
        retry_after_seconds: 42,
      },
      error: null,
    });

    const req = makeResolveRequest({ query: "10.1145/12345" });
    const res = await handleResolvePaperRequest(req, {
      allowedOrigin: "http://localhost:3000",
      requireSessionOpts: { client: createAuthClient(USER_A_ID) },
      rateLimitExecutor: denyRateLimit,
    });

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("RATE_LIMITED");
  });

  it("returns 400 VALIDATION_ERROR on invalid JSON or empty query", async () => {
    const badJsonReq = makeResolveRequest("{not-valid-json");
    const badJsonRes = await handleResolvePaperRequest(badJsonReq, {
      allowedOrigin: "http://localhost:3000",
      requireSessionOpts: { client: createAuthClient(USER_A_ID) },
      rateLimitExecutor: allowRateLimit,
    });
    expect(badJsonRes.status).toBe(400);

    const emptyQueryReq = makeResolveRequest({ query: "   " });
    const emptyQueryRes = await handleResolvePaperRequest(emptyQueryReq, {
      allowedOrigin: "http://localhost:3000",
      requireSessionOpts: { client: createAuthClient(USER_A_ID) },
      rateLimitExecutor: allowRateLimit,
    });
    expect(emptyQueryRes.status).toBe(400);
    const json = (await emptyQueryRes.json()) as { error: { code: string } };
    expect(json.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns fallback_manual with zero outbound fetch on SSRF/unrecognized URLs", async () => {
    const fetchSpy = vi.fn<FetchLike>();
    const req = makeResolveRequest({
      query: "http://169.254.169.254/latest/meta-data",
    });

    const res = await handleResolvePaperRequest(req, {
      allowedOrigin: "http://localhost:3000",
      requireSessionOpts: { client: createAuthClient(USER_A_ID) },
      rateLimitExecutor: allowRateLimit,
      metadataDeps: { fetchImpl: fetchSpy },
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Vary")).toBe("Cookie");
    expect(res.headers.get("X-Request-Id")).toMatch(/^req_/);

    const json = (await res.json()) as {
      status: string;
      cached: boolean;
      paperId: string | null;
      metadata: { canonicalUrl?: string | null };
      warnings: string[];
      notice: string;
    };
    expect(json.status).toBe("fallback_manual");
    expect(json.cached).toBe(false);
    expect(json.paperId).toBeNull();
    expect(json.metadata.canonicalUrl).toBe(
      "http://169.254.169.254/latest/meta-data",
    );
    expect(json.warnings).toContain("UNRECOGNIZED_URL_MANUAL_REQUIRED");
    expect(json.notice).toBe(METADATA_ONLY_NOTICE);
  });

  it("returns 200 resolved metadata with notice and private no-store headers", async () => {
    const paperId = globalThis.crypto.randomUUID();
    const req = makeResolveRequest({ query: "https://arxiv.org/abs/2401.00001" });

    const res = await handleResolvePaperRequest(req, {
      allowedOrigin: "http://localhost:3000",
      requireSessionOpts: { client: createAuthClient(USER_A_ID) },
      rateLimitExecutor: allowRateLimit,
      resolveMetadata: async () => ({
        status: "resolved",
        cached: true,
        paperId,
        metadata: {
          title: "Scaling Laws for Neural Language Models",
          arxivId: "2401.00001",
          metadataSource: "arxiv",
          metadataVerificationState: "provider_verified",
        },
        warnings: [],
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Vary")).toBe("Cookie");
    expect(res.headers.get("X-Request-Id")).toMatch(/^req_/);

    const json = (await res.json()) as {
      status: string;
      cached: boolean;
      paperId: string | null;
      metadata: { title?: string };
      warnings: string[];
      notice: string;
    };
    expect(json).toEqual({
      status: "resolved",
      cached: true,
      paperId,
      alreadyInProject: false,
      metadata: {
        title: "Scaling Laws for Neural Language Models",
        arxivId: "2401.00001",
        metadataSource: "arxiv",
        metadataVerificationState: "provider_verified",
      },
      candidates: [],
      warnings: [],
      notice: METADATA_ONLY_NOTICE,
    });
  });

  it("returns 200 candidates for title_search queries with notice, rate limiting, and XSS stripping", async () => {
    const req = makeResolveRequest({
      query: "PagedAttention: Efficient Memory Management",
    });

    const res = await handleResolvePaperRequest(req, {
      allowedOrigin: "http://localhost:3000",
      requireSessionOpts: { client: createAuthClient(USER_A_ID) },
      rateLimitExecutor: allowRateLimit,
      metadataDeps: {
        fetchImpl: vi.fn<FetchLike>(async (input) => {
          const url = String(input);
          if (url.startsWith("https://api.openalex.org/works?search=")) {
            return new Response(
              JSON.stringify({
                results: [
                  {
                    id: "https://openalex.org/W1",
                    doi: "https://doi.org/10.1145/3600006.3613165",
                    title:
                      "<script>alert(1)</script>PagedAttention: Efficient Memory Management",
                    publication_year: 2023,
                    authorships: [{ author: { display_name: "Woosuk Kwon" } }],
                    primary_location: {
                      landing_page_url:
                        "https://dl.acm.org/doi/10.1145/3600006.3613165",
                      source: { display_name: "SOSP" },
                    },
                  },
                ],
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response("{}", { status: 404 });
        }),
      },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const json = (await res.json()) as {
      status: string;
      paperId: string | null;
      metadata: { title?: string };
      candidates: Array<{ metadata: { title: string; doi: string | null } }>;
      notice: string;
    };

    expect(json.status).toBe("candidates");
    expect(json.paperId).toBeNull();
    expect(json.metadata).toEqual({
      title: "PagedAttention: Efficient Memory Management",
    });
    expect(json.candidates).toHaveLength(1);
    expect(json.candidates[0]?.metadata.title).toBe(
      "PagedAttention: Efficient Memory Management",
    );
    expect(json.candidates[0]?.metadata.doi).toBe("10.1145/3600006.3613165");
    expect(json.notice).toBe(METADATA_ONLY_NOTICE);
  });

  it("marks alreadyInProject on title-search candidates and single resolved papers, and enforces cross-group 404", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);

    const existingDoiPaperId = globalThis.crypto.randomUUID();
    const existingArxivPaperId = globalThis.crypto.randomUUID();
    const existingTitlePaperId = globalThis.crypto.randomUUID();
    const otherProjectPaperId = globalThis.crypto.randomUUID();

    state.papers.push(
      {
        id: existingDoiPaperId,
        visibility_scope: "public_cached",
        owner_group_id: null,
        doi: "10.1145/3600006.3613165",
        arxiv_id: null,
        canonical_url: "https://doi.org/10.1145/3600006.3613165",
        title: "PagedAttention: Efficient Memory Management",
        authors: [{ name: "Woosuk Kwon" }],
        authors_text: "Woosuk Kwon",
        abstract: null,
        year: 2023,
        venue: "SOSP",
        keywords: [],
        metadata_source: "openalex",
        provider_record_id: "W1",
        metadata_verification_state: "provider_verified",
        external_fetched_at: "2026-12-05T10:00:00.000Z",
      },
      {
        id: existingArxivPaperId,
        visibility_scope: "public_cached",
        owner_group_id: null,
        doi: null,
        arxiv_id: "2309.06180v1",
        canonical_url: "https://arxiv.org/abs/2309.06180v1",
        title: "vLLM Serving Paper",
        authors: [{ name: "Woosuk Kwon" }],
        authors_text: "Woosuk Kwon",
        abstract: null,
        year: 2023,
        venue: "arXiv",
        keywords: [],
        metadata_source: "arxiv",
        provider_record_id: "2309.06180v1",
        metadata_verification_state: "provider_verified",
        external_fetched_at: "2026-12-05T10:00:00.000Z",
      },
      {
        id: existingTitlePaperId,
        visibility_scope: "group_private",
        owner_group_id: GROUP_1_ID,
        doi: null,
        arxiv_id: null,
        canonical_url: null,
        title: "Attention Is All You Need",
        authors: [{ name: "Ashish Vaswani" }],
        authors_text: "Ashish Vaswani",
        abstract: null,
        year: 2017,
        venue: "NeurIPS",
        keywords: [],
        metadata_source: "manual",
        provider_record_id: null,
        metadata_verification_state: "manual_unverified",
        external_fetched_at: null,
      },
      {
        id: otherProjectPaperId,
        visibility_scope: "public_cached",
        owner_group_id: null,
        doi: "10.1000/other-group-paper",
        arxiv_id: null,
        canonical_url: "https://doi.org/10.1000/other-group-paper",
        title: "Zero Knowledge Proofs",
        authors: [],
        authors_text: "",
        abstract: null,
        year: 2024,
        venue: null,
        keywords: [],
        metadata_source: "crossref",
        provider_record_id: "10.1000/other-group-paper",
        metadata_verification_state: "provider_verified",
        external_fetched_at: "2026-12-05T10:00:00.000Z",
      },
    );

    state.project_papers.push(
      {
        id: globalThis.crypto.randomUUID(),
        project_id: PROJECT_1_ID,
        paper_id: existingDoiPaperId,
        added_by_user_id: USER_A_ID,
        local_summary_note: null,
        local_tags: [],
        created_at: "2026-12-05T10:00:00.000Z",
        updated_at: "2026-12-05T10:00:00.000Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        project_id: PROJECT_1_ID,
        paper_id: existingArxivPaperId,
        added_by_user_id: USER_A_ID,
        local_summary_note: null,
        local_tags: [],
        created_at: "2026-12-05T10:01:00.000Z",
        updated_at: "2026-12-05T10:01:00.000Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        project_id: PROJECT_1_ID,
        paper_id: existingTitlePaperId,
        added_by_user_id: USER_A_ID,
        local_summary_note: null,
        local_tags: [],
        created_at: "2026-12-05T10:02:00.000Z",
        updated_at: "2026-12-05T10:02:00.000Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        project_id: PROJECT_2_ID,
        paper_id: otherProjectPaperId,
        added_by_user_id: USER_B_ID,
        local_summary_note: null,
        local_tags: [],
        created_at: "2026-12-05T10:03:00.000Z",
        updated_at: "2026-12-05T10:03:00.000Z",
      },
    );

    const keys = await getProjectLinkedPaperKeys(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      userClient,
    );
    expect(
      matchesProjectPaperKeys({ doi: "DOI: 10.1145/3600006.3613165" }, keys),
    ).toBe(true);
    expect(
      matchesProjectPaperKeys({ arxivId: "2309.06180v2" }, keys),
    ).toBe(true);
    expect(
      matchesProjectPaperKeys({ title: "  attention is all you need! " }, keys),
    ).toBe(true);
    expect(
      matchesProjectPaperKeys({ doi: "10.1000/other-group-paper" }, keys),
    ).toBe(false);

    // 1. Title search candidates include alreadyInProject flags
    const searchReq = makeResolveRequest({
      query: "Memory Management",
      projectId: PROJECT_1_ID,
    });
    const searchRes = await handleResolvePaperRequest(searchReq, {
      allowedOrigin: "http://localhost:3000",
      requireSessionOpts: { client: createAuthClient(USER_A_ID) },
      rateLimitExecutor: allowRateLimit,
      dbClient: userClient,
      resolveMetadata: async () => ({
        status: "candidates",
        cached: false,
        metadata: { title: "Memory Management" },
        candidates: [
          {
            metadata: {
              doi: "10.1145/3600006.3613165",
              arxivId: null,
              canonicalUrl: null,
              title: "Different Title Same DOI",
              authors: [],
              authorsText: "",
              abstract: null,
              year: 2023,
              venue: "SOSP",
              keywords: [],
              metadataSource: "openalex",
              providerRecordId: "W1",
              metadataVerificationState: "provider_verified",
            },
          },
          {
            metadata: {
              doi: null,
              arxivId: "2309.06180v2",
              canonicalUrl: null,
              title: "vLLM Serving Paper v2",
              authors: [],
              authorsText: "",
              abstract: null,
              year: 2023,
              venue: "arXiv",
              keywords: [],
              metadataSource: "semantic_scholar",
              providerRecordId: "S2-1",
              metadataVerificationState: "provider_verified",
            },
          },
          {
            metadata: {
              doi: null,
              arxivId: null,
              canonicalUrl: null,
              title: "Attention Is All You Need!",
              authors: [],
              authorsText: "",
              abstract: null,
              year: 2017,
              venue: "NeurIPS",
              keywords: [],
              metadataSource: "crossref",
              providerRecordId: null,
              metadataVerificationState: "partial_unverified",
            },
          },
          {
            metadata: {
              doi: "10.1000/other-group-paper",
              arxivId: null,
              canonicalUrl: null,
              title: "Zero Knowledge Proofs",
              authors: [],
              authorsText: "",
              abstract: null,
              year: 2024,
              venue: "Crypto",
              keywords: [],
              metadataSource: "openalex",
              providerRecordId: "W4",
              metadataVerificationState: "provider_verified",
            },
          },
        ],
        warnings: [],
      }),
    });

    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as {
      status: string;
      alreadyInProject: boolean;
      candidates: Array<{ alreadyInProject: boolean }>;
    };
    expect(searchJson.status).toBe("candidates");
    expect(searchJson.alreadyInProject).toBe(false);
    expect(searchJson.candidates.map((c) => c.alreadyInProject)).toEqual([
      true,
      true,
      true,
      false,
    ]);

    // 2. Single resolved paper returns alreadyInProject: true when already linked
    const resolvedReq = makeResolveRequest({
      query: "10.1145/3600006.3613165",
      projectId: PROJECT_1_ID,
    });
    const resolvedRes = await handleResolvePaperRequest(resolvedReq, {
      allowedOrigin: "http://localhost:3000",
      requireSessionOpts: { client: createAuthClient(USER_A_ID) },
      rateLimitExecutor: allowRateLimit,
      dbClient: userClient,
      resolveMetadata: async () => ({
        status: "resolved",
        cached: true,
        paperId: existingDoiPaperId,
        metadata: {
          doi: "10.1145/3600006.3613165",
          title: "PagedAttention: Efficient Memory Management",
          metadataSource: "openalex",
          metadataVerificationState: "provider_verified",
        },
        warnings: [],
      }),
    });
    expect(resolvedRes.status).toBe(200);
    const resolvedJson = (await resolvedRes.json()) as {
      alreadyInProject: boolean;
    };
    expect(resolvedJson.alreadyInProject).toBe(true);

    // 3. Cross-group projectId returns 404 NOT_FOUND without leaking membership
    const idorReq = makeResolveRequest({
      query: "Memory Management",
      projectId: PROJECT_2_ID,
    });
    const idorRes = await handleResolvePaperRequest(idorReq, {
      allowedOrigin: "http://localhost:3000",
      requireSessionOpts: { client: createAuthClient(USER_A_ID) },
      rateLimitExecutor: allowRateLimit,
      dbClient: userClient,
    });
    expect(idorRes.status).toBe(404);
  });

  it("rejects duplicate canonical and manual adds with 409 CONFLICT without creating orphaned papers", async () => {
    const state = createInitialState();
    const userClient = createStatefulMockClient(state);
    const adminClient = createStatefulMockClient(state);

    const added = await addPaperToProject(
      PROJECT_1_ID,
      USER_A_ID,
      GROUP_1_ID,
      {
        mode: "manual",
        title: "PagedAttention: Efficient Memory Management",
        doi: "10.1145/3600006.3613165",
        arxivId: "2309.06180v1",
      },
      userClient,
      adminClient,
    );

    const paperCountAfterAdd = state.papers.length;
    const linkCountAfterAdd = state.project_papers.length;

    // Duplicate canonical add -> 409 CONFLICT
    await expect(
      addPaperToProject(
        PROJECT_1_ID,
        USER_A_ID,
        GROUP_1_ID,
        { mode: "canonical", paperId: added.paperId },
        userClient,
        adminClient,
      ),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      status: 409,
      message: "This paper is already in the project",
    });

    // Duplicate manual add matching by normalized title / arXiv version -> 409 CONFLICT
    await expect(
      addPaperToProject(
        PROJECT_1_ID,
        USER_A_ID,
        GROUP_1_ID,
        {
          mode: "manual",
          title: "pagedattention efficient memory management!",
          arxivId: "2309.06180v2",
        },
        userClient,
        adminClient,
      ),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      status: 409,
      message: "This paper is already in the project",
    });

    // Ensure no orphaned paper or project_paper rows were inserted
    expect(state.papers.length).toBe(paperCountAfterAdd);
    expect(state.project_papers.length).toBe(linkCountAfterAdd);
  });
});
