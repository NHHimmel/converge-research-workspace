import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { ErrorState } from "@/components/layout/states";
import { Select } from "@/components/ui/field";
import { FilterForm } from "@/components/ui/filter-form";
import { uuidSchema } from "@/lib/validation/primitives";
import { getOptionalSessionUser } from "@/modules/auth/service";
import {
  listMySavedItems,
  listSavedItemFilterOptions,
} from "@/modules/saved-items/service";
import { SavedItemsList } from "@/app/(workspace)/saved/_components/saved-items-list";

export const dynamic = "force-dynamic";

interface SavedPageProps {
  searchParams: Promise<{
    category?: string;
    project?: string;
    projectId?: string;
  }>;
}

function buildSavedHref(params: {
  category?: string;
  project?: string;
}): string {
  const search = new URLSearchParams();
  if (params.category) {
    search.set("category", params.category);
  }
  if (params.project) {
    search.set("project", params.project);
  }
  const qs = search.toString();
  return qs ? `/saved?${qs}` : "/saved";
}

export default async function SavedPage({ searchParams }: SavedPageProps) {
  const session = await getOptionalSessionUser();
  if (!session) {
    redirect("/auth/signin?next=%2Fsaved");
  }

  const {
    category: rawCategory,
    project: rawProjectParam,
    projectId: rawProjectIdParam,
  } = await searchParams;

  const parsedCategory = uuidSchema.safeParse(rawCategory);
  const categoryFilter = parsedCategory.success
    ? parsedCategory.data
    : undefined;

  const parsedProject = uuidSchema.safeParse(
    rawProjectParam ?? rawProjectIdParam,
  );
  const projectFilter = parsedProject.success ? parsedProject.data : undefined;

  let itemsPage: Awaited<ReturnType<typeof listMySavedItems>> | null = null;
  let filterOptions: Awaited<
    ReturnType<typeof listSavedItemFilterOptions>
  > | null = null;
  let loadError = false;

  try {
    const [pageRes, optionsRes] = await Promise.all([
      listMySavedItems(session.userId, {
        ...(categoryFilter ? { categoryId: categoryFilter } : {}),
        ...(projectFilter ? { projectId: projectFilter } : {}),
        limit: 20,
      }),
      listSavedItemFilterOptions(session.userId),
    ]);
    itemsPage = pageRes;
    filterOptions = optionsRes;
  } catch {
    loadError = true;
  }

  const hasFilters = Boolean(categoryFilter || projectFilter);
  const categories = filterOptions?.categories ?? [];
  const projects = filterOptions?.projects ?? [];
  const totalSavedCount = filterOptions?.totalSavedCount ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Saved"
        description="Your private saved notes across all research projects."
        actions={
          <span className="inline-flex items-center rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-muted tabular-nums">
            {totalSavedCount} {totalSavedCount === 1 ? "saved note" : "saved notes"}
          </span>
        }
      />

      {!loadError && filterOptions ? (
        <section
          aria-label="Filter saved items"
          className="space-y-4 rounded-lg border border-border bg-surface p-4 shadow-2xs"
        >
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted">Category</p>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={buildSavedHref({ project: projectFilter })}
                aria-current={!categoryFilter ? "true" : undefined}
                className={[
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  !categoryFilter
                    ? "border-crimson bg-crimson text-white shadow-2xs"
                    : "border-border bg-canvas text-ink-secondary hover:border-border-strong hover:text-ink",
                ].join(" ")}
              >
                <span>All</span>
                <span
                  className={
                    !categoryFilter
                      ? "text-crimson-tint tabular-nums"
                      : "text-muted tabular-nums"
                  }
                >
                  ({totalSavedCount})
                </span>
              </Link>

              {categories.map((cat) => {
                const isActive = categoryFilter === cat.id;
                return (
                  <Link
                    key={cat.id}
                    href={buildSavedHref({
                      category: cat.id,
                      project: projectFilter,
                    })}
                    aria-current={isActive ? "true" : undefined}
                    className={[
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                      isActive
                        ? "border-crimson bg-crimson text-white shadow-2xs"
                        : "border-border bg-canvas text-ink-secondary hover:border-border-strong hover:text-ink",
                    ].join(" ")}
                  >
                    <span>{cat.name}</span>
                    <span
                      className={
                        isActive
                          ? "text-crimson-tint tabular-nums"
                          : "text-muted tabular-nums"
                      }
                    >
                      ({cat.savedItemCount})
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>

          <FilterForm
            action="/saved"
            submitLabel="Apply"
            pendingLabel="Filtering..."
            resetHref="/saved"
            hasFilters={hasFilters}
            className="flex flex-col gap-3 border-t border-border/70 pt-3 sm:flex-row sm:items-end"
          >
            {categoryFilter ? (
              <input type="hidden" name="category" value={categoryFilter} />
            ) : null}

            <div className="min-w-0 flex-1 sm:max-w-sm">
              <label
                htmlFor="saved-project-filter"
                className="mb-1 block text-xs font-medium text-muted"
              >
                Project
              </label>
              <Select
                key={projectFilter ?? "all"}
                id="saved-project-filter"
                name="project"
                defaultValue={projectFilter ?? ""}
              >
                <option value="">All projects</option>
                {projects.map((proj) => (
                  <option key={proj.projectId} value={proj.projectId}>
                    {proj.groupName} — {proj.projectTitle} ({proj.savedItemCount})
                  </option>
                ))}
              </Select>
            </div>
          </FilterForm>
        </section>
      ) : null}

      {loadError || !itemsPage ? (
        <ErrorState
          title="Unable to load saved items"
          description="Something went wrong while loading your saved notes. Please refresh and try again."
        />
      ) : (
        <SavedItemsList
          key={`${categoryFilter ?? ""}:${projectFilter ?? ""}`}
          initialItems={itemsPage.items}
          initialNextCursor={itemsPage.nextCursor}
          initialHasMore={itemsPage.hasMore}
          initialCategories={categories}
          activeCategoryId={categoryFilter}
          activeProjectId={projectFilter}
          hasFilters={hasFilters}
        />
      )}
    </div>
  );
}
