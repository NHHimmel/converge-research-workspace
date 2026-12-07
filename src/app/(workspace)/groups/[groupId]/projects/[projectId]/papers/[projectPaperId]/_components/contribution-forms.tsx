"use client";

import { useRouter } from "next/navigation";
import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  FormField,
  Input,
  Select,
  Textarea,
} from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type {
  ContributionType,
  EpistemicRole,
} from "@/lib/validation/primitives";
import {
  createThreadAction,
  editContributionAction,
  softDeleteContributionAction,
} from "@/modules/discussions/actions";
import type {
  ContributionItemDTO,
  DiscussionActionResult,
  ThreadListItemDTO,
} from "@/modules/discussions/types";
import {
  CONTRIBUTION_TYPE_OPTIONS,
  EPISTEMIC_ROLE_OPTIONS,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/discussion-badges";

export interface EditContributionFormProps {
  item: ContributionItemDTO;
  groupId: string;
  projectId: string;
  projectPaperId: string;
  onCancel: () => void;
  onSuccess: () => void;
}

export function EditContributionForm({
  item,
  groupId,
  projectId,
  projectPaperId,
  onCancel,
  onSuccess,
}: EditContributionFormProps) {
  const router = useRouter();
  const idPrefix = useId();
  const [contributionType, setContributionType] = useState<ContributionType>(
    item.contributionType,
  );
  const [epistemicRole, setEpistemicRole] = useState<EpistemicRole>(
    item.epistemicRole,
  );
  const [body, setBody] = useState(item.body);
  const [pageNumber, setPageNumber] = useState(
    item.anchor.pageNumber !== null ? String(item.anchor.pageNumber) : "",
  );
  const [sectionLabel, setSectionLabel] = useState(
    item.anchor.sectionLabel ?? "",
  );
  const [figureOrTableLabel, setFigureOrTableLabel] = useState(
    item.anchor.figureOrTableLabel ?? "",
  );
  const [passageQuote, setPassageQuote] = useState(
    item.anchor.passageQuote ?? "",
  );

  const handledSuccessRef = useRef<string | null>(null);

  const [actionState, formAction] = useActionState<
    DiscussionActionResult<ContributionItemDTO> | null,
    FormData
  >(editContributionAction, null);

  useEffect(() => {
    if (actionState?.ok && actionState.data) {
      const marker = `${actionState.data.id}:${actionState.data.editedAt ?? ""}`;
      if (handledSuccessRef.current !== marker) {
        handledSuccessRef.current = marker;
        onSuccess();
        router.refresh();
      }
    }
  }, [actionState, onSuccess, router]);

  const fieldErrors =
    actionState && !actionState.ok ? actionState.fieldErrors : undefined;

  return (
    <form
      action={formAction}
      className="mt-3 space-y-3 rounded-md border border-border bg-canvas p-3.5"
    >
      <input type="hidden" name="groupId" value={groupId} />
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="projectPaperId" value={projectPaperId} />
      <input type="hidden" name="contributionId" value={item.id} />

      {actionState && !actionState.ok ? (
        <Alert variant="error">{actionState.error}</Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField
          htmlFor={`${idPrefix}-edit-type`}
          label="Type"
          required
          error={fieldErrors?.contributionType}
        >
          <Select
            id={`${idPrefix}-edit-type`}
            name="contributionType"
            value={contributionType}
            onChange={(event) =>
              setContributionType(event.target.value as ContributionType)
            }
            hasError={Boolean(fieldErrors?.contributionType)}
          >
            {CONTRIBUTION_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField
          htmlFor={`${idPrefix}-edit-role`}
          label="Basis"
          required
          error={fieldErrors?.epistemicRole}
        >
          <Select
            id={`${idPrefix}-edit-role`}
            name="epistemicRole"
            value={epistemicRole}
            onChange={(event) =>
              setEpistemicRole(event.target.value as EpistemicRole)
            }
            hasError={Boolean(fieldErrors?.epistemicRole)}
          >
            {EPISTEMIC_ROLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </FormField>
      </div>

      <FormField
        htmlFor={`${idPrefix}-edit-body`}
        label="Note"
        required
        hint="Supports Markdown & LaTeX"
        error={fieldErrors?.body}
      >
        <Textarea
          id={`${idPrefix}-edit-body`}
          name="body"
          required
          maxLength={8000}
          rows={3}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          hasError={Boolean(fieldErrors?.body)}
        />
      </FormField>

      <div className="grid gap-3 sm:grid-cols-3">
        <FormField
          htmlFor={`${idPrefix}-edit-page`}
          label="Page"
          error={fieldErrors?.pageNumber}
        >
          <Input
            id={`${idPrefix}-edit-page`}
            name="pageNumber"
            type="number"
            min={1}
            max={100000}
            value={pageNumber}
            onChange={(event) => setPageNumber(event.target.value)}
            hasError={Boolean(fieldErrors?.pageNumber)}
          />
        </FormField>

        <FormField
          htmlFor={`${idPrefix}-edit-section`}
          label="Section"
          error={fieldErrors?.sectionLabel}
        >
          <Input
            id={`${idPrefix}-edit-section`}
            name="sectionLabel"
            type="text"
            maxLength={120}
            value={sectionLabel}
            onChange={(event) => setSectionLabel(event.target.value)}
            hasError={Boolean(fieldErrors?.sectionLabel)}
          />
        </FormField>

        <FormField
          htmlFor={`${idPrefix}-edit-figure`}
          label="Figure / Table"
          error={fieldErrors?.figureOrTableLabel}
        >
          <Input
            id={`${idPrefix}-edit-figure`}
            name="figureOrTableLabel"
            type="text"
            maxLength={120}
            value={figureOrTableLabel}
            onChange={(event) => setFigureOrTableLabel(event.target.value)}
            hasError={Boolean(fieldErrors?.figureOrTableLabel)}
          />
        </FormField>
      </div>

      <FormField
        htmlFor={`${idPrefix}-edit-quote`}
        label="Passage quote"
        error={fieldErrors?.passageQuote}
      >
        <Textarea
          id={`${idPrefix}-edit-quote`}
          name="passageQuote"
          rows={2}
          maxLength={2000}
          value={passageQuote}
          onChange={(event) => setPassageQuote(event.target.value)}
          hasError={Boolean(fieldErrors?.passageQuote)}
        />
      </FormField>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton variant="primary" size="sm" pendingLabel="Saving...">
          Save changes
        </SubmitButton>
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export interface DeleteContributionDialogProps {
  isOpen: boolean;
  onClose: () => void;
  groupId: string;
  projectId: string;
  projectPaperId: string;
  contributionId: string;
  parentId: string | null;
  isModeratingPeer: boolean;
  onDeleted?: (contributionId: string, parentId: string | null) => void;
}

export function DeleteContributionDialog({
  isOpen,
  onClose,
  groupId,
  projectId,
  projectPaperId,
  contributionId,
  parentId,
  isModeratingPeer,
  onDeleted,
}: DeleteContributionDialogProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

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

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current && !isDeleting) {
      onClose();
    }
  }

  function handleCancel(event: React.SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    if (!isDeleting) {
      onClose();
    }
  }

  async function handleConfirmDelete() {
    if (isDeleting) {
      return;
    }
    setIsDeleting(true);
    setErrorMessage(null);
    try {
      const formData = new FormData();
      formData.set("groupId", groupId);
      formData.set("projectId", projectId);
      formData.set("projectPaperId", projectPaperId);
      formData.set("contributionId", contributionId);
      if (isModeratingPeer && reason.trim().length > 0) {
        formData.set("reason", reason.trim());
      }

      const result = await softDeleteContributionAction(formData);
      if (!result.ok) {
        setErrorMessage(
          result.error || "Unable to delete this note right now.",
        );
        return;
      }

      onClose();
      onDeleted?.(contributionId, parentId);
      router.refresh();
    } catch {
      setErrorMessage("Unable to delete this note right now. Please try again.");
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border border-border bg-canvas p-0 text-ink shadow-lg backdrop:bg-ink/45"
    >
      <div className="space-y-4 p-6">
        <div>
          <h2
            id={titleId}
            className="font-serif text-lg font-semibold leading-snug text-ink"
          >
            Delete note?
          </h2>
          <p
            id={descriptionId}
            className="mt-2 text-sm leading-relaxed text-muted"
          >
            {isModeratingPeer
              ? "Removes this note's content while keeping any replies."
              : "Removes your note's content while keeping any replies."}
          </p>
        </div>

        {isModeratingPeer ? (
          <div className="space-y-2.5">
            <div className="rounded-md border border-crimson-border bg-crimson-tint px-3 py-2 text-xs text-crimson-ink">
              Moderator deletion: this action is recorded in the group audit log.
            </div>
            <div className="space-y-1">
              <label
                htmlFor={reasonId}
                className="block text-xs font-medium text-muted"
              >
                Moderation reason (optional)
              </label>
              <textarea
                id={reasonId}
                name="reason"
                rows={2}
                maxLength={500}
                value={reason}
                disabled={isDeleting}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Optional note for the audit log..."
                className="block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted/70 focus-visible:border-crimson focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-crimson"
              />
            </div>
          </div>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="rounded-md border border-crimson-border bg-crimson-tint px-3 py-2 text-xs text-crimson-ink"
          >
            {errorMessage}
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isDeleting}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={isDeleting}
            loadingLabel="Deleting..."
            onClick={() => void handleConfirmDelete()}
          >
            Delete note
          </Button>
        </div>
      </div>
    </dialog>
  );
}

export interface CreateThreadFormPanelProps {
  groupId: string;
  projectId: string;
  projectPaperId: string;
  defaultExpanded: boolean;
  onClose: () => void;
}

export function CreateThreadFormPanel({
  groupId,
  projectId,
  projectPaperId,
  defaultExpanded,
  onClose,
}: CreateThreadFormPanelProps) {
  const router = useRouter();
  const inputId = useId();
  const [title, setTitle] = useState("");
  const lastCreatedIdRef = useRef<string | null>(null);

  const [actionState, formAction] = useActionState<
    DiscussionActionResult<ThreadListItemDTO> | null,
    FormData
  >(createThreadAction, null);

  useEffect(() => {
    if (
      actionState?.ok &&
      actionState.data?.id &&
      lastCreatedIdRef.current !== actionState.data.id
    ) {
      lastCreatedIdRef.current = actionState.data.id;
      setTitle("");
      if (!defaultExpanded) {
        onClose();
      }
      router.push(
        `/groups/${groupId}/projects/${projectId}/papers/${projectPaperId}?thread=${actionState.data.id}`,
      );
      router.refresh();
    }
  }, [
    actionState,
    defaultExpanded,
    groupId,
    onClose,
    projectId,
    projectPaperId,
    router,
  ]);

  const fieldErrors =
    actionState && !actionState.ok ? actionState.fieldErrors : undefined;

  return (
    <form
      action={formAction}
      className="space-y-3 rounded-lg border border-border bg-canvas p-4"
    >
      <input type="hidden" name="groupId" value={groupId} />
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="projectPaperId" value={projectPaperId} />

      {actionState && !actionState.ok ? (
        <Alert variant="error">{actionState.error}</Alert>
      ) : null}

      <FormField
        htmlFor={inputId}
        label="New discussion thread"
        required
        hint="Focus on a method, section, or question. Supports inline Markdown and $LaTeX$."
        error={fieldErrors?.title}
      >
        <Input
          id={inputId}
          name="title"
          type="text"
          required
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="e.g. Dataset generalization & baseline fairness"
          hasError={Boolean(fieldErrors?.title)}
        />
      </FormField>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton
          variant="primary"
          size="sm"
          pendingLabel="Creating thread..."
        >
          Create thread
        </SubmitButton>
        {!defaultExpanded ? (
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
