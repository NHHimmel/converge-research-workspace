import katex, { type KatexOptions } from "katex";

export const SAFE_KATEX_OPTIONS: Readonly<KatexOptions> = {
  throwOnError: false,
  strict: "ignore",
  trust: false,
  maxSize: 20,
  maxExpand: 500,
  errorColor: "#A52A35",
};

export function renderLatexToElement(
  tex: string,
  element: HTMLElement,
  displayMode: boolean,
): void {
  katex.render(tex, element, {
    ...SAFE_KATEX_OPTIONS,
    displayMode,
  });
}

export function renderLatexToString(tex: string, displayMode: boolean): string {
  return katex.renderToString(tex, {
    ...SAFE_KATEX_OPTIONS,
    displayMode,
  });
}
