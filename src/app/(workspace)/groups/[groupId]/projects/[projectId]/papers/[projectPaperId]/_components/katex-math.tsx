"use client";

import "katex/dist/katex.min.css";
import { useEffect, useRef } from "react";
import { renderLatexToElement } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/katex-render";

export interface KatexMathProps {
  tex: string;
  displayMode?: boolean;
}

export function KatexMath({ tex, displayMode = false }: KatexMathProps) {
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    renderLatexToElement(tex, el, displayMode);
  }, [tex, displayMode]);

  if (displayMode) {
    return (
      <div className="my-2 overflow-x-auto overflow-y-hidden rounded-md border border-border bg-canvas px-4 py-2.5 text-center text-ink">
        <span ref={containerRef} className="inline-block align-middle" />
      </div>
    );
  }

  return (
    <span
      ref={containerRef}
      className="inline overflow-visible align-baseline text-current"
    />
  );
}
