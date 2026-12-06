import { beforeEach, describe, expect, it, vi } from "vitest";
import { conflictError } from "@/lib/errors";

const {
  revalidatePathMock,
  requireSessionMock,
  toggleUpvoteMock,
  createCategoryMock,
  saveItemMock,
  updateSavedItemMock,
  removeSavedItemMock,
} = vi.hoisted(() => ({
  revalidatePathMock: vi.fn(),
  requireSessionMock: vi.fn(),
  toggleUpvoteMock: vi.fn(),
  createCategoryMock: vi.fn(),
  saveItemMock: vi.fn(),
  updateSavedItemMock: vi.fn(),
  removeSavedItemMock: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
}));

vi.mock("@/lib/authz/guards", () => ({
  requireSession: requireSessionMock,
}));

vi.mock("@/modules/discussions/service", async () => {
  const actual = await vi.importActual<
    typeof import("@/modules/discussions/service")
  >("@/modules/discussions/service");
  return {
    ...actual,
    toggleUpvote: toggleUpvoteMock,
  };
});

vi.mock("@/modules/saved-items/service", async () => {
  const actual = await vi.importActual<
    typeof import("@/modules/saved-items/service")
  >("@/modules/saved-items/service");
  return {
    ...actual,
    createCategory: createCategoryMock,
    saveItem: saveItemMock,
    updateSavedItem: updateSavedItemMock,
    removeSavedItem: removeSavedItemMock,
  };
});

import { toggleUpvoteAction } from "@/modules/discussions/actions";
import {
  createCategoryAction,
  removeSavedItemAction,
  saveItemAction,
  updateSavedItemAction,
} from "@/modules/saved-items/actions";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "aaaa1111-1111-4111-8111-111111111111";
const PROJECT_ID = "cccc1111-1111-4111-8111-111111111111";
const PROJECT_PAPER_ID = "ffff1111-1111-4111-8111-111111111111";
const THREAD_ID = "77771111-1111-4111-8111-111111111111";
const CONTRIBUTION_ID = "88881111-1111-4111-8111-111111111111";
const CATEGORY_ID = "99991111-1111-4111-8111-111111111111";
const SAVED_ITEM_ID = "55551111-1111-4111-8111-111111111111";

const SAMPLE_SAVED_DTO = {
  id: SAVED_ITEM_ID,
  projectId: PROJECT_ID,
  projectTitle: "Distributed Consensus",
  groupId: GROUP_ID,
  groupName: "Systems Lab",
  sourceContributionId: CONTRIBUTION_ID,
  threadId: THREAD_ID,
  threadTitle: "Leader Election Safety",
  projectPaperId: PROJECT_PAPER_ID,
  paperId: "eeee1111-1111-4111-8111-111111111111",
  paperTitle: "Raft",
  categoryId: CATEGORY_ID,
  categoryName: "Research Gap",
  title: "Partition recovery gap",
  summary: "Explore randomized backoff.",
  sourceAuthorDisplayName: "Alice Turing",
  sourceContributionType: "research_gap_candidate" as const,
  sourceEpistemicRole: "hypothesis" as const,
  sourceAnchor: {
    pageNumber: 12,
    sectionLabel: "6.3",
    figureOrTableLabel: null,
  },
  isSourceDeleted: false,
  createdAt: "2026-12-06T12:00:00.000Z",
  updatedAt: "2026-12-06T12:00:00.000Z",
};

