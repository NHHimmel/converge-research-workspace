"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useRef, useState } from "react";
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
  CandidateType,
  ContributionType,
  EpistemicRole,
} from "@/lib/validation/primitives";
import {
  editContributionAction,
  promoteContributionAction,
} from "@/modules/discussions/actions";
import type {
  ContributionItemDTO,
  DiscussionActionResult,
  PromotedCandidateDTO,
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

export interface PromoteContributionFormProps {
  item: ContributionItemDTO;
  groupId: string;
  projectId: string;
  onCancel: () => void;
  onSuccess: () => void;
}

export function PromoteContributionForm({
  item,
  groupId,
  projectId,
  onCancel,
  onSuccess,
}: PromoteContributionFormProps) {
  const router = useRouter();
  const idPrefix = useId();
  const defaultType: CandidateType =
    item.contributionType === "research_gap_candidate" ||
    item.contributionType === "limitation"
      ? "research_gap"
      : "research_idea";

  const [candidateType, setCandidateType] = useState<CandidateType>(defaultType);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState(
    item.body.length > 300 ? `${item.body.slice(0, 297)}...` : item.body,
  );
  const handledIdRef = useRef<string | null>(null);

  const [actionState, formAction] = useActionState<
    DiscussionActionResult<PromotedCandidateDTO> | null,
    FormData
  >(promoteContributionAction, null);

  useEffect(() => {
    if (
      actionState?.ok &&
      actionState.data?.id &&
      handledIdRef.current !== actionState.data.id
    ) {
      handledIdRef.current = actionState.data.id;
      onSuccess();
      router.refresh();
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
      <input type="hidden" name="contributionId" value={item.id} />

      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-ink">
          Save to Research Gaps &amp; Ideas
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>

      {actionState && !actionState.ok ? (
        <Alert variant="error">{actionState.error}</Alert>
      ) : null}

      <FormField
        htmlFor={`${idPrefix}-cand-type`}
        label="Category"
        required
        error={fieldErrors?.candidateType}
      >
        <Select
          id={`${idPrefix}-cand-type`}
          name="candidateType"
          value={candidateType}
          onChange={(event) =>
            setCandidateType(event.target.value as CandidateType)
          }
          hasError={Boolean(fieldErrors?.candidateType)}
        >
          <option value="research_gap">Research Gap</option>
          <option value="research_idea">Research Idea</option>
        </Select>
      </FormField>

      <FormField
        htmlFor={`${idPrefix}-cand-title`}
        label="Title"
        required
        error={fieldErrors?.title}
      >
        <Input
          id={`${idPrefix}-cand-title`}
          name="title"
          type="text"
          required
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Concise gap or idea headline"
          hasError={Boolean(fieldErrors?.title)}
        />
      </FormField>

      <FormField
        htmlFor={`${idPrefix}-cand-summary`}
        label="Summary"
        required
        error={fieldErrors?.summary}
      >
        <Textarea
          id={`${idPrefix}-cand-summary`}
          name="summary"
          required
          maxLength={2000}
          rows={3}
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          hasError={Boolean(fieldErrors?.summary)}
        />
      </FormField>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton variant="primary" size="sm" pendingLabel="Saving...">
          Save
        </SubmitButton>
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
