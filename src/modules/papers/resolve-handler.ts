import "server-only";

import { NextResponse } from "next/server";
import {
  requireSession,
  type RequireSessionOptions,
} from "@/lib/authz/guards";
import { toErrorResponse, validationError } from "@/lib/errors";
import { assertSameOrigin } from "@/lib/http/origin";
import { createRequestId, logger } from "@/lib/logging/logger";
import {
  enforceRateLimit,
  RATE_LIMIT_PRESETS,
  type RateLimitRpcExecutor,
} from "@/lib/rate-limit/postgres";
import { formatZodErrors } from "@/lib/validation/primitives";
import {
  resolvePaperMetadata,
  type ResolvePaperMetadataDeps,
} from "@/integrations/metadata/resolve";
import type { ResolveMetadataResult } from "@/integrations/metadata/types";
import { resolvePaperInputSchema } from "@/modules/papers/schemas";
import {
  getProjectLinkedPaperKeys,
  matchesProjectPaperKeys,
  type PapersDbClient,
  type ProjectLinkedPaperKeys,
} from "@/modules/papers/service";

export const METADATA_ONLY_NOTICE =
  "Metadata only — no open-access PDF is assumed.";

export interface ResolvePaperHandlerDeps {
  requireSessionOpts?: RequireSessionOptions;
  allowedOrigin?: string;
  rateLimitExecutor?: RateLimitRpcExecutor;
  resolveMetadata?: (
    query: string,
    deps?: ResolvePaperMetadataDeps,
  ) => Promise<ResolveMetadataResult>;
  metadataDeps?: ResolvePaperMetadataDeps;
  dbClient?: PapersDbClient;
  getProjectLinkedPaperKeys?: (
    projectId: string,
    userId: string,
  ) => Promise<ProjectLinkedPaperKeys>;
}

export async function handleResolvePaperRequest(
  request: Request,
  deps?: ResolvePaperHandlerDeps,
): Promise<Response> {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    route: "/api/v1/papers/resolve",
  });

  try {
    assertSameOrigin(request, deps?.allowedOrigin);
    const session = await requireSession(deps?.requireSessionOpts);

    const hasServiceRoleKey = Boolean(
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
    );
    if (
      deps?.rateLimitExecutor ||
      hasServiceRoleKey ||
      process.env.NODE_ENV === "production"
    ) {
      await enforceRateLimit(
        `papers:resolve:${session.userId}`,
        RATE_LIMIT_PRESETS.paperResolve,
        deps?.rateLimitExecutor,
      );
    } else {
      log.warn(
        "Skipping DB rate limit check in non-production without SUPABASE_SERVICE_ROLE_KEY",
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      throw validationError("Invalid JSON request body");
    }

    const parsed = resolvePaperInputSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw validationError(
        "Invalid paper resolve input",
        formatZodErrors(parsed.error),
      );
    }

    const linkedKeys = parsed.data.projectId
      ? deps?.getProjectLinkedPaperKeys
        ? await deps.getProjectLinkedPaperKeys(
            parsed.data.projectId,
            session.userId,
          )
        : await getProjectLinkedPaperKeys(
            parsed.data.projectId,
            session.userId,
            undefined,
            deps?.dbClient,
          )
      : null;

    const contactEmail = process.env.METADATA_CONTACT_EMAIL?.trim();
    const semanticScholarApiKey = process.env.SEMANTIC_SCHOLAR_API_KEY?.trim();
    const metadataDeps: ResolvePaperMetadataDeps = {
      ...(contactEmail ? { contactEmail } : {}),
      ...(semanticScholarApiKey ? { semanticScholarApiKey } : {}),
      ...(deps?.metadataDeps ?? {}),
    };

    const resolver = deps?.resolveMetadata ?? resolvePaperMetadata;
    const resolved = await resolver(parsed.data.query, metadataDeps);

    const candidates = (resolved.candidates ?? []).map((candidate) => ({
      ...candidate,
      alreadyInProject: linkedKeys
        ? matchesProjectPaperKeys(
            {
              paperId: candidate.paperId ?? null,
              doi: candidate.metadata.doi ?? null,
              arxivId: candidate.metadata.arxivId ?? null,
              title: candidate.metadata.title ?? null,
            },
            linkedKeys,
          )
        : false,
    }));

    const alreadyInProject =
      resolved.status === "resolved" && linkedKeys !== null
        ? matchesProjectPaperKeys(
            {
              paperId: resolved.paperId ?? null,
              doi: resolved.metadata.doi ?? null,
              arxivId: resolved.metadata.arxivId ?? null,
              title: resolved.metadata.title ?? null,
            },
            linkedKeys,
          )
        : false;

    return NextResponse.json(
      {
        status: resolved.status,
        cached: resolved.cached,
        paperId: resolved.paperId ?? null,
        alreadyInProject,
        metadata: resolved.metadata,
        candidates,
        warnings: resolved.warnings,
        notice: METADATA_ONLY_NOTICE,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
          "X-Request-Id": requestId,
        },
      },
    );
  } catch (err) {
    log.warn("Paper resolve request failed", { error: err });
    return toErrorResponse(err, requestId);
  }
}
