"use client";

import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  segmentedContainerClasses,
  segmentedItemClasses,
} from "@/components/ui/segmented-control";

export interface WorkspacePanelShellProps {
  paperInfo: ReactNode;
  referencePanel: ReactNode;
  children: ReactNode;
  threadCount?: number;
}

type MobileTab = "discussion" | "info" | "reference";

function getDesktopGridClass(
  isInfoOpen: boolean,
  isReferenceOpen: boolean,
): string {
  if (isInfoOpen && isReferenceOpen) {
    return "lg:grid-cols-[280px_minmax(0,1fr)_300px] lg:gap-6";
  }
  if (isInfoOpen && !isReferenceOpen) {
    return "lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-6";
  }
  if (!isInfoOpen && isReferenceOpen) {
    return "lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6";
  }
  return "lg:grid-cols-1";
}

export function CollapsibleAbstract({
  abstract,
}: {
  abstract: string | null | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();

  if (!abstract || abstract.trim().length === 0) {
    return (
      <p className="text-xs italic text-muted">
        No abstract recorded for this paper.
      </p>
    );
  }

  const trimmed = abstract.trim();
  const isLong = trimmed.length > 260;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-secondary">Abstract</span>
        {isLong ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={contentId}
            onClick={() => setExpanded((prev) => !prev)}
            className="text-xs font-medium text-crimson underline hover:text-crimson-hover cursor-pointer"
          >
            {expanded ? "Collapse" : "Read full"}
          </button>
        ) : null}
      </div>
      <p
        id={contentId}
        className={[
          "text-xs leading-relaxed text-ink-secondary whitespace-pre-line",
          !expanded && isLong ? "line-clamp-4" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {trimmed}
      </p>
    </div>
  );
}

export function WorkspacePanelShell({
  paperInfo,
  referencePanel,
  children,
  threadCount,
}: WorkspacePanelShellProps) {
  const [mobileTab, setMobileTab] = useState<MobileTab>("discussion");
  const [isInfoOpen, setIsInfoOpen] = useState(true);
  const [isReferenceOpen, setIsReferenceOpen] = useState(false);

  const tabIdPrefix = useId();
  const desktopGridClass = getDesktopGridClass(isInfoOpen, isReferenceOpen);

  const mobileTabs: ReadonlyArray<{ id: MobileTab; label: string }> = [
    {
      id: "discussion",
      label:
        typeof threadCount === "number"
          ? `Discussion (${threadCount})`
          : "Discussion",
    },
    { id: "info", label: "Paper Details" },
    { id: "reference", label: "Citation Guide" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div
          role="tablist"
          aria-label="Workspace panels"
          className={`${segmentedContainerClasses()} lg:hidden`}
        >
          {mobileTabs.map((tab) => {
            const isSelected = mobileTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`${tabIdPrefix}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`${tabIdPrefix}-panel-${tab.id}`}
                onClick={() => setMobileTab(tab.id)}
                className={segmentedItemClasses(isSelected)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="hidden lg:flex lg:w-full lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              aria-expanded={isInfoOpen}
              onClick={() => setIsInfoOpen((prev) => !prev)}
            >
              {isInfoOpen ? "Hide Paper Details" : "Show Paper Details"}
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={isReferenceOpen ? "primary" : "secondary"}
              size="sm"
              aria-expanded={isReferenceOpen}
              onClick={() => setIsReferenceOpen((prev) => !prev)}
            >
              {isReferenceOpen ? "Hide Citation Guide" : "Citation Guide"}
            </Button>
          </div>
        </div>
      </div>

      <div className={`grid grid-cols-1 lg:items-start ${desktopGridClass}`}>
        <aside
          id={`${tabIdPrefix}-panel-info`}
          aria-label="Paper info"
          className={[
            "min-w-0",
            mobileTab === "info" ? "block" : "hidden",
            isInfoOpen
              ? "lg:sticky lg:top-20 lg:block lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:overscroll-contain"
              : "lg:hidden",
          ].join(" ")}
        >
          {paperInfo}
        </aside>

        <section
          id={`${tabIdPrefix}-panel-discussion`}
          aria-label="Paper discussion"
          className={[
            "min-w-0 w-full",
            mobileTab === "discussion" ? "block" : "hidden lg:block",
          ].join(" ")}
        >
          <div className="w-full">{children}</div>
        </section>

        <aside
          id={`${tabIdPrefix}-panel-reference`}
          aria-label="Citation guide"
          className={[
            "min-w-0",
            mobileTab === "reference" ? "block" : "hidden",
            isReferenceOpen
              ? "lg:sticky lg:top-20 lg:block lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:overscroll-contain"
              : "lg:hidden",
          ].join(" ")}
        >
          {referencePanel}
        </aside>
      </div>
    </div>
  );
}
