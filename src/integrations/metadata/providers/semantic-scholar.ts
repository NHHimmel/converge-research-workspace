import {
  MAX_TITLE_SEARCH_LENGTH,
  normalizeCanonicalPaper,
  normalizeYear,
  parsePaperIdentifierInput,
  stripMarkupToPlainText,
} from "../normalize";
import type {
  CanonicalPaperMetadata,
  PaperAuthor,
  ProviderLookupResult,
  ProviderRequestOptions,
  ProviderSearchResult,
} from "../types";
import {
  buildPoliteUserAgent,
  fetchProviderJson,
  providerFailure,
} from "./http";

const SEMANTIC_SCHOLAR_BASE_URL =
  "https://api.semanticscholar.org/graph/v1/paper/";
const SEMANTIC_SCHOLAR_SEARCH_URL =
  "https://api.semanticscholar.org/graph/v1/paper/search";
const SEMANTIC_SCHOLAR_FIELDS =
  "paperId,title,authors,year,venue,abstract,externalIds,url";

export type SemanticScholarIdentifier =
  | { kind: "doi"; doi: string }
  | { kind: "arxiv"; arxivId: string };

export interface SemanticScholarProviderOptions extends ProviderRequestOptions {
  apiKey?: string;
}

export interface SemanticScholarSearchOptions
  extends SemanticScholarProviderOptions {
  limit?: number;
}

interface SemanticScholarPaperResponse {
  paperId?: unknown;
  title?: unknown;
  authors?: unknown;
  year?: unknown;
  venue?: unknown;
  abstract?: unknown;
  externalIds?: {
    DOI?: unknown;
    ArXiv?: unknown;
  } | null;
  url?: unknown;
}

interface SemanticScholarSearchResponse {
  total?: unknown;
  data?: unknown;
}

function clampSearchLimit(limit?: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return 5;
  }
  return Math.max(1, Math.min(5, Math.floor(limit)));
}

function resolveSemanticScholarApiKey(explicitApiKey?: string): string | null {
  const fromArg = explicitApiKey?.trim();
  if (fromArg) {
    return fromArg;
  }
  const fromEnv = process.env.SEMANTIC_SCHOLAR_API_KEY?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  return null;
}

function extractSemanticScholarAuthors(rawAuthors: unknown): PaperAuthor[] {
  if (!Array.isArray(rawAuthors)) {
    return [];
  }

  const authors: PaperAuthor[] = [];
  for (const item of rawAuthors) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const name = (item as { name?: unknown }).name;
    if (typeof name !== "string") {
      continue;
    }
    const cleanName = stripMarkupToPlainText(name);
    if (cleanName.length > 0) {
      authors.push({ name: cleanName });
    }
  }

  return authors;
}

function buildSemanticScholarHeaders(
  options: SemanticScholarProviderOptions,
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": buildPoliteUserAgent(options.contactEmail),
  };

  const apiKey = resolveSemanticScholarApiKey(options.apiKey);
  if (apiKey) {
    headers["x-api-key"] = apiKey;
  }

  return headers;
}

function mapSemanticScholarPaperToMetadata(
  paper: SemanticScholarPaperResponse,
  fallbacks?: { doi?: string | null; arxivId?: string | null },
): CanonicalPaperMetadata | null {
  if (!paper || typeof paper !== "object") {
    return null;
  }

  const title =
    typeof paper.title === "string"
      ? stripMarkupToPlainText(paper.title)
      : "";
  if (title.length === 0) {
    return null;
  }

  const authors = extractSemanticScholarAuthors(paper.authors);

  const extDoi =
    typeof paper.externalIds?.DOI === "string"
      ? paper.externalIds.DOI
      : (fallbacks?.doi ?? null);
  const extArxiv =
    typeof paper.externalIds?.ArXiv === "string"
      ? paper.externalIds.ArXiv
      : (fallbacks?.arxivId ?? null);

  const fallbackDoiForUrl =
    fallbacks?.doi ??
    (typeof paper.externalIds?.DOI === "string" &&
    paper.externalIds.DOI.trim().length > 0
      ? paper.externalIds.DOI.trim()
      : null);
  const fallbackArxivForUrl =
    fallbacks?.arxivId ??
    (typeof paper.externalIds?.ArXiv === "string" &&
    paper.externalIds.ArXiv.trim().length > 0
      ? paper.externalIds.ArXiv.trim()
      : null);

  const fallbackUrl = fallbackDoiForUrl
    ? `https://doi.org/${encodeURIComponent(fallbackDoiForUrl)}`
    : fallbackArxivForUrl
      ? `https://arxiv.org/abs/${encodeURIComponent(fallbackArxivForUrl)}`
      : null;

  const canonicalUrl =
    typeof paper.url === "string" && paper.url.trim().length > 0
      ? paper.url
      : fallbackUrl;

  const providerRecordId =
    typeof paper.paperId === "string" && paper.paperId.trim().length > 0
      ? paper.paperId.trim()
      : (fallbackDoiForUrl ?? fallbackArxivForUrl);

  return normalizeCanonicalPaper({
    doi: extDoi,
    arxivId: extArxiv,
    canonicalUrl,
    title,
    authors,
    abstract: typeof paper.abstract === "string" ? paper.abstract : null,
    year: normalizeYear(paper.year),
    venue: typeof paper.venue === "string" ? paper.venue : null,
    keywords: [],
    metadataSource: "semantic_scholar",
    providerRecordId,
    metadataVerificationState:
      authors.length > 0 ? "provider_verified" : "partial_unverified",
  });
}

