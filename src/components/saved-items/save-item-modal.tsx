"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { Button } from "@/components/ui/button";
import {
  createCategoryAction,
  removeSavedItemAction,
  saveItemAction,
  updateSavedItemAction,
} from "@/modules/saved-items/actions";
import type {
  ContributionSavedItemDTO,
  RemoveSavedItemResult,
  SavedCategoryDTO,
  SavedItemDTO,
} from "@/modules/saved-items/types";

export interface SaveItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  groupId?: string;
  projectPaperId?: string;
  sourceContributionId: string;
  defaultSummary?: string;
  existingSavedItem: ContributionSavedItemDTO | null;
  categories: SavedCategoryDTO[];
  onCategoryCreated: (category: SavedCategoryDTO) => void;
  onSaved: (saved: SavedItemDTO) => void;
  onRemoved: (removed: RemoveSavedItemResult) => void;
}

function buildDefaultSummary(raw: string | undefined): string {
  if (!raw) {
    return "";
  }
  const trimmed = raw.trim();
  if (trimmed.length <= 300) {
    return trimmed;
  }
  return `${trimmed.slice(0, 297)}...`;
}

const CONTROL_CLASSES =
  "block w-full rounded-md border bg-surface text-sm text-ink placeholder:text-muted/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted";

function getControlClasses(hasError?: boolean): string {
  return [
    CONTROL_CLASSES,
    hasError
      ? "border-crimson focus-visible:outline-crimson"
      : "border-border hover:border-border-strong focus-visible:border-crimson focus-visible:outline-crimson",
  ].join(" ");
}

