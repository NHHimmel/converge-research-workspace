import { describe, expect, it } from "vitest";
import { renderLatexToString } from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/katex-render";
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  sanitizeMarkdownHref,
} from "@/app/(workspace)/groups/[groupId]/projects/[projectId]/papers/[projectPaperId]/_components/markdown-parser";

describe("markdown-parser - standard Markdown formatting", () => {
  it("parses bold, italic, bold+italic, inline code, and safe http/https links", () => {
    const nodes = parseInlineMarkdown(
      "Use **bold**, *italic*, ***both***, `code_fn()`, and [arXiv](https://arxiv.org/abs/2401.12345).",
    );

    expect(nodes).toEqual([
      { type: "text", value: "Use " },
      { type: "strong", children: [{ type: "text", value: "bold" }] },
      { type: "text", value: ", " },
      { type: "em", children: [{ type: "text", value: "italic" }] },
      { type: "text", value: ", " },
      { type: "strong_em", children: [{ type: "text", value: "both" }] },
      { type: "text", value: ", " },
      { type: "code", value: "code_fn()" },
      { type: "text", value: ", and " },
      {
        type: "link",
        href: "https://arxiv.org/abs/2401.12345",
        children: [{ type: "text", value: "arXiv" }],
      },
      { type: "text", value: "." },
    ]);
  });

  it("preserves snake_case identifiers without turning underscores into italics", () => {
    const nodes = parseInlineMarkdown("Check kv_cache_size and max_seq_len.");
    expect(nodes).toEqual([
      { type: "text", value: "Check kv_cache_size and max_seq_len." },
    ]);
  });

  it("parses bullet lists, numbered lists, blockquotes, headings, and fenced code blocks", () => {
    const source = [
      "## Key Findings",
      "",
      "- First **bullet**",
      "- Second item with `inline()`",
      "",
      "1. Step one",
      "2. Step two",
      "",
      "> Quoted claim from Section 3",
      "> with a second line",
      "",
      "```python",
      "def score(x):",
      "    return x * 2",
      "```",
    ].join("\n");

    const blocks = parseMarkdownBlocks(source);

    expect(blocks[0]).toEqual({
      type: "heading",
      level: 2,
      children: [{ type: "text", value: "Key Findings" }],
    });
    expect(blocks[1]).toEqual({
      type: "list",
      ordered: false,
      items: [
        [
          { type: "text", value: "First " },
          { type: "strong", children: [{ type: "text", value: "bullet" }] },
        ],
        [
          { type: "text", value: "Second item with " },
          { type: "code", value: "inline()" },
        ],
      ],
    });
    expect(blocks[2]).toEqual({
      type: "list",
      ordered: true,
      items: [
        [{ type: "text", value: "Step one" }],
        [{ type: "text", value: "Step two" }],
      ],
    });
    expect(blocks[3]).toEqual({
      type: "blockquote",
      blocks: [
        {
          type: "paragraph",
          children: [
            { type: "text", value: "Quoted claim from Section 3" },
            { type: "break" },
            { type: "text", value: "with a second line" },
          ],
        },
      ],
    });
    expect(blocks[4]).toEqual({
      type: "code_block",
      language: "python",
      code: "def score(x):\n    return x * 2",
    });
  });
});

