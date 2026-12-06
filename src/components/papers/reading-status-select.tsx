"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { SpinnerIcon } from "@/components/ui/icons";
import type { ReadingStatus } from "@/lib/validation/primitives";
import { updateReadingStatusAction } from "@/modules/papers/actions";
import {
  READING_STATUS_LABELS,
  READING_STATUS_VARIANTS,
} from "@/modules/papers/types";

export { READING_STATUS_LABELS, READING_STATUS_VARIANTS };

const STATUS_OPTIONS: ReadingStatus[] = [
  "unread",
  "reading",
  "read",
  "reviewed",
];

const STATUS_SELECT_TONE: Record<ReadingStatus, string> = {
  unread: "border-border-strong bg-surface text-ink",
  reading: "border-crimson-border bg-crimson-tint text-crimson-ink",
  read: "border-emerald-300 bg-emerald-50 text-emerald-900",
  reviewed: "border-emerald-400 bg-emerald-50 text-emerald-950",
};

export interface ReadingStatusSelectProps {
  groupId: string;
  projectId: string;
  projectPaperId: string;
  initialStatus: ReadingStatus;
  compact?: boolean;
}

export function ReadingStatusSelect({
  groupId,
  projectId,
  projectPaperId,
  initialStatus,
  compact = false,
}: ReadingStatusSelectProps) {
  const selectId = useId();
  const [status, setStatus] = useState<ReadingStatus>(initialStatus);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<string>("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setStatus(initialStatus);
  }, [initialStatus]);

  function handleChange(nextValue: string) {
    if (!STATUS_OPTIONS.includes(nextValue as ReadingStatus)) {
      return;
    }
    const nextStatus = nextValue as ReadingStatus;
    const previousStatus = status;
    if (nextStatus === previousStatus) {
      return;
    }

    setStatus(nextStatus);
    setErrorMessage(null);
    setAnnouncement(
      `Updating reading status to ${READING_STATUS_LABELS[nextStatus]}.`,
    );

    const formData = new FormData();
    formData.set("groupId", groupId);
    formData.set("projectId", projectId);
    formData.set("projectPaperId", projectPaperId);
    formData.set("status", nextStatus);

    startTransition(async () => {
      try {
        const result = await updateReadingStatusAction(null, formData);
        if (!result.ok) {
          setStatus(previousStatus);
          setErrorMessage(result.error);
          setAnnouncement(`Could not update reading status: ${result.error}`);
          return;
        }
        const confirmedStatus = result.data?.status ?? nextStatus;
        setStatus(confirmedStatus);
        setAnnouncement(
          `Reading status updated to ${READING_STATUS_LABELS[confirmedStatus]}.`,
        );
      } catch {
        setStatus(previousStatus);
        const fallback = "Unable to update reading status right now.";
        setErrorMessage(fallback);
        setAnnouncement(`Could not update reading status: ${fallback}`);
      }
    });
  }

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <div className="inline-flex items-center gap-1.5">
        <label
          htmlFor={selectId}
          className={
            compact
              ? "sr-only"
              : "text-xs font-medium text-muted whitespace-nowrap"
          }
        >
          My status
        </label>
        <div className="relative inline-flex items-center">
          <select
            id={selectId}
            aria-label="My reading status"
            aria-busy={isPending}
            value={status}
            disabled={isPending}
            onChange={(event) => handleChange(event.target.value)}
            className={[
              "rounded-md border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-crimson disabled:cursor-wait disabled:opacity-70 cursor-pointer",
              compact ? "h-8 px-2 py-1 text-xs" : "h-9 px-2.5 py-1.5 text-sm",
              isPending ? "pr-7" : "",
              STATUS_SELECT_TONE[status],
            ].join(" ")}
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {READING_STATUS_LABELS[option]}
              </option>
            ))}
          </select>
          {isPending ? (
            <SpinnerIcon className="pointer-events-none absolute right-2 h-3 w-3 text-crimson" />
          ) : null}
        </div>
      </div>

      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>

      {errorMessage ? (
        <span
          role="alert"
          className="max-w-[14rem] text-right text-xs font-medium text-red-700"
        >
          {errorMessage}
        </span>
      ) : null}
    </div>
  );
}
