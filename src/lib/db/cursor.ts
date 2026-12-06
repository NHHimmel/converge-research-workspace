import { z } from "zod";
import { validationError } from "@/lib/errors";
import { uuidSchema } from "@/lib/validation/primitives";

export interface CursorPayload {
  sortVal: string;
  id: string;
}

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

const BASE64URL_REGEX = /^[A-Za-z0-9_-]+$/;

const cursorPayloadSchema = z
  .object({
    sortVal: z.string().min(1).max(256),
    id: uuidSchema,
  })
  .strict();

/**
 * Encodes a keyset pagination cursor payload as a base64url JSON token.
 */
export function encodeCursor(payload: CursorPayload): string {
  const parsed = cursorPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw validationError("Invalid pagination cursor payload");
  }
  return Buffer.from(JSON.stringify(parsed.data), "utf8").toString("base64url");
}

/**
 * Decodes and strictly validates a base64url keyset cursor.
 * Throws a 400 VALIDATION_ERROR on malformed or tampered input.
 */
export function decodeCursor(cursor: string): CursorPayload {
  if (
    typeof cursor !== "string" ||
    cursor.length === 0 ||
    cursor.length > 512 ||
    !BASE64URL_REGEX.test(cursor)
  ) {
    throw validationError("Malformed pagination cursor");
  }

  let parsedJson: unknown;
  try {
    const decoded = Buffer.from(cursor, "base64url").toString("utf8");
    parsedJson = JSON.parse(decoded);
  } catch {
    throw validationError("Malformed pagination cursor");
  }

  const validated = cursorPayloadSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw validationError("Invalid pagination cursor");
  }

  return validated.data;
}

/**
 * Applies LIMIT + 1 keyset slicing to produce `{ items, nextCursor, hasMore }`.
 */
export function buildPageResult<T>(
  rows: T[],
  limit: number,
  getPayload: (item: T) => CursorPayload,
): PageResult<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];
  const nextCursor =
    hasMore && lastItem !== undefined ? encodeCursor(getPayload(lastItem)) : null;

  return {
    items,
    nextCursor,
    hasMore,
  };
}