describe("mutation server actions - revalidatePath & error handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSessionMock.mockResolvedValue({ userId: USER_ID });
  });

  it("toggleUpvoteAction invokes revalidatePath across paper, discussions, project, /saved, and /dashboard", async () => {
    toggleUpvoteMock.mockResolvedValueOnce({
      upvoted: true,
      upvoteCount: 1,
      contributionId: CONTRIBUTION_ID,
      groupId: GROUP_ID,
      projectId: PROJECT_ID,
      projectPaperId: PROJECT_PAPER_ID,
      threadId: THREAD_ID,
    });

    const res = await toggleUpvoteAction({
      groupId: GROUP_ID,
      projectId: PROJECT_ID,
      contributionId: CONTRIBUTION_ID,
    });

    expect(res).toEqual({
      ok: true,
      data: {
        upvoted: true,
        upvoteCount: 1,
        contributionId: CONTRIBUTION_ID,
      },
      message: "Upvoted.",
    });

    const calledPaths = revalidatePathMock.mock.calls.map((c) => c[0]);
    expect(calledPaths).toContain(
      `/groups/${GROUP_ID}/projects/${PROJECT_ID}/papers/${PROJECT_PAPER_ID}`,
    );
    expect(calledPaths).toContain(
      `/groups/${GROUP_ID}/projects/${PROJECT_ID}/discussions`,
    );
    expect(calledPaths).toContain(`/groups/${GROUP_ID}/projects/${PROJECT_ID}`);
    expect(calledPaths).toContain("/saved");
    expect(calledPaths).toContain("/dashboard");
  });

  it("createCategoryAction invokes revalidatePath and surfaces CONFLICT fieldErrors on duplicate", async () => {
    createCategoryMock.mockResolvedValueOnce({
      id: CATEGORY_ID,
      name: "Baselines",
      isDefault: false,
      sortOrder: 100,
      createdAt: "2026-12-06T12:00:00.000Z",
      updatedAt: "2026-12-06T12:00:00.000Z",
    });

    const res = await createCategoryAction({
      name: "Baselines",
      groupId: GROUP_ID,
      projectId: PROJECT_ID,
      projectPaperId: PROJECT_PAPER_ID,
    });

    expect(res.ok).toBe(true);
    const calledPaths = revalidatePathMock.mock.calls.map((c) => c[0]);
    expect(calledPaths).toContain("/saved");
    expect(calledPaths).toContain("/dashboard");
    expect(calledPaths).toContain(`/groups/${GROUP_ID}/projects/${PROJECT_ID}`);
    expect(calledPaths).toContain(
      `/groups/${GROUP_ID}/projects/${PROJECT_ID}/papers/${PROJECT_PAPER_ID}`,
    );

    // Duplicate error does NOT invoke revalidatePath
    revalidatePathMock.mockClear();
    createCategoryMock.mockRejectedValueOnce(
      conflictError("A category with that name already exists.", {
        name: ["A category with that name already exists."],
      }),
    );

    const dupRes = await createCategoryAction({ name: "Baselines" });
    expect(dupRes).toEqual({
      ok: false,
      error: "A category with that name already exists.",
      fieldErrors: { name: ["A category with that name already exists."] },
      code: "CONFLICT",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("saveItemAction invokes revalidatePath on success (supports FormData and typed object)", async () => {
    saveItemMock.mockResolvedValueOnce(SAMPLE_SAVED_DTO);

    const formData = new FormData();
    formData.set("groupId", GROUP_ID);
    formData.set("projectId", PROJECT_ID);
    formData.set("contributionId", CONTRIBUTION_ID);
    formData.set("categoryId", CATEGORY_ID);
    formData.set("title", "Partition recovery gap");
    formData.set("summary", "Explore randomized backoff.");

    const res = await saveItemAction(formData);
    expect(res.ok).toBe(true);

    const calledPaths = revalidatePathMock.mock.calls.map((c) => c[0]);
    expect(calledPaths).toContain("/saved");
    expect(calledPaths).toContain("/dashboard");
    expect(calledPaths).toContain(`/groups/${GROUP_ID}/projects/${PROJECT_ID}`);
    expect(calledPaths).toContain(
      `/groups/${GROUP_ID}/projects/${PROJECT_ID}/discussions`,
    );
    expect(calledPaths).toContain(
      `/groups/${GROUP_ID}/projects/${PROJECT_ID}/papers/${PROJECT_PAPER_ID}`,
    );
  });

  it("updateSavedItemAction invokes revalidatePath on success", async () => {
    updateSavedItemMock.mockResolvedValueOnce(SAMPLE_SAVED_DTO);

    const res = await updateSavedItemAction({
      savedItemId: SAVED_ITEM_ID,
      categoryId: CATEGORY_ID,
      title: "Updated title",
      summary: "Updated summary",
    });

    expect(res.ok).toBe(true);
    const calledPaths = revalidatePathMock.mock.calls.map((c) => c[0]);
    expect(calledPaths).toContain("/saved");
    expect(calledPaths).toContain("/dashboard");
    expect(calledPaths).toContain(`/groups/${GROUP_ID}/projects/${PROJECT_ID}`);
    expect(calledPaths).toContain(
      `/groups/${GROUP_ID}/projects/${PROJECT_ID}/papers/${PROJECT_PAPER_ID}`,
    );
  });

  it("removeSavedItemAction invokes revalidatePath on success and rejects invalid UUID without calling service", async () => {
    removeSavedItemMock.mockResolvedValueOnce({
      deleted: true,
      savedItemId: SAVED_ITEM_ID,
      projectId: PROJECT_ID,
      groupId: GROUP_ID,
      projectPaperId: PROJECT_PAPER_ID,
      sourceContributionId: CONTRIBUTION_ID,
    });

    const res = await removeSavedItemAction({ savedItemId: SAVED_ITEM_ID });
    expect(res.ok).toBe(true);

    const calledPaths = revalidatePathMock.mock.calls.map((c) => c[0]);
    expect(calledPaths).toContain("/saved");
    expect(calledPaths).toContain("/dashboard");
    expect(calledPaths).toContain(`/groups/${GROUP_ID}/projects/${PROJECT_ID}`);
    expect(calledPaths).toContain(
      `/groups/${GROUP_ID}/projects/${PROJECT_ID}/papers/${PROJECT_PAPER_ID}`,
    );

    revalidatePathMock.mockClear();
    const invalidRes = await removeSavedItemAction({ savedItemId: "bad-id" });
    expect(invalidRes.ok).toBe(false);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});
