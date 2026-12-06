import {
  MAX_ABSTRACT_LENGTH,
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
  resolveContactEmail,
} from "./http";

const OPENALEX_DOI_BASE_URL = "https://api.openalex.org/works/https://doi.org/";
const OPENALEX_SEARCH_BASE_URL = "https://api.openalex.org/works";
const MAX_INVERTED_INDEX_TOKENS = 5000;
const MAX_WORD_POSITION = 100_000;

interface OpenAlexAuthorship {
  author?: {
    display_name?: unknown;
    orcid?: unknown;
  } | null;
  raw_author_name?: unknown;
}

interface OpenAlexWork {
  id?: unknown;
  doi?: unknown;
  title?: unknown;
  display_name?: unknown;
  publication_year?: unknown;
  authorships?: unknown;
  abstract_inverted_index?: unknown;
  primary_location?: {
    landing_page_url?: unknown;
    source?: {
      display_name?: unknown;
    } | null;
  } | null;
  keywords?: unknown;
  topics?: unknown;
}

/**
 * Reconstructs plain-text abstract from an OpenAlex `abstract_inverted_index`
 * safely bounded to `MAX_ABSTRACT_LENGTH` (15,000 chars) without sparse-array OOM.
 */
export function reconstructOpenAlexAbstract(
  invertedIndex: unknown,
  maxLength = MAX_ABSTRACT_LENGTH,
): string | null {
  if (
    !invertedIndex ||
    typeof invertedIndex !== "object" ||
    Array.isArray(invertedIndex)
  ) {
    return null;
  }

  const tokens: Array<{ pos: number; word: string }> = [];

  for (const [word, positions] of Object.entries(
    invertedIndex as Record<string, unknown>,
  )) {
    if (typeof word !== "string" || word.length === 0 || !Array.isArray(positions)) {
      continue;
    }
    for (const pos of positions) {
      if (tokens.length >= MAX_INVERTED_INDEX_TOKENS) {
        break;
      }
      if (
        typeof pos === "number" &&
        Number.isInteger(pos) &&
        pos >= 0 &&
        pos <= MAX_WORD_POSITION
      ) {
        tokens.push({ pos, word });
      }
    }
    if (tokens.length >= MAX_INVERTED_INDEX_TOKENS) {
      break;
    }
  }

  if (tokens.length === 0) {
    return null;
  }

  tokens.sort((a, b) => a.pos - b.pos);

  const chunks: string[] = [];
  let charEstimate = 0;

  for (const token of tokens) {
    chunks.push(token.word);
    charEstimate += token.word.length + 1;
    if (charEstimate >= maxLength + 512) {
      break;
    }
  }

  const cleaned = stripMarkupToPlainText(chunks.join(" "));
  if (cleaned.length === 0) {
    return null;
  }
  return cleaned.length <= maxLength
    ? cleaned
    : cleaned.slice(0, maxLength).trim();
}

function extractOpenAlexAuthors(rawAuthorships: unknown): PaperAuthor[] {
  if (!Array.isArray(rawAuthorships)) {
    return [];
  }

  const authors: PaperAuthor[] = [];
  for (const item of rawAuthorships) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const authorship = item as OpenAlexAuthorship;
    const rawName =
      typeof authorship.author?.display_name === "string"
        ? authorship.author.display_name
        : typeof authorship.raw_author_name === "string"
          ? authorship.raw_author_name
          : "";

    const cleanName = stripMarkupToPlainText(rawName);
    if (cleanName.length === 0) {
      continue;
    }

    const author: PaperAuthor = { name: cleanName };
    if (
      typeof authorship.author?.orcid === "string" &&
      authorship.author.orcid.trim().length > 0
    ) {
      author.orcid = authorship.author.orcid.trim();
    }
    authors.push(author);
  }

  return authors;
}

function extractOpenAlexKeywords(work: OpenAlexWork): string[] {
  const candidates = Array.isArray(work.keywords)
    ? work.keywords
    : Array.isArray(work.topics)
      ? work.topics
      : [];

  const out: string[] = [];
  for (const entry of candidates) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const name = (entry as { display_name?: unknown }).display_name;
    if (typeof name === "string" && name.trim().length > 0) {
      out.push(name);
    }
  }
  return out;
}

interface OpenAlexSearchResponse {
  results?: unknown;
}

export interface OpenAlexSearchOptions extends ProviderRequestOptions {
  limit?: number;
}

function clampSearchLimit(limit?: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return 5;
  }
  return Math.max(1, Math.min(5, Math.floor(limit)));
}

