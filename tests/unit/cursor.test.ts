import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import { buildPageResult, decodeCursor, encodeCursor } from "@/lib/db/cursor";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";

describe("db/cursor", () => {
  it("encodes and decodes a valid cursor payload", () => {
    const payload = {
      sortVal: "2026-12-01T10:00:00.000Z",
      id: UUID_1,
    };

    const encoded = encodeCursor(payload);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(encoded)).toEqual(payload);
  });

  it("slices LIMIT + 1 rows when more items exist", () => {
    const rows = [
      { id: UUID_1, updatedAt: "2026-12-03T00:00:00.000Z" },
      { id: UUID_2, updatedAt: "2026-12-02T00:00:00.000Z" },
      { id: UUID_3, updatedAt: "2026-12-01T00:00:00.000Z" },
    ];

    const page = buildPageResult(rows, 2, (row) => ({
      sortVal: row.updatedAt,
      id: row.id,
    }));

    expect(page.hasMore).toBe(true);
    expect(page.items).toHaveLength(2);
    expect(page.items.map((r) => r.id)).toEqual([UUID_1, UUID_2]);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeCursor(page.nextCursor!)).toEqual({
      sortVal: "2026-12-02T00:00:00.000Z",
      id: UUID_2,
    });
  });

  it("returns hasMore false and null nextCursor when rows do not exceed limit", () => {
    const rows = [
      { id: UUID_1, updatedAt: "2026-12-03T00:00:00.000Z" },
      { id: UUID_2, updatedAt: "2026-12-02T00:00:00.000Z" },
    ];

    const page = buildPageResult(rows, 2, (row) => ({
      sortVal: row.updatedAt,
      id: row.id,
    }));

    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
    expect(page.items).toHaveLength(2);
  });

  it("handles empty row arrays safely", () => {
    const page = buildPageResult<{ id: string; updatedAt: string }>(
      [],
      20,
      (row) => ({ sortVal: row.updatedAt, id: row.id }),
    );

    expect(page).toEqual({
      items: [],
      nextCursor: null,
      hasMore: false,
    });
  });

  describe("negative security cases", () => {
    it("rejects non-base64url characters and padding", () => {
      for (const bad of ["", "!!!", "abc=", "a+b/c", "cursor with spaces"]) {
        expect(() => decodeCursor(bad)).toThrowError(AppError);
        try {
          decodeCursor(bad);
        } catch (err) {
          expect(err).toBeInstanceOf(AppError);
          expect((err as AppError).code).toBe("VALIDATION_ERROR");
          expect((err as AppError).status).toBe(400);
        }
      }
    });

    it("rejects non-JSON base64url payloads", () => {
      const notJson = Buffer.from("not-valid-json", "utf8").toString("base64url");
      expect(() => decodeCursor(notJson)).toThrowError(AppError);
    });

    it("rejects tampered non-UUID id values", () => {
      const tampered = Buffer.from(
        JSON.stringify({ sortVal: "2026-12-01T00:00:00Z", id: "1 OR 1=1" }),
        "utf8",
      ).toString("base64url");

      expect(() => decodeCursor(tampered)).toThrowError(AppError);
    });

    it("rejects unexpected extra fields on decoded cursor", () => {
      const tampered = Buffer.from(
        JSON.stringify({
          sortVal: "2026-12-01T00:00:00Z",
          id: UUID_1,
          extra: "injected",
        }),
        "utf8",
      ).toString("base64url");

      expect(() => decodeCursor(tampered)).toThrowError(AppError);
    });

    it("rejects oversized cursors", () => {
      const oversized = "a".repeat(513);
      expect(() => decodeCursor(oversized)).toThrowError(AppError);
    });

    it("rejects invalid payloads passed to encodeCursor", () => {
      expect(() =>
        encodeCursor({ sortVal: "", id: "not-a-uuid" }),
      ).toThrowError(AppError);
    });
  });
});
