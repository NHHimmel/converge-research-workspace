"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  FormField,
  Input,
  Select,
  Textarea,
} from "@/components/ui/field";
import { BookmarkIcon } from "@/components/ui/icons";
import {
  segmentedContainerClasses,
  segmentedItemClasses,
} from "@/components/ui/segmented-control";
import type {
  ContributionType,
  EpistemicRole,
} from "@/lib/validation/primitives";
import { postContributionAction } from "@/modules/discussions/actions";
import type {
  ContributionItemDTO,
  DiscussionActionResult,
} from "@/modules/discussions/types";
import {
  CONTRIBUTION_TYPE_OPTIONS,
  EPISTEMIC_ROLE_OPTIONS,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/discussion-badges";
import { LazyMarkdownMathContent } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/lazy-markdown-content";

export interface ContributionComposerProps {
  groupId: string;
  projectId: string;
  projectPaperId: string;
  threadId: string;
  parentId?: string;
  onCancel?: () => void;
  onSuccess?: (created: ContributionItemDTO) => void;
}

export function ContributionComposer({
  groupId,
  projectId,
  projectPaperId,
  threadId,
  parentId,
  onCancel,
  onSuccess,
}: ContributionComposerProps) {
  const router = useRouter();
  const idPrefix = useId();
  const isReply = Boolean(parentId);

  const [contributionType, setContributionType] =
    useState<ContributionType>("observation");
  const [epistemicRole, setEpistemicRole] =
    useState<EpistemicRole>("interpretation");
  const [body, setBody] = useState("");
  const [composerTab, setComposerTab] = useState<"write" | "preview">("write");
  const [anchorsOpen, setAnchorsOpen] = useState(false);
  const [pageNumber, setPageNumber] = useState("");
  const [sectionLabel, setSectionLabel] = useState("");
  const [figureOrTableLabel, setFigureOrTableLabel] = useState("");
  const [passageQuote, setPassageQuote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionState, setActionState] =
    useState<DiscussionActionResult<ContributionItemDTO> | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    setIsSubmitting(true);
    setActionState(null);

    try {
      const result = await postContributionAction(formData);
      if (!result || !result.ok) {
        setActionState(
          result ?? {
            ok: false,
            error: isReply
              ? "Unable to post reply right now. Please try again."
              : "Unable to post note right now. Please try again.",
          },
        );
        return;
      }

      setActionState(result);
      setContributionType("observation");
      setEpistemicRole("interpretation");
      setBody("");
      setComposerTab("write");
      setPageNumber("");
      setSectionLabel("");
      setFigureOrTableLabel("");
      setPassageQuote("");
      setAnchorsOpen(false);

      if (result.data) {
        window.dispatchEvent(
          new CustomEvent("converge:contribution-created", {
            detail: { contribution: result.data },
          }),
        );
        onSuccess?.(result.data);
      }

      router.refresh();
    } catch {
      setActionState({
        ok: false,
        error: isReply
          ? "Unable to post reply right now. Please try again."
          : "Unable to post note right now. Please try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  const fieldErrors =
    actionState && !actionState.ok ? actionState.fieldErrors : undefined;

  const hasAnchorErrors = Boolean(
    fieldErrors?.pageNumber ||
      fieldErrors?.sectionLabel ||
      fieldErrors?.figureOrTableLabel ||
      fieldErrors?.passageQuote,
  );
  const showAnchors = anchorsOpen || hasAnchorErrors;

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className={[
        "rounded-lg border border-border bg-surface space-y-4",
        isReply ? "p-4 bg-canvas" : "p-5",
      ].join(" ")}
    >
      <input type="hidden" name="groupId" value={groupId} />
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="projectPaperId" value={projectPaperId} />
      <input type="hidden" name="threadId" value={threadId} />
      {parentId ? <input type="hidden" name="parentId" value={parentId} /> : null}

      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">
          {isReply ? "Write a reply" : "Add a note"}
        </h3>
        {onCancel ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isSubmitting}
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : null}
      </div>

      {actionState && !actionState.ok ? (
        <Alert variant="error">{actionState.error}</Alert>
      ) : null}

      {actionState?.ok && !isReply ? (
        <Alert variant="success">
          {actionState.message ?? "Note posted."}
        </Alert>
      ) : null}

      <FormField
        htmlFor={`${idPrefix}-type`}
        label="Type"
        required
        error={fieldErrors?.contributionType}
      >
        <Select
          id={`${idPrefix}-type`}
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

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium leading-5 text-ink">
          Basis <span className="text-red-700" aria-hidden="true">*</span>
        </legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {EPISTEMIC_ROLE_OPTIONS.map((option) => {
            const radioId = `${idPrefix}-role-${option.value}`;
            const selected = epistemicRole === option.value;
            return (
              <label
                key={option.value}
                htmlFor={radioId}
                className={[
                  "flex cursor-pointer items-start gap-2.5 rounded-md border p-3 transition-all",
                  selected
                    ? "border-crimson bg-crimson-tint ring-1 ring-crimson/20"
                    : "border-border bg-surface hover:border-border-strong",
                ].join(" ")}
              >
                <input
                  id={radioId}
                  type="radio"
                  name="epistemicRole"
                  value={option.value}
                  checked={selected}
                  onChange={() => setEpistemicRole(option.value)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-crimson"
                />
                <span className="min-w-0 space-y-0.5">
                  <span className="block text-xs font-semibold text-ink">
                    {option.label}
                  </span>
                  <span className="block text-xs leading-snug text-muted">
                    {option.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        {fieldErrors?.epistemicRole?.[0] ? (
          <p role="alert" className="text-xs font-medium text-red-700">
            {fieldErrors.epistemicRole[0]}
          </p>
        ) : null}
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={`${idPrefix}-body`}
            className="text-sm font-medium leading-5 text-ink"
          >
            <span>{isReply ? "Reply" : "Note"}</span>
            <span className="ml-0.5 text-red-700" aria-hidden="true">
              *
            </span>
          </label>

          <div
            role="tablist"
            aria-label="Editor mode"
            className={segmentedContainerClasses("p-0.5")}
          >
            <button
              type="button"
              role="tab"
              aria-selected={composerTab === "write"}
              onClick={() => setComposerTab("write")}
              className={segmentedItemClasses(
                composerTab === "write",
                "px-2.5 py-1",
              )}
            >
              Write
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={composerTab === "preview"}
              onClick={() => setComposerTab("preview")}
              className={segmentedItemClasses(
                composerTab === "preview",
                "px-2.5 py-1",
              )}
            >
              Preview
            </button>
          </div>
        </div>

        {composerTab === "write" ? (
          <Textarea
            id={`${idPrefix}-body`}
            name="body"
            required
            maxLength={8000}
            rows={isReply ? 3 : 4}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder={
              isReply
                ? "Add evidence, counterpoints, or follow-up thoughts..."
                : "Share an observation, critique, limitation, or research gap..."
            }
            hasError={Boolean(fieldErrors?.body)}
          />
        ) : (
          <>
            <input type="hidden" name="body" value={body} />
            <div
              role="tabpanel"
              aria-label="Formatted preview"
              className={[
                "rounded-md border border-border bg-canvas/80 px-3.5 py-2.5",
                isReply ? "min-h-[5.25rem]" : "min-h-[6.75rem]",
              ].join(" ")}
            >
              {body.trim().length > 0 ? (
                <LazyMarkdownMathContent content={body} />
              ) : (
                <p className="text-xs italic text-muted">
                  Nothing to preview yet.
                </p>
              )}
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] leading-4 text-muted">
            Supports Markdown &amp; LaTeX
          </p>
          {fieldErrors?.body?.[0] ? (
            <p role="alert" className="text-xs font-medium leading-4 text-red-700">
              {fieldErrors.body[0]}
            </p>
          ) : null}
        </div>
      </div>

      <div className="space-y-3 border-t border-border pt-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={showAnchors}
          onClick={() => setAnchorsOpen((prev) => !prev)}
          className="text-crimson hover:bg-crimson-tint hover:text-crimson-hover"
        >
          <BookmarkIcon className="h-3.5 w-3.5" />
          <span>
            {showAnchors
              ? "Hide anchors"
              : "Add page, section, or quote"}
          </span>
        </Button>

        <div className={showAnchors ? "space-y-3" : "hidden"}>
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField
              htmlFor={`${idPrefix}-page`}
              label="Page"
              error={fieldErrors?.pageNumber}
            >
              <Input
                id={`${idPrefix}-page`}
                name="pageNumber"
                type="number"
                min={1}
                max={100000}
                value={pageNumber}
                onChange={(event) => setPageNumber(event.target.value)}
                placeholder="e.g. 4"
                hasError={Boolean(fieldErrors?.pageNumber)}
              />
            </FormField>

            <FormField
              htmlFor={`${idPrefix}-section`}
              label="Section"
              error={fieldErrors?.sectionLabel}
            >
              <Input
                id={`${idPrefix}-section`}
                name="sectionLabel"
                type="text"
                maxLength={120}
                value={sectionLabel}
                onChange={(event) => setSectionLabel(event.target.value)}
                placeholder="e.g. 3.2 Evaluation"
                hasError={Boolean(fieldErrors?.sectionLabel)}
              />
            </FormField>

            <FormField
              htmlFor={`${idPrefix}-figure`}
              label="Figure / Table"
              error={fieldErrors?.figureOrTableLabel}
            >
              <Input
                id={`${idPrefix}-figure`}
                name="figureOrTableLabel"
                type="text"
                maxLength={120}
                value={figureOrTableLabel}
                onChange={(event) => setFigureOrTableLabel(event.target.value)}
                placeholder="e.g. Table 2"
                hasError={Boolean(fieldErrors?.figureOrTableLabel)}
              />
            </FormField>
          </div>

          <FormField
            htmlFor={`${idPrefix}-quote`}
            label="Passage quote"
            hint="Optional verbatim quote (max 2,000 chars)."
            error={fieldErrors?.passageQuote}
          >
            <Textarea
              id={`${idPrefix}-quote`}
              name="passageQuote"
              rows={2}
              maxLength={2000}
              value={passageQuote}
              onChange={(event) => setPassageQuote(event.target.value)}
              placeholder="Paste a short quote to anchor your note..."
              hasError={Boolean(fieldErrors?.passageQuote)}
            />
          </FormField>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          size={isReply ? "sm" : "md"}
          isLoading={isSubmitting}
          loadingLabel={isReply ? "Posting reply..." : "Posting..."}
        >
          {isReply ? "Post reply" : "Post note"}
        </Button>
        {onCancel ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isSubmitting}
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
