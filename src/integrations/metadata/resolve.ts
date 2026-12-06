import "server-only";

import { logger } from "@/lib/logging/logger";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  verificationStateSchema,
  type VerificationState,
} from "@/lib/validation/primitives";
import {
  normalizeCanonicalPaper,
  parsePaperIdentifierInput,
} from "./normalize";
import { fetchArxivById } from "./providers/arxiv";
import { fetchCrossrefByDoi, searchCrossrefByTitle } from "./providers/crossref";
import { DEFAULT_PROVIDER_TIMEOUT_MS } from "./providers/http";
import { fetchOpenAlexByDoi, searchOpenAlexByTitle } from "./providers/openalex";
import {
  fetchSemanticScholarByIdentifier,
  searchSemanticScholarByTitle,
} from "./providers/semantic-scholar";
import type {
  CanonicalPaperMetadata,
  FetchLike,
  MetadataProviderName,
  MetadataSource,
  PaperAuthor,
  ProviderLookupResult,
  ProviderSearchResult,
  ResolveMetadataResult,
} from "./types";

export const DOI_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const ARXIV_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const NEGATIVE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const DEFAULT_TOTAL_BUDGET_MS = 6000;

export interface CachedPaperRecord {
  id: string;
  externalFetchedAt: string | null;
  metadata: CanonicalPaperMetadata;
}

export interface MetadataLookupCacheEntry {
  lookupKey: string;
  status: "hit" | "not_found" | "error";
  paperId: string | null;
  expiresAt: string;
}

export interface MetadataCacheStore {
  findPublicCachedPaperByDoi(doi: string): Promise<CachedPaperRecord | null>;
  findPublicCachedPaperByArxivId(
    arxivId: string,
  ): Promise<CachedPaperRecord | null>;
  getLookupCache(lookupKey: string): Promise<MetadataLookupCacheEntry | null>;
  upsertPublicCachedPaper(
    metadata: CanonicalPaperMetadata,
    fetchedAt: Date,
  ): Promise<{ id: string }>;
  upsertLookupCache(entry: {
    lookupKey: string;
    status: "hit" | "not_found" | "error";
    paperId: string | null;
    expiresAt: Date;
  }): Promise<void>;
}

export interface ResolvePaperMetadataDeps {
  cacheStore?: MetadataCacheStore;
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
  totalBudgetMs?: number;
  providerTimeoutMs?: number;
  arxivMinIntervalMs?: number;
  contactEmail?: string;
  semanticScholarApiKey?: string;
  now?: () => number;
}

const PAPER_SELECT_COLUMNS = [
  "id",
  "doi",
  "arxiv_id",
  "canonical_url",
  "title",
  "authors",
  "authors_text",
  "abstract",
  "year",
  "venue",
  "keywords",
  "metadata_source",
  "provider_record_id",
  "metadata_verification_state",
  "external_fetched_at",
].join(", ");

interface DbPaperRow {
  id: string;
  doi: string | null;
  arxiv_id: string | null;
  canonical_url: string | null;
  title: string;
  authors: unknown;
  authors_text: string | null;
  abstract: string | null;
  year: number | null;
  venue: string | null;
  keywords: string[] | null;
  metadata_source: string;
  provider_record_id: string | null;
  metadata_verification_state: string;
  external_fetched_at: string | null;
}