function mapOpenAlexWorkToMetadata(
  work: OpenAlexWork,
  fallbackDoi?: string,
): CanonicalPaperMetadata | null {
  if (!work || typeof work !== "object") {
    return null;
  }

  const rawTitle =
    typeof work.title === "string"
      ? work.title
      : typeof work.display_name === "string"
        ? work.display_name
        : "";
  const title = stripMarkupToPlainText(rawTitle);
  if (title.length === 0) {
    return null;
  }

  const authors = extractOpenAlexAuthors(work.authorships);
  const abstract = reconstructOpenAlexAbstract(work.abstract_inverted_index);

  const responseDoi =
    typeof work.doi === "string" && work.doi.trim().length > 0
      ? work.doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
      : (fallbackDoi ?? null);

  const rawLandingUrl =
    typeof work.primary_location?.landing_page_url === "string" &&
    work.primary_location.landing_page_url.trim().length > 0
      ? work.primary_location.landing_page_url.trim()
      : null;

  let inferredArxivId: string | null = null;
  if (rawLandingUrl) {
    const parsedLanding = parsePaperIdentifierInput(rawLandingUrl);
    if (parsedLanding.kind === "arxiv") {
      inferredArxivId = parsedLanding.arxivId;
    }
  }

  // Never infer an open-access PDF URL; prefer landing page URL or canonical DOI URL (`L84`).
  const landingUrl =
    rawLandingUrl ??
    (fallbackDoi
      ? `https://doi.org/${encodeURIComponent(fallbackDoi)}`
      : responseDoi
        ? `https://doi.org/${encodeURIComponent(responseDoi.toLowerCase())}`
        : typeof work.id === "string" && work.id.trim().length > 0
          ? work.id.trim()
          : null);

  const venue =
    typeof work.primary_location?.source?.display_name === "string"
      ? work.primary_location.source.display_name
      : null;

  const providerRecordId =
    typeof work.id === "string" && work.id.trim().length > 0
      ? work.id.trim()
      : (fallbackDoi ?? responseDoi ?? null);

  return normalizeCanonicalPaper({
    doi: responseDoi,
    arxivId: inferredArxivId,
    canonicalUrl: landingUrl,
    title,
    authors,
    abstract,
    year: normalizeYear(work.publication_year),
    venue,
    keywords: extractOpenAlexKeywords(work),
    metadataSource: "openalex",
    providerRecordId,
    metadataVerificationState:
      authors.length > 0 ? "provider_verified" : "partial_unverified",
  });
}

export async function fetchOpenAlexByDoi(
  doi: string,
  options: ProviderRequestOptions = {},
): Promise<ProviderLookupResult> {
  const parsedInput = parsePaperIdentifierInput(doi);
  if (parsedInput.kind !== "doi") {
    return providerFailure(
      "openalex",
      "invalid_response",
      "Invalid DOI supplied to OpenAlex adapter",
    );
  }

  const normalizedDoi = parsedInput.doi;
  const contactEmail = resolveContactEmail(options.contactEmail);
  const url = `${OPENALEX_DOI_BASE_URL}${encodeURIComponent(normalizedDoi)}?mailto=${encodeURIComponent(contactEmail)}`;

  const res = await fetchProviderJson<OpenAlexWork>(
    "openalex",
    url,
    {
      Accept: "application/json",
      "User-Agent": buildPoliteUserAgent(contactEmail),
    },
    options,
  );

  if (!res.ok) {
    return res;
  }

  const work = res.data;
  if (!work || typeof work !== "object") {
    return providerFailure(
      "openalex",
      "invalid_response",
      "OpenAlex response missing work payload",
    );
  }

  const metadata = mapOpenAlexWorkToMetadata(work, normalizedDoi);
  if (!metadata) {
    return providerFailure(
      "openalex",
      "invalid_response",
      "OpenAlex record missing title",
    );
  }

  return { ok: true, metadata };
}

export async function searchOpenAlexByTitle(
  query: string,
  options: OpenAlexSearchOptions = {},
): Promise<ProviderSearchResult> {
  const cleanQuery = stripMarkupToPlainText(query)
    .slice(0, MAX_TITLE_SEARCH_LENGTH)
    .trim();
  if (cleanQuery.length === 0) {
    return providerFailure(
      "openalex",
      "invalid_response",
      "Search query must not be empty",
    );
  }

  const limit = clampSearchLimit(options.limit);
  const contactEmail = resolveContactEmail(options.contactEmail);
  const url = `${OPENALEX_SEARCH_BASE_URL}?search=${encodeURIComponent(cleanQuery)}&per-page=${limit}&mailto=${encodeURIComponent(contactEmail)}`;

  const res = await fetchProviderJson<OpenAlexSearchResponse>(
    "openalex",
    url,
    {
      Accept: "application/json",
      "User-Agent": buildPoliteUserAgent(contactEmail),
    },
    options,
  );

  if (!res.ok) {
    return res;
  }

  if (!res.data || typeof res.data !== "object" || !Array.isArray(res.data.results)) {
    return providerFailure(
      "openalex",
      "invalid_response",
      "OpenAlex search response missing results array",
    );
  }

  const candidates: CanonicalPaperMetadata[] = [];
  for (const item of res.data.results) {
    if (candidates.length >= limit) {
      break;
    }
    const mapped = mapOpenAlexWorkToMetadata(item as OpenAlexWork);
    if (mapped) {
      candidates.push(mapped);
    }
  }

  return { ok: true, candidates };
}