describe("markdown-parser & katex-render - LaTeX math support", () => {
  it("parses inline ($...$) and block ($$...$$) LaTeX equations without misparsing currency", () => {
    const source = [
      "The loss is $\\mathcal{L}(\\theta) = \\frac{1}{n} \\sum_{i=1}^n \\ell_i$, costing $5 to $10 in compute.",
      "",
      "$$",
      "\\nabla_\\theta J(\\theta) = \\mathbb{E}[R \\nabla_\\theta \\log \\pi_\\theta(a|s)]",
      "$$",
      "",
      "$$E = mc^2$$",
    ].join("\n");

    const blocks = parseMarkdownBlocks(source);
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toEqual({
      type: "paragraph",
      children: [
        { type: "text", value: "The loss is " },
        {
          type: "inline_math",
          tex: "\\mathcal{L}(\\theta) = \\frac{1}{n} \\sum_{i=1}^n \\ell_i",
        },
        { type: "text", value: ", costing $5 to $10 in compute." },
      ],
    });
    expect(blocks[1]).toEqual({
      type: "math_block",
      tex: "\\nabla_\\theta J(\\theta) = \\mathbb{E}[R \\nabla_\\theta \\log \\pi_\\theta(a|s)]",
    });
    expect(blocks[2]).toEqual({
      type: "math_block",
      tex: "E = mc^2",
    });
  });

  it("does not parse LaTeX inside inline code or fenced code blocks", () => {
    const blocks = parseMarkdownBlocks(
      "Inline `$x + y$` and:\n```\n$$a + b$$\n```",
    );
    expect(blocks[0]).toEqual({
      type: "paragraph",
      children: [
        { type: "text", value: "Inline " },
        { type: "code", value: "$x + y$" },
        { type: "text", value: " and:" },
      ],
    });
    expect(blocks[1]).toEqual({
      type: "code_block",
      language: null,
      code: "$$a + b$$",
    });
  });

  it("renders inline and display LaTeX via KaTeX and handles malformed LaTeX safely", () => {
    const inlineHtml = renderLatexToString("\\alpha + \\beta^2", false);
    expect(inlineHtml).toContain("katex");
    expect(inlineHtml).toContain("<math");
    expect(inlineHtml).not.toContain("katex-display");

    const displayHtml = renderLatexToString(
      "\\sum_{i=1}^{n} x_i = \\mu",
      true,
    );
    expect(displayHtml).toContain("katex-display");
    expect(displayHtml).toContain("<math");

    // Malformed LaTeX must not throw
    const invalidHtml = renderLatexToString("\\frac{1}{", false);
    expect(invalidHtml).toContain("katex-error");
  });

  it("parses inline Markdown and LaTeX cleanly for thread titles and opening prompts", () => {
    const nodes = parseInlineMarkdown(
      "Does **Theorem 1** imply $E = mc^2$ for *sparse* `kv_cache`?",
    );
    expect(nodes).toEqual([
      { type: "text", value: "Does " },
      { type: "strong", children: [{ type: "text", value: "Theorem 1" }] },
      { type: "text", value: " imply " },
      { type: "inline_math", tex: "E = mc^2" },
      { type: "text", value: " for " },
      { type: "em", children: [{ type: "text", value: "sparse" }] },
      { type: "text", value: " " },
      { type: "code", value: "kv_cache" },
      { type: "text", value: "?" },
    ]);
  });
});

describe("XSS and HTML sanitization", () => {
  it("blocks javascript:, data:, vbscript:, file:, and control-char URLs while allowing http/https", () => {
    expect(sanitizeMarkdownHref("https://doi.org/10.1145/12345")).toBe(
      "https://doi.org/10.1145/12345",
    );
    expect(sanitizeMarkdownHref("http://example.edu/paper")).toBe(
      "http://example.edu/paper",
    );

    expect(sanitizeMarkdownHref("javascript:alert(1)")).toBeNull();
    expect(sanitizeMarkdownHref("JAVASCRIPT:alert(1)")).toBeNull();
    expect(sanitizeMarkdownHref("  javascript:alert(1)")).toBeNull();
    expect(sanitizeMarkdownHref("java\tscript:alert(1)")).toBeNull();
    expect(
      sanitizeMarkdownHref("data:text/html,<script>alert(1)</script>"),
    ).toBeNull();
    expect(sanitizeMarkdownHref("vbscript:msgbox(1)")).toBeNull();
    expect(sanitizeMarkdownHref("file:///etc/passwd")).toBeNull();
    expect(sanitizeMarkdownHref("//evil.example/payload")).toBeNull();
  });

  it("neutralizes unsafe Markdown links into inert text nodes", () => {
    const nodes = parseInlineMarkdown(
      "Click [here](javascript:alert(1)) or [payload](data:text/html;base64,PHNjcmlwdD4=).",
    );
    const hasLinkNode = nodes.some((node) => node.type === "link");
    expect(hasLinkNode).toBe(false);
    expect(nodes).toEqual([
      { type: "text", value: "Click here or payload." },
    ]);
  });

  it("keeps raw HTML tags as plain text nodes rather than executable HTML", () => {
    const payload =
      '<script>alert("xss")</script> <img src=x onerror=alert(1)> <iframe src="https://evil.test"></iframe>';
    const blocks = parseMarkdownBlocks(payload);

    expect(blocks).toEqual([
      {
        type: "paragraph",
        children: [{ type: "text", value: payload }],
      },
    ]);
  });

  it("blocks LaTeX trust/HTML/link injection vectors via KaTeX trust: false", () => {
    const hrefInjection = renderLatexToString(
      "\\href{javascript:alert(1)}{click}",
      false,
    );
    expect(hrefInjection).not.toMatch(/<a[\s>]/i);
    expect(hrefInjection).not.toMatch(/\bhref\s*=/i);
    expect(hrefInjection).toContain("#A52A35");

    const htmlClassInjection = renderLatexToString(
      "\\htmlClass{evil}{x}",
      false,
    );
    expect(htmlClassInjection).not.toContain('class="evil"');
    expect(htmlClassInjection).toContain("#A52A35");

    // Macro expansion bomb should safely halt under maxExpand limit
    const bomb = renderLatexToString(
      "\\def\\a{\\a\\a}\\a",
      false,
    );
    expect(typeof bomb).toBe("string");
  });
});