interface DbLookupCacheRow {
  lookup_key: string;
  status: "hit" | "not_found" | "error";
  paper_id: string | null;
  expires_at: string;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function coerceMetadataSource(raw: string): MetadataSource {
  if (
    raw === "crossref" ||
    raw === "openalex" ||
    raw === "semantic_scholar" ||
    raw === "arxiv" ||
    raw === "manual"
  ) {
    return raw;
  }
  return "manual";
}

function coerceVerificationState(raw: string): VerificationState {
  const parsed = verificationStateSchema.safeParse(raw);
  return parsed.success ? parsed.data : "manual_unverified";
}

function mapDbRowToCachedPaper(row: DbPaperRow): CachedPaperRecord {
  const authors = Array.isArray(row.authors)
    ? (row.authors as PaperAuthor[])
    : [];

  return {
    id: row.id,
    externalFetchedAt: row.external_fetched_at,
    metadata: normalizeCanonicalPaper({
      doi: row.doi,
      arxivId: row.arxiv_id,
      canonicalUrl: row.canonical_url,
      title: row.title,
      authors,
      ...(row.authors_text !== null ? { authorsText: row.authors_text } : {}),
      abstract: row.abstract,
      year: row.year,
      venue: row.venue,
      keywords: Array.isArray(row.keywords) ? row.keywords : [],
      metadataSource: coerceMetadataSource(row.metadata_source),
      providerRecordId: row.provider_record_id,
      metadataVerificationState: coerceVerificationState(
        row.metadata_verification_state,
      ),
    }),
  };
}

function toDbPaperPayload(metadata: CanonicalPaperMetadata, fetchedAt: Date) {
  return {
    visibility_scope: "public_cached" as const,
    owner_group_id: null,
    doi: metadata.doi,
    arxiv_id: metadata.arxivId,
    canonical_url: metadata.canonicalUrl,
    title: metadata.title,
    authors: metadata.authors,
    authors_text: metadata.authorsText,
    abstract: metadata.abstract,
    year: metadata.year,
    venue: metadata.venue,
    keywords: metadata.keywords,
    metadata_source: metadata.metadataSource,
    provider_record_id: metadata.providerRecordId,
    metadata_verification_state: metadata.metadataVerificationState,
    external_fetched_at: fetchedAt.toISOString(),
  };
}

export function createSupabaseMetadataCacheStore(): MetadataCacheStore {
  const admin = createAdminSupabaseClient();

  const findByDoi = async (doi: string): Promise<CachedPaperRecord | null> => {
    const { data, error } = await admin
      .from("papers")
      .select(PAPER_SELECT_COLUMNS)
      .eq("visibility_scope", "public_cached")
      .ilike("doi", escapeLikePattern(doi))
      .maybeSingle();

    if (error) {
      throw error;
    }
    if (!data) {
      return null;
    }
    return mapDbRowToCachedPaper(data as unknown as DbPaperRow);
  };

  const findByArxivId = async (
    arxivId: string,
  ): Promise<CachedPaperRecord | null> => {
    const { data, error } = await admin
      .from("papers")
      .select(PAPER_SELECT_COLUMNS)
      .eq("visibility_scope", "public_cached")
      .ilike("arxiv_id", escapeLikePattern(arxivId))
      .maybeSingle();

    if (error) {
      throw error;
    }
    if (!data) {
      return null;
    }
    return mapDbRowToCachedPaper(data as unknown as DbPaperRow);
  };

  const findExistingForMetadata = async (
    metadata: CanonicalPaperMetadata,
  ): Promise<CachedPaperRecord | null> => {
    if (metadata.doi) {
      const byDoi = await findByDoi(metadata.doi);
      if (byDoi) {
        return byDoi;
      }
    }
    if (metadata.arxivId) {
      const byArxiv = await findByArxivId(metadata.arxivId);
      if (byArxiv) {
        return byArxiv;
      }
    }
    return null;
  };

  return {
    findPublicCachedPaperByDoi: findByDoi,
    findPublicCachedPaperByArxivId: findByArxivId,

    async getLookupCache(
      lookupKey: string,
    ): Promise<MetadataLookupCacheEntry | null> {
      const { data, error } = await admin
        .from("metadata_lookup_cache")
        .select("lookup_key, status, paper_id, expires_at")
        .eq("lookup_key", lookupKey)
        .maybeSingle();

      if (error) {
        throw error;
      }
      if (!data) {
        return null;
      }

      const row = data as unknown as DbLookupCacheRow;
      return {
        lookupKey: row.lookup_key,
        status: row.status,
        paperId: row.paper_id,
        expiresAt: row.expires_at,
      };
    },

    async upsertPublicCachedPaper(
      metadata: CanonicalPaperMetadata,
      fetchedAt: Date,
    ): Promise<{ id: string }> {
      const payload = toDbPaperPayload(metadata, fetchedAt);
      const existing = await findExistingForMetadata(metadata);

      if (existing) {
        const { data, error } = await admin
          .from("papers")
          .update(payload)
          .eq("id", existing.id)
          .select("id")
          .single();

        if (error) {
          throw error;
        }
        return { id: (data as { id: string }).id };
      }

      const { data, error } = await admin
        .from("papers")
        .insert(payload)
        .select("id")
        .single();

      if (!error && data) {
        return { id: (data as { id: string }).id };
      }

      // Handle concurrent insert race on idx_papers_public_doi / idx_papers_public_arxiv.
      if (
        error &&
        typeof (error as { code?: unknown }).code === "string" &&
        (error as { code: string }).code === "23505"
      ) {
        const racedExisting = await findExistingForMetadata(metadata);
        if (racedExisting) {
          const { data: updated, error: updateError } = await admin
            .from("papers")
            .update(payload)
            .eq("id", racedExisting.id)
            .select("id")
            .single();

          if (updateError) {
            throw updateError;
          }
          return { id: (updated as { id: string }).id };
        }
      }

      throw error;
    },

    async upsertLookupCache(entry): Promise<void> {
      const { error } = await admin.from("metadata_lookup_cache").upsert(
        {
          lookup_key: entry.lookupKey,
          status: entry.status,
          paper_id: entry.paperId,
          expires_at: entry.expiresAt.toISOString(),
        },
        { onConflict: "lookup_key" },
      );

      if (error) {
        throw error;
      }
    },
  };
}

function isCacheRecordFresh(
  externalFetchedAt: string | null,
  ttlMs: number,
  nowMs: number,
): boolean {
  if (!externalFetchedAt) {
    return false;
  }
  const fetchedMs = Date.parse(externalFetchedAt);
  if (!Number.isFinite(fetchedMs)) {
    return false;
  }
  return nowMs - fetchedMs < ttlMs;
}

function isUnexpiredNegativeCache(
  entry: MetadataLookupCacheEntry | null,
  nowMs: number,
): entry is MetadataLookupCacheEntry {
  if (!entry) {
    return false;
  }
  if (entry.status !== "not_found" && entry.status !== "error") {
    return false;
  }
  const expiresMs = Date.parse(entry.expiresAt);
  return Number.isFinite(expiresMs) && expiresMs > nowMs;
}

function enrichFromOpenAlex(
  primary: CanonicalPaperMetadata,
  enrichment: CanonicalPaperMetadata,
): CanonicalPaperMetadata {
  return normalizeCanonicalPaper({
    ...primary,
    abstract: primary.abstract ?? enrichment.abstract,
    venue: primary.venue ?? enrichment.venue,
    year: primary.year ?? enrichment.year,
    keywords:
      primary.keywords.length > 0 ? primary.keywords : enrichment.keywords,
    metadataSource: primary.metadataSource,
    providerRecordId: primary.providerRecordId,
    metadataVerificationState: primary.metadataVerificationState,
  });
}

function formatProviderWarning(
  provider: MetadataProviderName,
  reason: string,
  suffix?: string,
): string {
  const base = `${provider.toUpperCase()}_${reason.toUpperCase()}`;
  return suffix ? `${base}_${suffix}` : base;
}

async function persistResolvedRecord(
  cacheStore: MetadataCacheStore,
  lookupKey: string,
  metadata: CanonicalPaperMetadata,
  ttlMs: number,
  nowMs: number,
  warnings: string[],
): Promise<string | undefined> {
  const fetchedAt = new Date(nowMs);
  let paperId: string | undefined;

  try {
    const upserted = await cacheStore.upsertPublicCachedPaper(
      metadata,
      fetchedAt,
    );
    paperId = upserted.id;
  } catch (error) {
    logger.warn("Failed to upsert resolved public_cached paper", {
      lookupKey,
      error,
    });
    warnings.push("CACHE_WRITE_FAILED");
  }

  try {
    await cacheStore.upsertLookupCache({
      lookupKey,
      status: "hit",
      paperId: paperId ?? null,
      expiresAt: new Date(nowMs + ttlMs),
    });
  } catch (error) {
    logger.warn("Failed to update metadata_lookup_cache hit entry", {
      lookupKey,
      error,
    });
  }

  return paperId;
}

async function persistNegativeCache(
  cacheStore: MetadataCacheStore,
  lookupKey: string,
  status: "not_found" | "error",
  paperId: string | null,
  nowMs: number,
): Promise<void> {
  try {
    await cacheStore.upsertLookupCache({
      lookupKey,
      status,
      paperId,
      expiresAt: new Date(nowMs + NEGATIVE_CACHE_TTL_MS),
    });
  } catch (error) {
    logger.warn("Failed to update metadata_lookup_cache negative entry", {
      lookupKey,
      status,
      error,
    });
  }
}

function deduplicateSearchCandidates(
  candidates: readonly CanonicalPaperMetadata[],
  maxCount = 5,
): CanonicalPaperMetadata[] {
  const seenDois = new Set<string>();
  const seenArxivIds = new Set<string>();
  const seenTitleYears = new Set<string>();
  const deduped: CanonicalPaperMetadata[] = [];

  for (const candidate of candidates) {
    if (deduped.length >= maxCount) {
      break;
    }

    const doiKey = candidate.doi?.toLowerCase() ?? null;
    const arxivKey = candidate.arxivId?.toLowerCase() ?? null;
    const normalizedTitle = candidate.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    const titleYearKey = `${normalizedTitle}|${candidate.year ?? ""}`;

    if (doiKey && seenDois.has(doiKey)) {
      continue;
    }
    if (arxivKey && seenArxivIds.has(arxivKey)) {
      continue;
    }
    if (normalizedTitle.length > 0 && seenTitleYears.has(titleYearKey)) {
      continue;
    }

    if (doiKey) {
      seenDois.add(doiKey);
    }
    if (arxivKey) {
      seenArxivIds.add(arxivKey);
    }
    if (normalizedTitle.length > 0) {
      seenTitleYears.add(titleYearKey);
    }

    deduped.push(candidate);
  }

  return deduped;
}

async function resolveTitleSearch(
  query: string,
  remainingTimeoutMs: () => number | null,
  baseProviderOptions: (timeoutMs: number) => {
    fetchImpl?: FetchLike;
    signal?: AbortSignal;
    contactEmail?: string;
    timeoutMs: number;
  },
  semanticScholarApiKey?: string,
): Promise<ResolveMetadataResult> {
  const warnings: string[] = [];
  const collected: CanonicalPaperMetadata[] = [];

  const tryProvider = async (
    run: (timeoutMs: number) => Promise<ProviderSearchResult>,
  ): Promise<boolean> => {
    const timeoutMs = remainingTimeoutMs();
    if (timeoutMs === null) {
      warnings.push("TOTAL_BUDGET_EXHAUSTED");
      return false;
    }
    const res = await run(timeoutMs);
    if (res.ok) {
      const deduped = deduplicateSearchCandidates(res.candidates, 5);
      if (deduped.length > 0) {
        collected.push(...deduped);
      }
      return true;
    }
    warnings.push(formatProviderWarning(res.provider, res.reason));
    return true;
  };

  // 1. OpenAlex
  const canContinueAfterOa = await tryProvider((timeoutMs) =>
    searchOpenAlexByTitle(query, {
      ...baseProviderOptions(timeoutMs),
      limit: 5,
    }),
  );

  // 2. Semantic Scholar fallback
  let canContinueAfterS2 = canContinueAfterOa;
  if (canContinueAfterOa && collected.length === 0) {
    canContinueAfterS2 = await tryProvider((timeoutMs) =>
      searchSemanticScholarByTitle(query, {
        ...baseProviderOptions(timeoutMs),
        ...(semanticScholarApiKey ? { apiKey: semanticScholarApiKey } : {}),
        limit: 5,
      }),
    );
  }

  // 3. Crossref fallback
  if (canContinueAfterS2 && collected.length === 0) {
    await tryProvider((timeoutMs) =>
      searchCrossrefByTitle(query, {
        ...baseProviderOptions(timeoutMs),
        limit: 5,
      }),
    );
  }

  const finalCandidates = deduplicateSearchCandidates(collected, 5);
  if (finalCandidates.length > 0) {
    return {
      status: "candidates",
      cached: false,
      metadata: {
        title: query,
      },
      candidates: finalCandidates.map((metadata) => ({ metadata })),
      warnings,
    };
  }

  if (warnings.length === 0) {
    warnings.push("NO_SEARCH_RESULTS");
  }

  return {
    status: "fallback_manual",
    cached: false,
    metadata: {
      title: query,
      metadataSource: "manual",
      metadataVerificationState: "manual_unverified",
    },
    warnings,
  };
}

export async function resolvePaperMetadata(
  rawQuery: string,
  deps: ResolvePaperMetadataDeps = {},
): Promise<ResolveMetadataResult> {
  const parsed = parsePaperIdentifierInput(rawQuery);

  if (parsed.kind === "unrecognized_url") {
    return {
      status: "fallback_manual",
      cached: false,
      metadata: {
        canonicalUrl: parsed.canonicalUrl,
        metadataSource: "manual",
        metadataVerificationState: "manual_unverified",
      },
      warnings: ["UNRECOGNIZED_URL_MANUAL_REQUIRED"],
    };
  }

  if (parsed.kind === "invalid") {
    return {
      status: "fallback_manual",
      cached: false,
      metadata: {
        metadataSource: "manual",
        metadataVerificationState: "manual_unverified",
      },
      warnings: ["INVALID_PAPER_IDENTIFIER"],
    };
  }

  const now = deps.now ?? Date.now;
  const startMs = now();
  const totalBudgetMs =
    typeof deps.totalBudgetMs === "number" &&
    Number.isFinite(deps.totalBudgetMs) &&
    deps.totalBudgetMs > 0
      ? deps.totalBudgetMs
      : DEFAULT_TOTAL_BUDGET_MS;
  const maxProviderTimeoutMs =
    typeof deps.providerTimeoutMs === "number" &&
    Number.isFinite(deps.providerTimeoutMs) &&
    deps.providerTimeoutMs > 0
      ? deps.providerTimeoutMs
      : DEFAULT_PROVIDER_TIMEOUT_MS;
  const deadlineMs = startMs + totalBudgetMs;

  const remainingTimeoutMs = (): number | null => {
    if (deps.signal?.aborted) {
      return null;
    }
    const remaining = deadlineMs - now();
    if (remaining <= 0) {
      return null;
    }
    return Math.min(maxProviderTimeoutMs, remaining);
  };

  const baseProviderOptions = (timeoutMs: number) => ({
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    ...(deps.signal ? { signal: deps.signal } : {}),
    ...(deps.contactEmail ? { contactEmail: deps.contactEmail } : {}),
    timeoutMs,
  });

  if (parsed.kind === "title_search") {
    return resolveTitleSearch(
      parsed.query,
      remainingTimeoutMs,
      baseProviderOptions,
      deps.semanticScholarApiKey,
    );
  }

  const cacheStore = deps.cacheStore ?? createSupabaseMetadataCacheStore();
  const isDoi = parsed.kind === "doi";
  const lookupKey = isDoi ? `doi:${parsed.doi}` : `arxiv:${parsed.arxivId}`;
  const positiveTtlMs = isDoi ? DOI_CACHE_TTL_MS : ARXIV_CACHE_TTL_MS;

  let staleCachedPaper: CachedPaperRecord | null = null;
  const warnings: string[] = [];
  try {
    const existingPaper = isDoi
      ? await cacheStore.findPublicCachedPaperByDoi(parsed.doi)
      : await cacheStore.findPublicCachedPaperByArxivId(parsed.arxivId);

    if (existingPaper) {
      if (
        isCacheRecordFresh(
          existingPaper.externalFetchedAt,
          positiveTtlMs,
          now(),
        )
      ) {
        return {
          status: "resolved",
          cached: true,
          paperId: existingPaper.id,
          metadata: existingPaper.metadata,
          warnings: [],
        };
      }
      staleCachedPaper = existingPaper;
    }
  } catch (error) {
    logger.warn("Metadata paper cache read failed; continuing to providers", {
      lookupKey,
      error,
    });
    warnings.push("CACHE_READ_FAILED");
  }

  try {
    const negativeEntry = await cacheStore.getLookupCache(lookupKey);
    if (isUnexpiredNegativeCache(negativeEntry, now())) {
      const negativeWarning =
        negativeEntry.status === "not_found"
          ? "NEGATIVE_CACHE_NOT_FOUND"
          : "NEGATIVE_CACHE_ERROR";

      const fallbackMetadata: Partial<CanonicalPaperMetadata> =
        staleCachedPaper
          ? {
              ...staleCachedPaper.metadata,
              metadataVerificationState: "stale",
            }
          : {
              ...(isDoi ? { doi: parsed.doi } : { arxivId: parsed.arxivId }),
              metadataSource: "manual",
              metadataVerificationState: "manual_unverified",
            };

      return {
        status: "fallback_manual",
        cached: true,
        ...(staleCachedPaper ? { paperId: staleCachedPaper.id } : {}),
        metadata: fallbackMetadata,
        warnings: [negativeWarning],
      };
    }
  } catch (error) {
    logger.warn("Metadata negative cache read failed; continuing", {
      lookupKey,
      error,
    });
  }

  const failures: Array<Extract<ProviderLookupResult, { ok: false }>> = [];
  let budgetExhausted = false;

  const recordFailure = (res: Extract<ProviderLookupResult, { ok: false }>) => {
    failures.push(res);
    warnings.push(formatProviderWarning(res.provider, res.reason));
  };

  if (isDoi) {
    // 1. Crossref (authoritative DOI registrant)
    const crossrefTimeout = remainingTimeoutMs();
    if (crossrefTimeout === null) {
      budgetExhausted = true;
      warnings.push("TOTAL_BUDGET_EXHAUSTED");
    } else {
      const crossrefRes = await fetchCrossrefByDoi(
        parsed.doi,
        baseProviderOptions(crossrefTimeout),
      );

      if (crossrefRes.ok) {
        let resolvedMeta = crossrefRes.metadata;

        // 1b. Enrich missing abstract via OpenAlex if budget remains
        if (resolvedMeta.abstract === null) {
          const enrichTimeout = remainingTimeoutMs();
          if (enrichTimeout !== null) {
            const openAlexEnrich = await fetchOpenAlexByDoi(
              parsed.doi,
              baseProviderOptions(enrichTimeout),
            );
            if (openAlexEnrich.ok) {
              resolvedMeta = enrichFromOpenAlex(
                resolvedMeta,
                openAlexEnrich.metadata,
              );
            } else {
              warnings.push(
                formatProviderWarning(
                  "openalex",
                  openAlexEnrich.reason,
                  "ENRICHMENT",
                ),
              );
            }
          }
        }

        const paperId = await persistResolvedRecord(
          cacheStore,
          lookupKey,
          resolvedMeta,
          DOI_CACHE_TTL_MS,
          now(),
          warnings,
        );

        return {
          status: "resolved",
          cached: false,
          ...(paperId ? { paperId } : {}),
          metadata: resolvedMeta,
          warnings,
        };
      }

      recordFailure(crossrefRes);

      // 2. Fallback: OpenAlex
      const openAlexTimeout = remainingTimeoutMs();
      if (openAlexTimeout === null) {
        budgetExhausted = true;
        warnings.push("TOTAL_BUDGET_EXHAUSTED");
      } else {
        const openAlexRes = await fetchOpenAlexByDoi(
          parsed.doi,
          baseProviderOptions(openAlexTimeout),
        );

        if (openAlexRes.ok) {
          const paperId = await persistResolvedRecord(
            cacheStore,
            lookupKey,
            openAlexRes.metadata,
            DOI_CACHE_TTL_MS,
            now(),
            warnings,
          );

          return {
            status: "resolved",
            cached: false,
            ...(paperId ? { paperId } : {}),
            metadata: openAlexRes.metadata,
            warnings,
          };
        }

        recordFailure(openAlexRes);

        // 3. Fallback: Semantic Scholar
        const s2Timeout = remainingTimeoutMs();
        if (s2Timeout === null) {
          budgetExhausted = true;
          warnings.push("TOTAL_BUDGET_EXHAUSTED");
        } else {
          const s2Res = await fetchSemanticScholarByIdentifier(
            { kind: "doi", doi: parsed.doi },
            {
              ...baseProviderOptions(s2Timeout),
              ...(deps.semanticScholarApiKey
                ? { apiKey: deps.semanticScholarApiKey }
                : {}),
            },
          );

          if (s2Res.ok) {
            const paperId = await persistResolvedRecord(
              cacheStore,
              lookupKey,
              s2Res.metadata,
              DOI_CACHE_TTL_MS,
              now(),
              warnings,
            );

            return {
              status: "resolved",
              cached: false,
              ...(paperId ? { paperId } : {}),
              metadata: s2Res.metadata,
              warnings,
            };
          }

          recordFailure(s2Res);
        }
      }
    }
  } else {
    // arXiv ID chain: arXiv API -> optional OpenAlex enrichment if DOI present
    const arxivTimeout = remainingTimeoutMs();
    if (arxivTimeout === null) {
      budgetExhausted = true;
      warnings.push("TOTAL_BUDGET_EXHAUSTED");
    } else {
      const arxivRes = await fetchArxivById(parsed.arxivId, {
        ...baseProviderOptions(arxivTimeout),
        ...(deps.arxivMinIntervalMs !== undefined
          ? { minIntervalMs: deps.arxivMinIntervalMs }
          : {}),
        now,
      });

      if (arxivRes.ok) {
        let resolvedMeta = arxivRes.metadata;

        if (resolvedMeta.doi !== null) {
          const enrichTimeout = remainingTimeoutMs();
          if (enrichTimeout !== null) {
            const openAlexEnrich = await fetchOpenAlexByDoi(
              resolvedMeta.doi,
              baseProviderOptions(enrichTimeout),
            );
            if (openAlexEnrich.ok) {
              resolvedMeta = enrichFromOpenAlex(
                resolvedMeta,
                openAlexEnrich.metadata,
              );
            } else {
              warnings.push(
                formatProviderWarning(
                  "openalex",
                  openAlexEnrich.reason,
                  "ENRICHMENT",
                ),
              );
            }
          }
        }

        const paperId = await persistResolvedRecord(
          cacheStore,
          lookupKey,
          resolvedMeta,
          ARXIV_CACHE_TTL_MS,
          now(),
          warnings,
        );

        return {
          status: "resolved",
          cached: false,
          ...(paperId ? { paperId } : {}),
          metadata: resolvedMeta,
          warnings,
        };
      }

      recordFailure(arxivRes);
    }
  }

  const hasTransientError =
    budgetExhausted ||
    failures.some(
      (failure) =>
        failure.reason === "rate_limited" ||
        failure.reason === "timeout" ||
        failure.reason === "upstream_error",
    );

  const negativeStatus = hasTransientError ? "error" : "not_found";
  await persistNegativeCache(
    cacheStore,
    lookupKey,
    negativeStatus,
    staleCachedPaper?.id ?? null,
    now(),
  );

  if (warnings.length === 0) {
    warnings.push("PROVIDER_UNAVAILABLE");
  }

  const fallbackMetadata: Partial<CanonicalPaperMetadata> = staleCachedPaper
    ? {
        ...staleCachedPaper.metadata,
        metadataVerificationState: "stale",
      }
    : {
        ...(isDoi ? { doi: parsed.doi } : { arxivId: parsed.arxivId }),
        metadataSource: "manual",
        metadataVerificationState: "manual_unverified",
      };

  return {
    status: "fallback_manual",
    cached: false,
    ...(staleCachedPaper ? { paperId: staleCachedPaper.id } : {}),
    metadata: fallbackMetadata,
    warnings,
  };
}