export function SaveItemModal({
  isOpen,
  onClose,
  projectId,
  groupId,
  projectPaperId,
  sourceContributionId,
  defaultSummary,
  existingSavedItem,
  categories,
  onCategoryCreated,
  onSaved,
  onRemoved,
}: SaveItemModalProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const newCategoryInputRef = useRef<HTMLInputElement>(null);
  const idPrefix = useId();

  const [categoryId, setCategoryId] = useState<string>(
    existingSavedItem?.categoryId ?? categories[0]?.id ?? "",
  );
  const [title, setTitle] = useState<string>(existingSavedItem?.title ?? "");
  const [summary, setSummary] = useState<string>(
    existingSavedItem?.summary ?? buildDefaultSummary(defaultSummary),
  );

  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [isSubmittingCategory, setIsSubmittingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<
    Record<string, string[]> | undefined
  >(undefined);

  const isBusy = isSaving || isRemoving || isSubmittingCategory;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (isCreatingCategory) {
      newCategoryInputRef.current?.focus();
    }
  }, [isCreatingCategory]);

  useEffect(() => {
    if (!categoryId && categories.length > 0) {
      setCategoryId(categories[0]!.id);
    }
  }, [categoryId, categories]);

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current && !isBusy) {
      onClose();
    }
  }

  function handleCancel(event: React.SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    if (!isBusy) {
      onClose();
    }
  }

  async function handleCreateCategory() {
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setCategoryError("Please enter a category name.");
      return;
    }
    if (isSubmittingCategory) {
      return;
    }

    setIsSubmittingCategory(true);
    setCategoryError(null);
    try {
      const res = await createCategoryAction({
        name: trimmed,
        ...(groupId ? { groupId } : {}),
        ...(projectId ? { projectId } : {}),
        ...(projectPaperId ? { projectPaperId } : {}),
      });

      if (!res.ok || !res.data) {
        setCategoryError(
          !res.ok
            ? (res.fieldErrors?.name?.[0] ?? res.error)
            : "Unable to create category right now.",
        );
        return;
      }

      onCategoryCreated(res.data);
      setCategoryId(res.data.id);
      setNewCategoryName("");
      setIsCreatingCategory(false);
      setCategoryError(null);
      setFieldErrors((prev) => {
        if (!prev?.categoryId) {
          return prev;
        }
        const rest = { ...prev };
        delete rest.categoryId;
        return rest;
      });
    } catch {
      setCategoryError("Unable to create category right now.");
    } finally {
      setIsSubmittingCategory(false);
    }
  }

  function handleNewCategoryKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void handleCreateCategory();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setIsCreatingCategory(false);
      setNewCategoryName("");
      setCategoryError(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) {
      return;
    }

    setFormError(null);
    setFieldErrors(undefined);
    setIsSaving(true);

    try {
      const res = existingSavedItem
        ? await updateSavedItemAction({
            savedItemId: existingSavedItem.id,
            categoryId,
            title,
            summary,
          })
        : await saveItemAction({
            ...(groupId ? { groupId } : {}),
            projectId,
            sourceContributionId,
            categoryId,
            title,
            summary,
          });

      if (!res.ok || !res.data) {
        setFormError(
          !res.ok ? res.error : "Unable to save this note right now.",
        );
        if (!res.ok && res.fieldErrors) {
          setFieldErrors(res.fieldErrors);
        }
        return;
      }

      onSaved(res.data);
      onClose();
      router.refresh();
    } catch {
      setFormError("Unable to save this note right now. Please try again.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleRemove() {
    if (!existingSavedItem || isBusy) {
      return;
    }

    setFormError(null);
    setIsRemoving(true);

    try {
      const res = await removeSavedItemAction({
        savedItemId: existingSavedItem.id,
      });

      if (!res.ok || !res.data) {
        setFormError(
          !res.ok ? res.error : "Unable to remove saved item right now.",
        );
        return;
      }

      onRemoved(res.data);
      onClose();
      router.refresh();
    } catch {
      setFormError("Unable to remove saved item right now. Please try again.");
    } finally {
      setIsRemoving(false);
    }
  }

  const titleId = `${idPrefix}-modal-title`;
  const descriptionId = `${idPrefix}-modal-description`;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border border-border bg-canvas p-0 text-ink shadow-lg backdrop:bg-ink/45"
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="space-y-5 p-6"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="font-serif text-lg font-semibold leading-snug text-ink"
            >
              {existingSavedItem ? "Edit saved note" : "Save note"}
            </h2>
            <p
              id={descriptionId}
              className="mt-1 text-xs leading-relaxed text-muted"
            >
              Private to you. Saved notes appear in your Project Overview and
              Saved library.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close save modal"
            disabled={isBusy}
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-subtle hover:text-ink disabled:opacity-50 cursor-pointer"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {formError ? (
          <div
            role="alert"
            className="rounded-md border border-crimson-border bg-crimson-tint px-3.5 py-2.5 text-xs leading-5 text-crimson-ink"
          >
            {formError}
          </div>
        ) : null}

        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`${idPrefix}-category`}
                className="block text-xs font-medium text-muted"
              >
                Category
                <span className="ml-0.5 text-crimson" aria-hidden="true">
                  *
                </span>
              </label>
              {!isCreatingCategory ? (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryError(null);
                    setIsCreatingCategory(true);
                  }}
                  disabled={isBusy}
                  className="text-xs font-medium text-crimson transition-colors hover:text-crimson-hover disabled:opacity-50 cursor-pointer"
                >
                  + New category
                </button>
              ) : null}
            </div>

            <select
              id={`${idPrefix}-category`}
              name="categoryId"
              required
              value={categoryId}
              disabled={isBusy || categories.length === 0}
              onChange={(event) => setCategoryId(event.target.value)}
              aria-invalid={fieldErrors?.categoryId ? true : undefined}
              className={`${getControlClasses(Boolean(fieldErrors?.categoryId))} h-9 px-3 py-1.5`}
            >
              {categories.length === 0 ? (
                <option value="">No categories yet — create one below</option>
              ) : null}
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>

            {fieldErrors?.categoryId?.[0] ? (
              <p className="text-xs text-crimson-ink" role="alert">
                {fieldErrors.categoryId[0]}
              </p>
            ) : null}

            {isCreatingCategory ? (
              <div className="mt-2 space-y-2 rounded-md border border-border bg-surface p-3">
                <label
                  htmlFor={`${idPrefix}-new-category`}
                  className="block text-xs font-medium text-muted"
                >
                  New category name
                </label>
                <div className="flex items-center gap-2">
                  <input
                    ref={newCategoryInputRef}
                    id={`${idPrefix}-new-category`}
                    type="text"
                    maxLength={80}
                    value={newCategoryName}
                    disabled={isSubmittingCategory}
                    onChange={(event) => {
                      setNewCategoryName(event.target.value);
                      if (categoryError) {
                        setCategoryError(null);
                      }
                    }}
                    onKeyDown={handleNewCategoryKeyDown}
                    placeholder="e.g., Baseline Comparison"
                    aria-invalid={categoryError ? true : undefined}
                    className={`${getControlClasses(Boolean(categoryError))} h-8 flex-1 px-2.5 py-1 text-xs`}
                  />
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    isLoading={isSubmittingCategory}
                    loadingLabel="Adding..."
                    onClick={() => void handleCreateCategory()}
                  >
                    Add
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isSubmittingCategory}
                    onClick={() => {
                      setIsCreatingCategory(false);
                      setNewCategoryName("");
                      setCategoryError(null);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
                {categoryError ? (
                  <p className="text-xs text-crimson-ink" role="alert">
                    {categoryError}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`${idPrefix}-title`}
              className="block text-xs font-medium text-muted"
            >
              Title
              <span className="ml-0.5 text-crimson" aria-hidden="true">
                *
              </span>
            </label>
            <input
              id={`${idPrefix}-title`}
              name="title"
              type="text"
              required
              maxLength={200}
              disabled={isBusy}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Concise title for your saved note"
              aria-invalid={fieldErrors?.title ? true : undefined}
              className={`${getControlClasses(Boolean(fieldErrors?.title))} h-9 px-3 py-1.5`}
            />
            {fieldErrors?.title?.[0] ? (
              <p className="text-xs text-crimson-ink" role="alert">
                {fieldErrors.title[0]}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`${idPrefix}-summary`}
              className="block text-xs font-medium text-muted"
            >
              Summary
              <span className="ml-0.5 text-crimson" aria-hidden="true">
                *
              </span>
            </label>
            <textarea
              id={`${idPrefix}-summary`}
              name="summary"
              required
              maxLength={2000}
              rows={4}
              disabled={isBusy}
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              placeholder="Key takeaway, open gap, or methodology detail..."
              aria-invalid={fieldErrors?.summary ? true : undefined}
              className={`${getControlClasses(Boolean(fieldErrors?.summary))} min-h-[6rem] px-3 py-2 leading-relaxed`}
            />
            {fieldErrors?.summary?.[0] ? (
              <p className="text-xs text-crimson-ink" role="alert">
                {fieldErrors.summary[0]}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <div>
            {existingSavedItem ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isBusy}
                isLoading={isRemoving}
                loadingLabel="Removing..."
                onClick={() => void handleRemove()}
                className="text-crimson hover:bg-crimson-tint hover:text-crimson-hover"
              >
                Remove Save
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isBusy}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={isBusy || !categoryId}
              isLoading={isSaving}
              loadingLabel="Saving..."
            >
              Save
            </Button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