export async function fetchSemanticScholarByIdentifier(
  identifier: SemanticScholarIdentifier,
  options: SemanticScholarProviderOptions = {},
): Promise<ProviderLookupResult> {
  let encodedIdentifier: string;
  let fallbackDoi: string | null = null;
  let fallbackArxivId: string | null = null;

  if (identifier.kind === "doi") {
    const parsed = parsePaperIdentifierInput(identifier.doi);
    if (parsed.kind !== "doi") {
      return providerFailure(
        "semantic_scholar",
        "invalid_response",
        "Invalid DOI supplied to Semantic Scholar adapter",
      );
    }
    fallbackDoi = parsed.doi;
    encodedIdentifier = `DOI:${encodeURIComponent(parsed.doi)}`;
  } else {
    const parsed = parsePaperIdentifierInput(identifier.arxivId);
    if (parsed.kind !== "arxiv") {
      return providerFailure(
        "semantic_scholar",
        "invalid_response",
        "Invalid arXiv ID supplied to Semantic Scholar adapter",
      );
    }
    fallbackArxivId = parsed.arxivId;
    encodedIdentifier = `ARXIV:${encodeURIComponent(parsed.arxivId)}`;
  }

  const url = `${SEMANTIC_SCHOLAR_BASE_URL}${encodedIdentifier}?fields=${SEMANTIC_SCHOLAR_FIELDS}`;

  const res = await fetchProviderJson<SemanticScholarPaperResponse>(
    "semantic_scholar",
    url,
    buildSemanticScholarHeaders(options),
    options,
  );

  if (!res.ok) {
    return res;
  }

  const paper = res.data;
  if (!paper || typeof paper !== "object") {
    return providerFailure(
      "semantic_scholar",
      "invalid_response",
      "Semantic Scholar response missing paper object",
    );
  }

  const metadata = mapSemanticScholarPaperToMetadata(paper, {
    doi: fallbackDoi,
    arxivId: fallbackArxivId,
  });
  if (!metadata) {
    return providerFailure(
      "semantic_scholar",
      "invalid_response",
      "Semantic Scholar record missing title",
    );
  }

  return { ok: true, metadata };
}

export async function searchSemanticScholarByTitle(
  query: string,
  options: SemanticScholarSearchOptions = {},
): Promise<ProviderSearchResult> {
  const cleanQuery = stripMarkupToPlainText(query)
    .slice(0, MAX_TITLE_SEARCH_LENGTH)
    .trim();
  if (cleanQuery.length === 0) {
    return providerFailure(
      "semantic_scholar",
      "invalid_response",
      "Search query must not be empty",
    );
  }

  const limit = clampSearchLimit(options.limit);
  const url = `${SEMANTIC_SCHOLAR_SEARCH_URL}?query=${encodeURIComponent(cleanQuery)}&limit=${limit}&fields=${SEMANTIC_SCHOLAR_FIELDS}`;

  const res = await fetchProviderJson<SemanticScholarSearchResponse>(
    "semantic_scholar",
    url,
    buildSemanticScholarHeaders(options),
    options,
  );

  if (!res.ok) {
    return res;
  }

  if (!res.data || typeof res.data !== "object") {
    return providerFailure(
      "semantic_scholar",
      "invalid_response",
      "Semantic Scholar search response missing payload",
    );
  }

  if (res.data.data === undefined && res.data.total === 0) {
    return { ok: true, candidates: [] };
  }

  if (!Array.isArray(res.data.data)) {
    return providerFailure(
      "semantic_scholar",
      "invalid_response",
      "Semantic Scholar search response missing data array",
    );
  }

  const candidates: CanonicalPaperMetadata[] = [];
  for (const item of res.data.data) {
    if (candidates.length >= limit) {
      break;
    }
    const mapped = mapSemanticScholarPaperToMetadata(
      item as SemanticScholarPaperResponse,
    );
    if (mapped) {
      candidates.push(mapped);
    }
  }

  return { ok: true, candidates };
}
