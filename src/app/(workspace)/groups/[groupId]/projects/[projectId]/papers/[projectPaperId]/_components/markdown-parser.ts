export type InlineNode =
  | { type: "text"; value: string }
  | { type: "break" }
  | { type: "code"; value: string }
  | { type: "inline_math"; tex: string }
  | { type: "strong"; children: InlineNode[] }
  | { type: "em"; children: InlineNode[] }
  | { type: "strong_em"; children: InlineNode[] }
  | { type: "link"; href: string; children: InlineNode[] };

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; children: InlineNode[] }
  | { type: "paragraph"; children: InlineNode[] }
  | { type: "code_block"; language: string | null; code: string }
  | { type: "math_block"; tex: string }
  | { type: "blockquote"; blocks: MarkdownBlock[] }
  | { type: "list"; ordered: boolean; items: InlineNode[][] }
  | { type: "hr" };

const MAX_BLOCK_DEPTH = 4;
const MAX_INLINE_DEPTH = 6;
const ESCAPABLE_CHARS = new Set([
  "\\",
  "`",
  "*",
  "_",
  "{",
  "}",
  "[",
  "]",
  "(",
  ")",
  "#",
  "+",
  "-",
  ".",
  "!",
  "$",
  ">",
]);

/**
 * Strictly allows only http:// and https:// URLs with a non-empty hostname.
 * Blocks javascript:, data:, vbscript:, file:, protocol-relative //, and control characters.
 */
export function sanitizeMarkdownHref(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) {
    return null;
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.hostname.length === 0
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9]/.test(ch));
}

function findClosingInlineMath(input: string, startIndex: number): number {
  let i = startIndex;
  while (i < input.length) {
    const ch = input[i];
    if (ch === "\\" && i + 1 < input.length) {
      i += 2;
      continue;
    }
    if (ch === "\n") {
      return -1;
    }
    if (ch === "$") {
      // Closing $ must not be preceded by whitespace and not followed by a digit (currency guard)
      const prev = input[i - 1];
      const next = input[i + 1];
      if (
        prev !== " " &&
        prev !== "\t" &&
        next !== "$" &&
        !(next && /[0-9]/.test(next))
      ) {
        return i;
      }
      return -1;
    }
    i += 1;
  }
  return -1;
}

function findClosingDelimiter(
  input: string,
  startIndex: number,
  delimiter: string,
): number {
  let i = startIndex;
  while (i <= input.length - delimiter.length) {
    if (input[i] === "\\" && i + 1 < input.length) {
      i += 2;
      continue;
    }
    if (input.startsWith(delimiter, i)) {
      if (delimiter === "_" && isWordChar(input[i + 1])) {
        i += 1;
        continue;
      }
      return i;
    }
    i += 1;
  }
  return -1;
}

function pushText(nodes: InlineNode[], value: string) {
  if (!value) {
    return;
  }
  const last = nodes[nodes.length - 1];
  if (last && last.type === "text") {
    last.value += value;
  } else {
    nodes.push({ type: "text", value });
  }
}

