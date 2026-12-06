"use client";

import { Fragment, lazy, Suspense, useMemo, type ReactNode } from "react";
import {
  parseMarkdownBlocks,
  type InlineNode,
  type MarkdownBlock,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/markdown-parser";

const LazyKatexMath = lazy(() =>
  import(
    "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/katex-math"
  ).then((mod) => ({ default: mod.KatexMath })),
);

function MathFallback({ tex }: { tex: string }) {
  return (
    <span className="inline-block rounded bg-surface-subtle px-1 py-0.5 font-mono text-xs text-muted">
      {tex}
    </span>
  );
}

function renderInlineNodes(nodes: InlineNode[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.value}</Fragment>;
      case "break":
        return <br key={key} />;
      case "code":
        return (
          <code
            key={key}
            className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.8125rem] text-crimson-ink"
          >
            {node.value}
          </code>
        );
      case "inline_math":
        return (
          <Suspense key={key} fallback={<MathFallback tex={node.tex} />}>
            <LazyKatexMath tex={node.tex} displayMode={false} />
          </Suspense>
        );
      case "strong":
        return (
          <strong key={key} className="font-semibold text-ink">
            {renderInlineNodes(node.children, key)}
          </strong>
        );
      case "em":
        return (
          <em key={key} className="italic">
            {renderInlineNodes(node.children, key)}
          </em>
        );
      case "strong_em":
        return (
          <strong key={key} className="font-semibold italic text-ink">
            {renderInlineNodes(node.children, key)}
          </strong>
        );
      case "link":
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-crimson underline decoration-crimson-border underline-offset-2 transition-colors hover:text-crimson-hover hover:decoration-crimson"
          >
            {renderInlineNodes(node.children, key)}
          </a>
        );
    }
  });
}

function renderBlocks(blocks: MarkdownBlock[], keyPrefix: string): ReactNode[] {
  return blocks.map((block, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (block.type) {
      case "heading": {
        const sizeClass =
          block.level === 1
            ? "font-serif text-base font-semibold text-ink"
            : block.level === 2
              ? "font-serif text-[0.9375rem] font-semibold text-ink"
              : "text-sm font-semibold text-ink";
        return (
          <p key={key} className={sizeClass}>
            {renderInlineNodes(block.children, key)}
          </p>
        );
      }
      case "paragraph":
        return (
          <p key={key} className="leading-relaxed text-ink">
            {renderInlineNodes(block.children, key)}
          </p>
        );
      case "code_block":
        return (
          <div
            key={key}
            className="overflow-hidden rounded-md border border-border bg-surface-subtle/90"
          >
            {block.language ? (
              <div className="border-b border-border bg-surface-subtle px-3 py-1 font-mono text-[11px] font-medium text-muted">
                {block.language}
              </div>
            ) : null}
            <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-ink">
              <code>{block.code}</code>
            </pre>
          </div>
        );
      case "math_block":
        return (
          <Suspense key={key} fallback={<MathFallback tex={block.tex} />}>
            <LazyKatexMath tex={block.tex} displayMode />
          </Suspense>
        );
      case "blockquote":
        return (
          <blockquote
            key={key}
            className="space-y-1.5 rounded-r-md border-l-2 border-crimson-border bg-crimson-tint/60 py-1.5 pr-3 pl-3.5 text-ink-secondary"
          >
            {renderBlocks(block.blocks, key)}
          </blockquote>
        );
      case "list":
        return block.ordered ? (
          <ol
            key={key}
            className="list-decimal space-y-1 pl-5 text-ink marker:text-muted"
          >
            {block.items.map((item, itemIdx) => (
              <li key={`${key}-item-${itemIdx}`} className="leading-relaxed">
                {renderInlineNodes(item, `${key}-item-${itemIdx}`)}
              </li>
            ))}
          </ol>
        ) : (
          <ul
            key={key}
            className="list-disc space-y-1 pl-5 text-ink marker:text-crimson"
          >
            {block.items.map((item, itemIdx) => (
              <li key={`${key}-item-${itemIdx}`} className="leading-relaxed">
                {renderInlineNodes(item, `${key}-item-${itemIdx}`)}
              </li>
            ))}
          </ul>
        );
      case "hr":
        return <hr key={key} className="my-2 border-border" />;
    }
  });
}

export interface MarkdownMathContentProps {
  content: string;
  className?: string;
}

export function MarkdownMathContent({
  content,
  className,
}: MarkdownMathContentProps) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  return (
    <div
      className={[
        "space-y-2.5 text-sm leading-relaxed text-ink break-words",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {renderBlocks(blocks, "md")}
    </div>
  );
}
