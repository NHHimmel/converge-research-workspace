import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  boundedString,
  candidateTypeSchema,
  contributionTypeSchema,
  emailSchema,
  epistemicRoleSchema,
  formatZodErrors,
  groupRoleSchema,
  paginationQuerySchema,
  projectStatusSchema,
  readingStatusSchema,
  safeHttpUrlSchema,
  uuidSchema,
  verificationStateSchema,
} from "@/lib/validation/primitives";

describe("validation/primitives", () => {
  it("validates UUIDs strictly", () => {
    expect(uuidSchema.parse("11111111-1111-4111-8111-111111111111")).toBe(
      "11111111-1111-4111-8111-111111111111",
    );
    expect(uuidSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(uuidSchema.safeParse("").success).toBe(false);
  });

  it("normalizes and bounds emails", () => {
    expect(emailSchema.parse("  Researcher.Name@University.EDU  ")).toBe(
      "researcher.name@university.edu",
    );

    const tooLongLocal = `${"a".repeat(310)}@example.com`;
    expect(tooLongLocal.length).toBeGreaterThan(320);
    expect(emailSchema.safeParse(tooLongLocal).success).toBe(false);
    expect(emailSchema.safeParse("bad-email").success).toBe(false);
    expect(emailSchema.safeParse("user\0@example.com").success).toBe(false);
  });

  it("allows http/https URLs and blocks dangerous URI schemes", () => {
    expect(safeHttpUrlSchema.parse("  https://arxiv.org/abs/2401.00001  ")).toBe(
      "https://arxiv.org/abs/2401.00001",
    );
    expect(safeHttpUrlSchema.parse("http://localhost:3000/papers")).toBe(
      "http://localhost:3000/papers",
    );

    const dangerousUrls = [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(document.cookie)",
      "java\tscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
      "vbscript:msgbox(1)",
      "ftp://example.com/paper.pdf",
      "/relative/path",
      "https://example.com/\0bad",
      "",
    ];

    for (const url of dangerousUrls) {
      expect(safeHttpUrlSchema.safeParse(url).success).toBe(false);
    }
  });

  it("trims bounded strings, enforces length, and rejects NUL bytes", () => {
    const titleSchema = boundedString(3, 10);

    expect(titleSchema.parse("  Paper  ")).toBe("Paper");
    expect(titleSchema.safeParse("   ").success).toBe(false);
    expect(titleSchema.safeParse("  ab  ").success).toBe(false);
    expect(titleSchema.safeParse("12345678901").success).toBe(false);
    expect(titleSchema.safeParse("abc\0def").success).toBe(false);
    expect(titleSchema.safeParse("\0").success).toBe(false);
  });

  it("validates pagination query params with defaults and caps", () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(paginationQuerySchema.parse({ cursor: "abc", limit: "35" })).toEqual({
      cursor: "abc",
      limit: 35,
    });

    expect(paginationQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: -5 }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: 51 }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: 12.5 }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: "abc" }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ cursor: "" }).success).toBe(false);
  });

  it("validates all domain enum schemas", () => {
    expect(groupRoleSchema.parse("owner")).toBe("owner");
    expect(groupRoleSchema.safeParse("superadmin").success).toBe(false);

    expect(projectStatusSchema.parse("literature_review")).toBe("literature_review");
    expect(projectStatusSchema.safeParse("archived").success).toBe(false);

    expect(readingStatusSchema.parse("reviewed")).toBe("reviewed");
    expect(readingStatusSchema.safeParse("skimmed").success).toBe(false);

    expect(contributionTypeSchema.parse("research_gap_candidate")).toBe(
      "research_gap_candidate",
    );
    expect(contributionTypeSchema.safeParse("random").success).toBe(false);

    expect(epistemicRoleSchema.parse("hypothesis")).toBe("hypothesis");
    expect(epistemicRoleSchema.safeParse("guess").success).toBe(false);

    expect(verificationStateSchema.parse("provider_verified")).toBe(
      "provider_verified",
    );
    expect(verificationStateSchema.safeParse("verified").success).toBe(false);

    expect(candidateTypeSchema.parse("research_gap")).toBe("research_gap");
    expect(candidateTypeSchema.safeParse("hypothesis").success).toBe(false);
  });

  it("formats Zod errors by field path", () => {
    const schema = z.object({
      title: boundedString(1, 50),
      nested: z.object({
        email: emailSchema,
      }),
    });

    const result = schema.safeParse({
      title: "",
      nested: { email: "invalid" },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const formatted = formatZodErrors(result.error);
      expect(formatted.title).toBeDefined();
      expect(formatted["nested.email"]).toBeDefined();
      expect(formatted.title!.length).toBeGreaterThan(0);
    }
  });
});
