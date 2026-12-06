"use client";

import { lazy, Suspense } from "react";

const LazyMarkdownRenderer = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/markdown-content"
  ).then((mod) => ({ default: mod.MarkdownMathContent })),
);

export interface LazyMarkdownMathContentProps {
  content: string;
  className?: string;
}

export function LazyMarkdownMathContent({
  content,
  className,
}: LazyMarkdownMathContentProps) {
  return (
    <Suspense
      fallback={
        <p
          className={[
            "text-sm leading-relaxed text-ink whitespace-pre-line",
            className,
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {content}
        </p>
      }
    >
      <LazyMarkdownRenderer content={content} className={className} />
    </Suspense>
  );
}
