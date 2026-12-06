"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FormField, Input, Select, Textarea } from "@/components/ui/field";
import { ExternalLinkIcon, SearchIcon } from "@/components/ui/icons";
import { SubmitButton } from "@/components/ui/submit-button";
import type {
  CanonicalPaperMetadata,
  PaperSearchCandidate,
  ResolveMetadataResult,
} from "@/integrations/metadata/types";
import { addProjectPaperAction } from "@/modules/papers/actions";
import type { WritableProjectOption } from "@/modules/papers/types";
import {
  isSafeExternalHttpUrl,
  METADATA_SOURCE_LABELS,
  VerificationBadge,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/_components/paper-ui";

export interface AddPaperPanelProps {
  projectId?: string;
  groupId?: string;
  writableProjects?: readonly WritableProjectOption[];
}

type PanelStep = "lookup" | "candidates" | "preview" | "manual";

interface ResolveApiResponse extends ResolveMetadataResult {
  notice?: string;
}

interface SessionAddedPapers {
  paperIds: string[];
  dois: string[];
  arxivIds: string[];
  titles: string[];
}

interface ManualDefaults {
  title: string;
  authors: string;
  year: string;
  venue: string;
  abstract: string;
  canonicalUrl: string;
  doi: string;
  arxivId: string;
  keywords: string;
}

const METADATA_ONLY_NOTICE = "Metadata only — no open-access PDF is assumed.";

function normalizeDoiKey(doi: string | null | undefined): string | null {
  if (typeof doi !== "string") {
    return null;
  }
  let cleaned = doi
    .trim()
    .replace(/^doi:\s*/i, "")
    .replace(/^https?:\/\/(?:www\.|dx\.)?doi\.org\//i, "")
    .trim();
  while (cleaned.length > 0 && /[.,;:!?'"\]}>]$/.test(cleaned)) {
    cleaned = cleaned.slice(0, -1).trim();
  }
  return cleaned.length > 0 ? cleaned.toLowerCase() : null;
}

function normalizeArxivKey(arxivId: string | null | undefined): string | null {
  if (typeof arxivId !== "string") {
    return null;
  }
  const cleaned = arxivId
    .trim()
    .replace(/^arxiv:\s*/i, "")
    .replace(/\.pdf$/i, "")
    .replace(/v\d+$/i, "")
    .trim();
  return cleaned.length > 0 ? cleaned.toLowerCase() : null;
}

function normalizeTitleKey(title: string | null | undefined): string | null {
  if (typeof title !== "string") {
    return null;
  }
  const normalized = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return normalized.length > 0 ? normalized : null;
}

function isPaperInSessionSet(
  added: SessionAddedPapers | undefined,
  candidate: {
    paperId?: string | null;
    doi?: string | null;
    arxivId?: string | null;
    title?: string | null;
  },
): boolean {
  if (!added) {
    return false;
  }
  if (candidate.paperId && added.paperIds.includes(candidate.paperId)) {
    return true;
  }
  const doi = normalizeDoiKey(candidate.doi);
  if (doi && added.dois.includes(doi)) {
    return true;
  }
  const arxivId = normalizeArxivKey(candidate.arxivId);
  if (arxivId && added.arxivIds.includes(arxivId)) {
    return true;
  }
  const title = normalizeTitleKey(candidate.title);
  if (title && added.titles.includes(title)) {
    return true;
  }
  return false;
}

function buildManualDefaults(
  partial?: Partial<CanonicalPaperMetadata>,
): ManualDefaults {
  const authorNames =
    partial?.authors && partial.authors.length > 0
      ? partial.authors.map((author) => author.name).join(", ")
      : (partial?.authorsText ?? "");

  return {
    title: partial?.title ?? "",
    authors: authorNames,
    year:
      typeof partial?.year === "number" && Number.isFinite(partial.year)
        ? String(partial.year)
        : "",
    venue: partial?.venue ?? "",
    abstract: partial?.abstract ?? "",
    canonicalUrl: partial?.canonicalUrl ?? "",
    doi: partial?.doi ?? "",
    arxivId: partial?.arxivId ?? "",
    keywords:
      partial?.keywords && partial.keywords.length > 0
        ? partial.keywords.join(", ")
        : "",
  };
}

function formatPreviewAuthors(metadata: Partial<CanonicalPaperMetadata>): string {
  if (metadata.authors && metadata.authors.length > 0) {
    const names = metadata.authors.map((a) => a.name).filter(Boolean);
    if (names.length > 3) {
      return `${names.slice(0, 3).join(", ")} et al.`;
    }
    if (names.length > 0) {
      return names.join(", ");
    }
  }
  return metadata.authorsText?.trim() || "Authors not listed";
}

export function AddPaperPanel({
  projectId,
  groupId,
  writableProjects,
}: AddPaperPanelProps) {
  const router = useRouter();
  const [step, setStep] = useState<PanelStep>("lookup");
  const [query, setQuery] = useState("");
  const [isResolving, setIsResolving] = useState(false);
  const [selectingCandidateIndex, setSelectingCandidateIndex] = useState<
    number | null
  >(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolved, setResolved] = useState<ResolveApiResponse | null>(null);
  const [manualDefaults, setManualDefaults] = useState<ManualDefaults>(() =>
    buildManualDefaults(),
  );
  const [manualFormKey, setManualFormKey] = useState(0);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    () => projectId ?? writableProjects?.[0]?.id ?? "",
  );
  const [sessionAddedByProject, setSessionAddedByProject] = useState<
    Record<string, SessionAddedPapers>
  >({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<
    Record<string, string[]> | undefined
  >(undefined);
  const [lastSuccess, setLastSuccess] = useState<{
    id: string;
    message: string;
    title: string;
  } | null>(null);

  const formIdPrefix = useId();

  const hasProjectPicker = Boolean(
    !projectId && writableProjects && writableProjects.length > 0,
  );
  const activeProjectOption = hasProjectPicker
    ? (writableProjects?.find((item) => item.id === selectedProjectId) ??
      writableProjects?.[0])
    : undefined;
  const resolvedProjectId = projectId ?? activeProjectOption?.id ?? "";
  const resolvedGroupId = groupId ?? activeProjectOption?.groupId ?? "";
  const currentProjectAdded = resolvedProjectId
    ? sessionAddedByProject[resolvedProjectId]
    : undefined;

  function markPaperAddedInSession(
    targetProjectId: string,
    paper: {
      paperId?: string | null;
      doi?: string | null;
      arxivId?: string | null;
      title?: string | null;
    },
  ) {
    if (!targetProjectId) {
      return;
    }
    const doi = normalizeDoiKey(paper.doi);
    const arxivId = normalizeArxivKey(paper.arxivId);
    const title = normalizeTitleKey(paper.title);
    const paperId = paper.paperId ?? null;

    setSessionAddedByProject((prev) => {
      const existing = prev[targetProjectId] ?? {
        paperIds: [],
        dois: [],
        arxivIds: [],
        titles: [],
      };
      return {
        ...prev,
        [targetProjectId]: {
          paperIds:
            paperId && !existing.paperIds.includes(paperId)
              ? [...existing.paperIds, paperId]
              : existing.paperIds,
          dois:
            doi && !existing.dois.includes(doi)
              ? [...existing.dois, doi]
              : existing.dois,
          arxivIds:
            arxivId && !existing.arxivIds.includes(arxivId)
              ? [...existing.arxivIds, arxivId]
              : existing.arxivIds,
          titles:
            title && !existing.titles.includes(title)
              ? [...existing.titles, title]
              : existing.titles,
        },
      };
    });
  }

  function clearSubmitFeedback() {
    setSubmitError(null);
    setFieldErrors(undefined);
  }

  function openManualEntry(partial?: Partial<CanonicalPaperMetadata>) {
    setResolveError(null);
    clearSubmitFeedback();
    setSelectingCandidateIndex(null);
    setManualDefaults(buildManualDefaults(partial));
    setManualFormKey((prev) => prev + 1);
    setStep("manual");
  }

  function resetToLookup() {
    setResolveError(null);
    clearSubmitFeedback();
    setResolved(null);
    setSelectingCandidateIndex(null);
    setStep("lookup");
  }

  async function handleResolveSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setResolveError(
        "Enter a paper title, DOI, arXiv ID, or URL to look up.",
      );
      return;
    }

    setResolveError(null);
    clearSubmitFeedback();
    setLastSuccess(null);
    setIsResolving(true);

    try {
      const response = await fetch("/api/v1/papers/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: trimmed,
          ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
        }),
      });

      const payload = (await response.json().catch(() => null)) as
        | (ResolveApiResponse & { error?: { message?: string } })
        | null;

      if (!response.ok || !payload) {
        const message =
          payload?.error?.message ??
          "Unable to resolve metadata right now. You can enter the details manually.";
        setResolveError(message);
        return;
      }

      if (payload.status === "resolved" && payload.paperId) {
        setResolved(payload);
        setStep("preview");
        return;
      }

      if (
        payload.status === "candidates" &&
        Array.isArray(payload.candidates) &&
        payload.candidates.length > 0
      ) {
        setResolved(payload);
        setStep("candidates");
        return;
      }

      setResolved(payload);
      openManualEntry(payload.metadata);
    } catch {
      setResolveError(
        "Network error while resolving metadata. You can enter the details manually.",
      );
    } finally {
      setIsResolving(false);
    }
  }

  async function handleSelectCandidate(
    candidate: PaperSearchCandidate,
    index: number,
  ) {
    const isDuplicateCandidate =
      Boolean(candidate.alreadyInProject) ||
      isPaperInSessionSet(currentProjectAdded, {
        paperId: candidate.paperId ?? null,
        doi: candidate.metadata.doi,
        arxivId: candidate.metadata.arxivId,
        title: candidate.metadata.title,
      });
    if (isDuplicateCandidate || selectingCandidateIndex !== null) {
      return;
    }

    const identifier = candidate.metadata.doi ?? candidate.metadata.arxivId;
    if (!identifier) {
      setResolved(null);
      openManualEntry(candidate.metadata);
      return;
    }

    setSelectingCandidateIndex(index);
    setResolveError(null);
    clearSubmitFeedback();

    try {
      const response = await fetch("/api/v1/papers/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: identifier,
          ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
        }),
      });

      const payload = (await response.json().catch(() => null)) as
        | ResolveApiResponse
        | null;

      if (response.ok && payload?.status === "resolved" && payload.paperId) {
        setResolved(payload);
        setStep("preview");
        return;
      }

      setResolved({
        status: "fallback_manual",
        cached: false,
        metadata: candidate.metadata,
        warnings: payload?.warnings ?? [],
        notice: payload?.notice ?? METADATA_ONLY_NOTICE,
      });
      openManualEntry(candidate.metadata);
    } catch {
      setResolved({
        status: "fallback_manual",
        cached: false,
        metadata: candidate.metadata,
        warnings: [],
        notice: METADATA_ONLY_NOTICE,
      });
      openManualEntry(candidate.metadata);
    } finally {
      setSelectingCandidateIndex(null);
    }
  }

  async function handleAddPaperSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const targetProjectId = String(
      formData.get("projectId") ?? resolvedProjectId,
    );
    const submittedPaperId = formData.get("paperId");
    const submittedDoi = formData.get("doi");
    const submittedArxivId = formData.get("arxivId");
    const submittedTitle = formData.get("title");

    clearSubmitFeedback();
    setIsSubmitting(true);

    try {
      const result = await addProjectPaperAction(null, formData);

      if (result.ok) {
        const addedData = result.data;
        markPaperAddedInSession(addedData?.projectId ?? targetProjectId, {
          paperId:
            addedData?.paperId ??
            (typeof submittedPaperId === "string" ? submittedPaperId : null),
          doi:
            typeof submittedDoi === "string"
              ? submittedDoi
              : (resolved?.metadata.doi ?? null),
          arxivId:
            typeof submittedArxivId === "string"
              ? submittedArxivId
              : (resolved?.metadata.arxivId ?? null),
          title:
            addedData?.title ??
            (typeof submittedTitle === "string"
              ? submittedTitle
              : (resolved?.metadata.title ?? null)),
        });

        setLastSuccess({
          id: addedData?.projectPaperId ?? globalThis.crypto.randomUUID(),
          message: result.message ?? "Paper added to project.",
          title: addedData?.title ?? "",
        });
        setStep("lookup");
        setQuery("");
        setResolved(null);
        setSelectingCandidateIndex(null);
        setResolveError(null);
        router.refresh();
        return;
      }

      setSubmitError(result.error);
      setFieldErrors(result.fieldErrors);

      if (result.code === "CONFLICT") {
        const conflictPaper = {
          paperId:
            typeof submittedPaperId === "string"
              ? submittedPaperId
              : (resolved?.paperId ?? null),
          doi:
            typeof submittedDoi === "string"
              ? submittedDoi
              : (resolved?.metadata.doi ?? null),
          arxivId:
            typeof submittedArxivId === "string"
              ? submittedArxivId
              : (resolved?.metadata.arxivId ?? null),
          title:
            typeof submittedTitle === "string"
              ? submittedTitle
              : (resolved?.metadata.title ?? null),
        };
        markPaperAddedInSession(targetProjectId, conflictPaper);
        setResolved((prev) =>
          prev
            ? {
                ...prev,
                alreadyInProject:
                  prev.status === "resolved" ? true : prev.alreadyInProject,
                candidates: prev.candidates?.map((c) => {
                  const samePaper =
                    (conflictPaper.paperId &&
                      c.paperId === conflictPaper.paperId) ||
                    (normalizeDoiKey(conflictPaper.doi) &&
                      normalizeDoiKey(c.metadata.doi) ===
                        normalizeDoiKey(conflictPaper.doi)) ||
                    (normalizeArxivKey(conflictPaper.arxivId) &&
                      normalizeArxivKey(c.metadata.arxivId) ===
                        normalizeArxivKey(conflictPaper.arxivId)) ||
                    (normalizeTitleKey(conflictPaper.title) &&
                      normalizeTitleKey(c.metadata.title) ===
                        normalizeTitleKey(conflictPaper.title));
                  return samePaper ? { ...c, alreadyInProject: true } : c;
                }),
              }
            : prev,
        );
      }
    } catch {
      setSubmitError("Unable to add paper right now. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!resolvedProjectId || !resolvedGroupId) {
    return null;
  }

  const projectSelectorBlock = hasProjectPicker && writableProjects ? (
    <FormField
      htmlFor={`${formIdPrefix}-project`}
      label="Target project"
      required
    >
      <Select
        id={`${formIdPrefix}-project`}
        value={resolvedProjectId}
        onChange={(event) => {
          setSelectedProjectId(event.target.value);
          clearSubmitFeedback();
          setResolved(null);
          if (step === "candidates" || step === "preview") {
            setStep("lookup");
          }
        }}
      >
        {writableProjects.map((option) => (
          <option key={option.id} value={option.id}>
            {option.groupName} — {option.title}
          </option>
        ))}
      </Select>
    </FormField>
  ) : null;

  const previewMetadata = resolved?.metadata;
  const previewExternalUrl = isSafeExternalHttpUrl(
    previewMetadata?.canonicalUrl,
  );
  const previewSourceLabel = previewMetadata?.metadataSource
    ? METADATA_SOURCE_LABELS[previewMetadata.metadataSource]
    : "Metadata";
  const isPreviewAlreadyAdded = Boolean(
    resolved?.status === "resolved" &&
      (resolved.alreadyInProject ||
        isPaperInSessionSet(currentProjectAdded, {
          paperId: resolved.paperId ?? null,
          doi: previewMetadata?.doi ?? null,
          arxivId: previewMetadata?.arxivId ?? null,
          title: previewMetadata?.title ?? null,
        })),
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Add paper</CardTitle>
            <CardDescription>
              Search by title, DOI, arXiv ID, or URL — or add manually.
            </CardDescription>
          </div>
          {step !== "lookup" ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetToLookup}
            >
              Start over
            </Button>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {lastSuccess ? (
          <Alert variant="success">
            {lastSuccess.message}{" "}
            {lastSuccess.title ? `(${lastSuccess.title})` : ""}
          </Alert>
        ) : null}

        {step === "lookup" ? (
          <form onSubmit={handleResolveSubmit} className="space-y-3">
            {resolveError ? (
              <Alert variant="error">{resolveError}</Alert>
            ) : null}

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <FormField
                htmlFor={`${formIdPrefix}-query`}
                label="Find a paper"
                hint="Title, DOI, arXiv ID, or URL"
                className="flex-1"
              >
                <Input
                  id={`${formIdPrefix}-query`}
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="e.g. 10.1145/3290605, 2401.12345, or paper title..."
                  maxLength={2048}
                />
              </FormField>

              <div className="flex flex-wrap items-center gap-2 sm:pb-5">
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  isLoading={isResolving}
                  loadingLabel="Searching..."
                >
                  <SearchIcon className="h-4 w-4" />
                  <span>Search</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    setResolved(null);
                    openManualEntry();
                  }}
                >
                  Enter manually
                </Button>
              </div>
            </div>
          </form>
        ) : null}

        {step === "candidates" &&
        resolved?.candidates &&
        resolved.candidates.length > 0 ? (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              Select a matching paper from the top{" "}
              {Math.min(resolved.candidates.length, 5)} results, or enter details manually.
            </p>

            <ul className="space-y-3">
              {resolved.candidates.slice(0, 5).map((candidate, index) => {
                const meta = candidate.metadata;
                const safeExternalUrl = isSafeExternalHttpUrl(
                  meta.canonicalUrl,
                );
                const sourceLabel = METADATA_SOURCE_LABELS[meta.metadataSource];
                const isSelectingThis = selectingCandidateIndex === index;
                const isAlreadyAdded =
                  Boolean(candidate.alreadyInProject) ||
                  isPaperInSessionSet(currentProjectAdded, {
                    paperId: candidate.paperId ?? null,
                    doi: meta.doi,
                    arxivId: meta.arxivId,
                    title: meta.title,
                  });
                const key =
                  meta.providerRecordId ??
                  meta.doi ??
                  meta.arxivId ??
                  `${meta.title}-${index}`;

                return (
                  <li
                    key={key}
                    className="flex flex-col gap-3 rounded-md border border-border bg-canvas p-4 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-serif text-sm font-semibold text-ink">
                          {meta.title}
                        </h3>
                        <VerificationBadge
                          state={meta.metadataVerificationState}
                        />
                        <Badge variant="neutral">{sourceLabel}</Badge>
                        {isAlreadyAdded ? (
                          <Badge variant="success">Already added</Badge>
                        ) : null}
                      </div>

                      <p className="text-sm text-ink-secondary">
                        {formatPreviewAuthors(meta)}
                        {meta.year ? ` (${meta.year})` : ""}
                        {meta.venue ? ` · ${meta.venue}` : ""}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                        {meta.doi ? (
                          <Badge variant="neutral" className="font-mono">
                            DOI: {meta.doi}
                          </Badge>
                        ) : null}
                        {meta.arxivId ? (
                          <Badge variant="neutral" className="font-mono">
                            arXiv: {meta.arxivId}
                          </Badge>
                        ) : null}
                        {safeExternalUrl ? (
                          <a
                            href={safeExternalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-crimson hover:text-crimson-hover hover:underline"
                          >
                            <span>Source</span>
                            <ExternalLinkIcon className="h-3 w-3" />
                          </a>
                        ) : null}
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isAlreadyAdded ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled
                          aria-disabled="true"
                        >
                          Already added
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          isLoading={isSelectingThis}
                          loadingLabel="Loading..."
                          disabled={selectingCandidateIndex !== null}
                          onClick={() =>
                            handleSelectCandidate(candidate, index)
                          }
                        >
                          Select paper
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={selectingCandidateIndex !== null}
                onClick={() => {
                  setResolved(null);
                  openManualEntry({ title: query.trim() });
                }}
              >
                None of these — enter manually
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="md"
                disabled={selectingCandidateIndex !== null}
                onClick={resetToLookup}
              >
                Back to lookup
              </Button>
            </div>
          </div>
        ) : null}

        {step === "preview" && resolved?.paperId && previewMetadata ? (
          <form onSubmit={handleAddPaperSubmit} className="space-y-4">
            <input type="hidden" name="mode" value="canonical" />
            <input type="hidden" name="groupId" value={resolvedGroupId} />
            <input type="hidden" name="projectId" value={resolvedProjectId} />
            <input type="hidden" name="paperId" value={resolved.paperId} />

            {submitError ? (
              <Alert variant="error">{submitError}</Alert>
            ) : null}

            {isPreviewAlreadyAdded && !submitError ? (
              <Alert variant="info">
                This paper is already in the selected project.
              </Alert>
            ) : null}

            <div className="space-y-2 rounded-md border border-border bg-canvas p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-serif text-base font-semibold text-ink">
                  {previewMetadata.title ?? "Untitled paper"}
                </h3>
                {previewMetadata.metadataVerificationState ? (
                  <VerificationBadge
                    state={previewMetadata.metadataVerificationState}
                  />
                ) : null}
                <Badge variant="neutral">{previewSourceLabel}</Badge>
                {resolved.cached ? (
                  <Badge variant="accent">Cached</Badge>
                ) : null}
              </div>

              <p className="text-sm text-ink-secondary">
                {formatPreviewAuthors(previewMetadata)}
                {previewMetadata.year ? ` (${previewMetadata.year})` : ""}
                {previewMetadata.venue ? ` · ${previewMetadata.venue}` : ""}
              </p>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                {previewMetadata.doi ? (
                  <span className="font-mono">DOI: {previewMetadata.doi}</span>
                ) : null}
                {previewMetadata.arxivId ? (
                  <span className="font-mono">
                    arXiv: {previewMetadata.arxivId}
                  </span>
                ) : null}
                {previewExternalUrl ? (
                  <a
                    href={previewExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-crimson hover:text-crimson-hover hover:underline"
                  >
                    <span>Source</span>
                    <ExternalLinkIcon className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            </div>

            {projectSelectorBlock}

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                htmlFor={`${formIdPrefix}-canonical-tags`}
                label="Tags"
                hint="Comma-separated (max 10)"
                error={fieldErrors?.localTags}
              >
                <Input
                  id={`${formIdPrefix}-canonical-tags`}
                  name="localTags"
                  type="text"
                  placeholder="e.g. baseline, methodology"
                  hasError={Boolean(fieldErrors?.localTags)}
                />
              </FormField>

              <FormField
                htmlFor={`${formIdPrefix}-canonical-note`}
                label="Project note"
                hint="Why this paper matters here (optional)"
                error={fieldErrors?.localSummaryNote}
              >
                <Textarea
                  id={`${formIdPrefix}-canonical-note`}
                  name="localSummaryNote"
                  rows={2}
                  maxLength={1000}
                  hasError={Boolean(fieldErrors?.localSummaryNote)}
                />
              </FormField>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isPreviewAlreadyAdded ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  disabled
                  aria-disabled="true"
                >
                  Already added
                </Button>
              ) : (
                <SubmitButton
                  variant="primary"
                  size="md"
                  pendingLabel="Adding paper..."
                  isPending={isSubmitting}
                >
                  Add to project
                </SubmitButton>
              )}
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={isSubmitting}
                onClick={() => openManualEntry(previewMetadata)}
              >
                Edit manually instead
              </Button>
            </div>
          </form>
        ) : null}

        {step === "manual" ? (
          <form
            key={manualFormKey}
            onSubmit={handleAddPaperSubmit}
            className="space-y-4"
          >
            <input type="hidden" name="mode" value="manual" />
            <input type="hidden" name="groupId" value={resolvedGroupId} />
            <input type="hidden" name="projectId" value={resolvedProjectId} />

            {submitError ? (
              <Alert variant="error">{submitError}</Alert>
            ) : null}

            {resolved?.status === "fallback_manual" ? (
              <Alert variant="warning">
                Automatic lookup could not find a full record. Enter the details
                below to add this paper to your project.
              </Alert>
            ) : null}

            {projectSelectorBlock}

            <FormField
              htmlFor={`${formIdPrefix}-manual-title`}
              label="Paper title"
              required
              error={fieldErrors?.title}
            >
              <Input
                id={`${formIdPrefix}-manual-title`}
                name="title"
                type="text"
                required
                maxLength={500}
                defaultValue={manualDefaults.title}
                hasError={Boolean(fieldErrors?.title)}
              />
            </FormField>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                htmlFor={`${formIdPrefix}-manual-authors`}
                label="Authors"
                hint="Comma- or newline-separated author names."
                error={fieldErrors?.authors}
              >
                <Input
                  id={`${formIdPrefix}-manual-authors`}
                  name="authors"
                  type="text"
                  defaultValue={manualDefaults.authors}
                  placeholder="Ada Lovelace, Alan Turing"
                  hasError={Boolean(fieldErrors?.authors)}
                />
              </FormField>

              <FormField
                htmlFor={`${formIdPrefix}-manual-year`}
                label="Publication year"
                error={fieldErrors?.year}
              >
                <Input
                  id={`${formIdPrefix}-manual-year`}
                  name="year"
                  type="number"
                  min={1400}
                  max={2100}
                  defaultValue={manualDefaults.year}
                  placeholder="2025"
                  hasError={Boolean(fieldErrors?.year)}
                />
              </FormField>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                htmlFor={`${formIdPrefix}-manual-venue`}
                label="Venue / Journal"
                error={fieldErrors?.venue}
              >
                <Input
                  id={`${formIdPrefix}-manual-venue`}
                  name="venue"
                  type="text"
                  maxLength={300}
                  defaultValue={manualDefaults.venue}
                  hasError={Boolean(fieldErrors?.venue)}
                />
              </FormField>

              <FormField
                htmlFor={`${formIdPrefix}-manual-url`}
                label="Reference URL"
                hint="Must start with http:// or https://."
                error={fieldErrors?.canonicalUrl}
              >
                <Input
                  id={`${formIdPrefix}-manual-url`}
                  name="canonicalUrl"
                  type="url"
                  maxLength={2048}
                  defaultValue={manualDefaults.canonicalUrl}
                  placeholder="https://..."
                  hasError={Boolean(fieldErrors?.canonicalUrl)}
                />
              </FormField>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                htmlFor={`${formIdPrefix}-manual-doi`}
                label="DOI"
                error={fieldErrors?.doi}
              >
                <Input
                  id={`${formIdPrefix}-manual-doi`}
                  name="doi"
                  type="text"
                  maxLength={256}
                  defaultValue={manualDefaults.doi}
                  placeholder="10.xxxx/..."
                  hasError={Boolean(fieldErrors?.doi)}
                />
              </FormField>

              <FormField
                htmlFor={`${formIdPrefix}-manual-arxiv`}
                label="arXiv ID"
                error={fieldErrors?.arxivId}
              >
                <Input
                  id={`${formIdPrefix}-manual-arxiv`}
                  name="arxivId"
                  type="text"
                  maxLength={128}
                  defaultValue={manualDefaults.arxivId}
                  placeholder="2401.12345"
                  hasError={Boolean(fieldErrors?.arxivId)}
                />
              </FormField>
            </div>

            <FormField
              htmlFor={`${formIdPrefix}-manual-abstract`}
              label="Abstract"
              error={fieldErrors?.abstract}
            >
              <Textarea
                id={`${formIdPrefix}-manual-abstract`}
                name="abstract"
                rows={3}
                maxLength={15000}
                defaultValue={manualDefaults.abstract}
                hasError={Boolean(fieldErrors?.abstract)}
              />
            </FormField>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                htmlFor={`${formIdPrefix}-manual-tags`}
                label="Tags"
                hint="Comma-separated (max 10)"
                error={fieldErrors?.localTags}
              >
                <Input
                  id={`${formIdPrefix}-manual-tags`}
                  name="localTags"
                  type="text"
                  placeholder="e.g. survey, benchmark"
                  hasError={Boolean(fieldErrors?.localTags)}
                />
              </FormField>

              <FormField
                htmlFor={`${formIdPrefix}-manual-note`}
                label="Project note"
                error={fieldErrors?.localSummaryNote}
              >
                <Textarea
                  id={`${formIdPrefix}-manual-note`}
                  name="localSummaryNote"
                  rows={2}
                  maxLength={1000}
                  hasError={Boolean(fieldErrors?.localSummaryNote)}
                />
              </FormField>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SubmitButton
                variant="primary"
                size="md"
                pendingLabel="Saving paper..."
                isPending={isSubmitting}
              >
                Save paper to project
              </SubmitButton>
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={isSubmitting}
                onClick={resetToLookup}
              >
                Back to lookup
              </Button>
            </div>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