export function parseInlineMarkdown(
  input: string,
  depth = 0,
): InlineNode[] {
  if (!input) {
    return [];
  }
  if (depth >= MAX_INLINE_DEPTH) {
    return [{ type: "text", value: input }];
  }

  const nodes: InlineNode[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i]!;

    // Soft line break inside paragraph
    if (ch === "\n") {
      nodes.push({ type: "break" });
      i += 1;
      continue;
    }

    // Backslash escapes
    if (ch === "\\" && i + 1 < input.length && ESCAPABLE_CHARS.has(input[i + 1]!)) {
      pushText(nodes, input[i + 1]!);
      i += 2;
      continue;
    }

    // Inline code (`...` or ``...``)
    if (ch === "`") {
      const fence = input.startsWith("``", i) ? "``" : "`";
      const closeIdx = input.indexOf(fence, i + fence.length);
      if (closeIdx !== -1) {
        const codeContent = input.slice(i + fence.length, closeIdx);
        if (codeContent.length > 0 && !codeContent.includes("\n")) {
          nodes.push({ type: "code", value: codeContent.trim() || codeContent });
          i = closeIdx + fence.length;
          continue;
        }
      }
    }

    // Inline math ($...$) — skip double $$ unless matched inline
    if (ch === "$") {
      if (input[i + 1] === "$") {
        const closeIdx = input.indexOf("$$", i + 2);
        if (closeIdx !== -1) {
          const tex = input.slice(i + 2, closeIdx).trim();
          if (tex.length > 0 && !tex.includes("\n")) {
            nodes.push({ type: "inline_math", tex });
            i = closeIdx + 2;
            continue;
          }
        }
      } else {
        const next = input[i + 1];
        if (next && next !== " " && next !== "\t" && next !== "\n" && next !== "$") {
          const closeIdx = findClosingInlineMath(input, i + 1);
          if (closeIdx > i + 1) {
            const tex = input.slice(i + 1, closeIdx);
            nodes.push({ type: "inline_math", tex });
            i = closeIdx + 1;
            continue;
          }
        }
      }
    }

    // Markdown link [label](url)
    if (ch === "[") {
      let labelEnd = -1;
      let bracketDepth = 1;
      for (let j = i + 1; j < input.length; j += 1) {
        if (input[j] === "\\" && j + 1 < input.length) {
          j += 1;
          continue;
        }
        if (input[j] === "[") {
          bracketDepth += 1;
        } else if (input[j] === "]") {
          bracketDepth -= 1;
          if (bracketDepth === 0) {
            labelEnd = j;
            break;
          }
        } else if (input[j] === "\n") {
          break;
        }
      }

      if (labelEnd !== -1 && input[labelEnd + 1] === "(") {
        let urlEnd = -1;
        let parenDepth = 1;
        for (let j = labelEnd + 2; j < input.length; j += 1) {
          if (input[j] === "(") {
            parenDepth += 1;
          } else if (input[j] === ")") {
            parenDepth -= 1;
            if (parenDepth === 0) {
              urlEnd = j;
              break;
            }
          } else if (input[j] === "\n") {
            break;
          }
        }

        if (urlEnd !== -1) {
          const rawLabel = input.slice(i + 1, labelEnd);
          const rawUrl = input.slice(labelEnd + 2, urlEnd);
          const safeHref = sanitizeMarkdownHref(rawUrl);
          if (safeHref) {
            nodes.push({
              type: "link",
              href: safeHref,
              children: parseInlineMarkdown(rawLabel, depth + 1),
            });
          } else {
            // Neutralize unsafe URLs (e.g. javascript:, data:) into plain text
            const labelChildren = parseInlineMarkdown(rawLabel, depth + 1);
            if (labelChildren.length > 0) {
              for (const child of labelChildren) {
                if (child.type === "text") {
                  pushText(nodes, child.value);
                } else {
                  nodes.push(child);
                }
              }
            } else {
              pushText(nodes, rawLabel);
            }
          }
          i = urlEnd + 1;
          continue;
        }
      }
    }

    // Bold + italic (***...***)
    if (input.startsWith("***", i) && input[i + 3] && input[i + 3] !== " ") {
      const closeIdx = findClosingDelimiter(input, i + 3, "***");
      if (closeIdx > i + 3 && input[closeIdx - 1] !== " ") {
        nodes.push({
          type: "strong_em",
          children: parseInlineMarkdown(input.slice(i + 3, closeIdx), depth + 1),
        });
        i = closeIdx + 3;
        continue;
      }
    }

    // Bold (**...** or __...__)
    if (
      (input.startsWith("**", i) ||
        (input.startsWith("__", i) && !isWordChar(input[i - 1]))) &&
      input[i + 2] &&
      input[i + 2] !== " "
    ) {
      const delim = input.slice(i, i + 2);
      const closeIdx = findClosingDelimiter(input, i + 2, delim);
      if (
        closeIdx > i + 2 &&
        input[closeIdx - 1] !== " " &&
        !(delim === "__" && isWordChar(input[closeIdx + 2]))
      ) {
        nodes.push({
          type: "strong",
          children: parseInlineMarkdown(input.slice(i + 2, closeIdx), depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic (*...* or _..._)
    if (
      (ch === "*" || (ch === "_" && !isWordChar(input[i - 1]))) &&
      input[i + 1] &&
      input[i + 1] !== " " &&
      input[i + 1] !== ch
    ) {
      const closeIdx = findClosingDelimiter(input, i + 1, ch);
      if (
        closeIdx > i + 1 &&
        input[closeIdx - 1] !== " " &&
        !(ch === "_" && isWordChar(input[closeIdx + 1]))
      ) {
        nodes.push({
          type: "em",
          children: parseInlineMarkdown(input.slice(i + 1, closeIdx), depth + 1),
        });
        i = closeIdx + 1;
        continue;
      }
    }

    pushText(nodes, ch);
    i += 1;
  }

  return nodes;
}

const FENCE_OPEN_RE = /^```([A-Za-z0-9_+-]{0,24})?\s*$/;
const FENCE_CLOSE_RE = /^```\s*$/;
const HEADING_RE = /^(#{1,3})\s+(.+)$/;
const UNORDERED_ITEM_RE = /^\s*[-*+]\s+(.*)$/;
const ORDERED_ITEM_RE = /^\s*\d+[.)]\s+(.*)$/;
const BLOCKQUOTE_RE = /^\s*>\s?(.*)$/;
const HR_RE = /^\s*(?:---+|\*\*\*+|___+)\s*$/;
const SINGLE_LINE_MATH_BLOCK_RE = /^\$\$(.+?)\$\$\s*$/;

function isBlockStarter(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return true;
  }
  return (
    FENCE_OPEN_RE.test(trimmed) ||
    trimmed === "$$" ||
    SINGLE_LINE_MATH_BLOCK_RE.test(trimmed) ||
    HEADING_RE.test(trimmed) ||
    BLOCKQUOTE_RE.test(line) ||
    UNORDERED_ITEM_RE.test(line) ||
    ORDERED_ITEM_RE.test(line) ||
    HR_RE.test(line)
  );
}

export function parseMarkdownBlocks(
  input: string,
  depth = 0,
): MarkdownBlock[] {
  const normalized = input.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();

    // Skip blank lines
    if (trimmed.length === 0) {
      i += 1;
      continue;
    }

    // Fenced code block (```lang ... ```)
    const fenceMatch = FENCE_OPEN_RE.exec(trimmed);
    if (fenceMatch) {
      const language = fenceMatch[1]?.trim() || null;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_RE.test(lines[i]!.trim())) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length && FENCE_CLOSE_RE.test(lines[i]!.trim())) {
        i += 1;
      }
      blocks.push({
        type: "code_block",
        language,
        code: codeLines.join("\n"),
      });
      continue;
    }

    // Single-line display math block ($$...$$)
    const singleMathMatch = SINGLE_LINE_MATH_BLOCK_RE.exec(trimmed);
    if (singleMathMatch && singleMathMatch[1]?.trim()) {
      blocks.push({
        type: "math_block",
        tex: singleMathMatch[1].trim(),
      });
      i += 1;
      continue;
    }

    // Multi-line display math block ($$ ... $$)
    if (trimmed === "$$" || trimmed.startsWith("$$")) {
      const mathLines: string[] = [];
      const firstRest = trimmed.slice(2).trim();
      if (firstRest.length > 0) {
        mathLines.push(firstRest);
      }
      let foundClose = false;
      let j = i + 1;
      while (j < lines.length) {
        const currentTrimmed = lines[j]!.trim();
        if (currentTrimmed === "$$") {
          foundClose = true;
          j += 1;
          break;
        }
        if (currentTrimmed.endsWith("$$") && currentTrimmed.length > 2) {
          mathLines.push(currentTrimmed.slice(0, -2).trim());
          foundClose = true;
          j += 1;
          break;
        }
        mathLines.push(lines[j]!);
        j += 1;
      }
      if (foundClose) {
        const tex = mathLines.join("\n").trim();
        if (tex.length > 0) {
          blocks.push({ type: "math_block", tex });
        }
        i = j;
        continue;
      }
    }

    // Horizontal rule
    if (HR_RE.test(rawLine)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Heading (#, ##, ###)
    const headingMatch = HEADING_RE.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length as 1 | 2 | 3;
      blocks.push({
        type: "heading",
        level,
        children: parseInlineMarkdown(headingMatch[2]!.trim()),
      });
      i += 1;
      continue;
    }

    // Blockquote (> ...)
    if (BLOCKQUOTE_RE.test(rawLine) && depth < MAX_BLOCK_DEPTH) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const match = BLOCKQUOTE_RE.exec(lines[i]!);
        if (!match) {
          break;
        }
        quoteLines.push(match[1]!);
        i += 1;
      }
      blocks.push({
        type: "blockquote",
        blocks: parseMarkdownBlocks(quoteLines.join("\n"), depth + 1),
      });
      continue;
    }

    // Unordered list (- / * / +)
    if (UNORDERED_ITEM_RE.test(rawLine)) {
      const items: InlineNode[][] = [];
      while (i < lines.length) {
        const match = UNORDERED_ITEM_RE.exec(lines[i]!);
        if (!match) {
          break;
        }
        items.push(parseInlineMarkdown(match[1]!.trim()));
        i += 1;
      }
      blocks.push({ type: "list", ordered: false, items });
      continue;
    }

    // Ordered list (1. / 1))
    if (ORDERED_ITEM_RE.test(rawLine)) {
      const items: InlineNode[][] = [];
      while (i < lines.length) {
        const match = ORDERED_ITEM_RE.exec(lines[i]!);
        if (!match) {
          break;
        }
        items.push(parseInlineMarkdown(match[1]!.trim()));
        i += 1;
      }
      blocks.push({ type: "list", ordered: true, items });
      continue;
    }

    // Paragraph (consume consecutive non-starter lines)
    const paraLines: string[] = [rawLine];
    i += 1;
    while (i < lines.length && !isBlockStarter(lines[i]!)) {
      paraLines.push(lines[i]!);
      i += 1;
    }
    blocks.push({
      type: "paragraph",
      children: parseInlineMarkdown(paraLines.join("\n")),
    });
  }

  return blocks;
}
