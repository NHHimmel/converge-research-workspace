"use client";

import { lazy, Suspense } from "react";

const LazyMarkdownRenderer = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/markdown-content"
  ).then((mod) => ({ default: mod.MarkdownMathContent })),
);

const LazyInlineMarkdownRenderer = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/markdown-content"
  ).then((mod) => ({ default: mod.InlineMarkdownMathContent })),
);

const INLINE_SYNTAX_RE = /[$*_`\\[\]]/;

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

export interface LazyInlineMarkdownMathProps {
  content: string;
  className?: string;
  allowLinks?: boolean;
  inverted?: boolean;
}

export function LazyInlineMarkdownMath({
  content,
  className,
  allowLinks = false,
  inverted = false,
}: LazyInlineMarkdownMathProps) {
  if (!INLINE_SYNTAX_RE.test(content)) {
    return <span className={className}>{content}</span>;
  }

  return (
    <Suspense fallback={<span className={className}>{content}</span>}>
      <LazyInlineMarkdownRenderer
        content={content}
        className={className}
        allowLinks={allowLinks}
        inverted={inverted}
      />
    </Suspense>
  );
}
