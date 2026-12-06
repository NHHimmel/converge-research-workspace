import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { validationError } from "@/lib/errors";

export interface GeneratedInvitationToken {
  token: string;
  tokenHash: string;
}

/**
 * Computes a deterministic SHA-256 hex digest for a raw invitation token.
 * Only the hash is ever persisted in PostgreSQL (`group_invitations.token_hash`).
 */
export function hashInvitationToken(rawToken: string): string {
  if (typeof rawToken !== "string" || rawToken.trim().length === 0) {
    throw validationError("Invitation token is required");
  }
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/**
 * Generates a 256-bit CSPRNG base64url invitation token and its SHA-256 hex hash.
 */
export function generateInvitationToken(): GeneratedInvitationToken {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashInvitationToken(token);
  return { token, tokenHash };
}
