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

const CROSSREF_WORKS_BASE_URL = "https://api.crossref.org/works/";
const CROSSREF_SEARCH_BASE_URL = "https://api.crossref.org/works";

interface CrossrefDateParts {
  "date-parts"?: unknown;
}

interface CrossrefAuthor {
  given?: unknown;
  family?: unknown;
  name?: unknown;
  ORCID?: unknown;
}

interface CrossrefWorkMessage {
  DOI?: unknown;
  URL?: unknown;
  title?: unknown;
  author?: unknown;
  abstract?: unknown;
  published?: CrossrefDateParts;
  "published-print"?: CrossrefDateParts;
  "published-online"?: CrossrefDateParts;
  issued?: CrossrefDateParts;
  "container-title"?: unknown;
  "short-container-title"?: unknown;
  subject?: unknown;
}

interface CrossrefWorkResponse {
  message?: CrossrefWorkMessage;
}

interface CrossrefSearchResponse {
  message?: {
    items?: unknown;
  };
}

export interface CrossrefSearchOptions extends ProviderRequestOptions {
  limit?: number;
}

function clampSearchLimit(limit?: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return 5;
  }
  return Math.max(1, Math.min(5, Math.floor(limit)));
}

function extractCrossrefYear(message: CrossrefWorkMessage): number | null {
  const candidates = [
    message.published,
    message["published-print"],
    message["published-online"],
    message.issued,
  ];

  for (const field of candidates) {
    const parts = field?.["date-parts"];
    if (!Array.isArray(parts)) {
      continue;
    }
    const firstTuple = parts[0];
    if (!Array.isArray(firstTuple)) {
      continue;
    }
    const year = normalizeYear(firstTuple[0]);
    if (year !== null) {
      return year;
    }
  }

  return null;
}

function extractCrossrefAuthors(rawAuthors: unknown): PaperAuthor[] {
  if (!Array.isArray(rawAuthors)) {
    return [];
  }

  const authors: PaperAuthor[] = [];
  for (const item of rawAuthors) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const author = item as CrossrefAuthor;
    let name = "";
    if (typeof author.name === "string" && author.name.trim().length > 0) {
      name = author.name;
    } else {
      const parts = [author.given, author.family].filter(
        (part): part is string => typeof part === "string" && part.trim().length > 0,
      );
      name = parts.join(" ");
    }

    const cleanName = stripMarkupToPlainText(name);
    if (cleanName.length === 0) {
      continue;
    }

    const entry: PaperAuthor = { name: cleanName };
    if (typeof author.ORCID === "string" && author.ORCID.trim().length > 0) {
      entry.orcid = author.ORCID.trim();
    }
    authors.push(entry);
  }

  return authors;
}

function firstStringFromArray(value: unknown): string | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const first = value[0];
  return typeof first === "string" ? first : null;
}

function mapCrossrefWorkToMetadata(
  message: CrossrefWorkMessage,
  fallbackDoi?: string,
): CanonicalPaperMetadata | null {
  if (!message || typeof message !== "object") {
    return null;
  }

  const rawTitle = firstStringFromArray(message.title);
  const title = rawTitle ? stripMarkupToPlainText(rawTitle) : "";
  if (title.length === 0) {
    return null;
  }

  const authors = extractCrossrefAuthors(message.author);
  const responseDoi =
    typeof message.DOI === "string" && message.DOI.trim().length > 0
      ? message.DOI.trim()
      : (fallbackDoi ?? null);

  const canonicalUrl =
    typeof message.URL === "string" && message.URL.trim().length > 0
      ? message.URL
      : responseDoi
        ? `https://doi.org/${encodeURIComponent(responseDoi.toLowerCase())}`
        : null;

  const venue =
    firstStringFromArray(message["container-title"]) ??
    firstStringFromArray(message["short-container-title"]);

  const keywords = Array.isArray(message.subject)
    ? message.subject.filter((item): item is string => typeof item === "string")
    : [];

  return normalizeCanonicalPaper({
    doi: responseDoi,
    arxivId: null,
    canonicalUrl,
    title,
    authors,
    abstract: typeof message.abstract === "string" ? message.abstract : null,
    year: extractCrossrefYear(message),
    venue,
    keywords,
    metadataSource: "crossref",
    providerRecordId: fallbackDoi ?? (responseDoi ? responseDoi.toLowerCase() : null),
    metadataVerificationState:
      authors.length > 0 ? "provider_verified" : "partial_unverified",
  });
}

export async function fetchCrossrefByDoi(
  doi: string,
  options: ProviderRequestOptions = {},
): Promise<ProviderLookupResult> {
  const parsedInput = parsePaperIdentifierInput(doi);
  if (parsedInput.kind !== "doi") {
    return providerFailure(
      "crossref",
      "invalid_response",
      "Invalid DOI supplied to Crossref adapter",
    );
  }

  const normalizedDoi = parsedInput.doi;
  const url = `${CROSSREF_WORKS_BASE_URL}${encodeURIComponent(normalizedDoi)}`;

  const res = await fetchProviderJson<CrossrefWorkResponse>(
    "crossref",
    url,
    {
      Accept: "application/json",
      "User-Agent": buildPoliteUserAgent(options.contactEmail),
    },
    options,
  );

  if (!res.ok) {
    return res;
  }

  const message = res.data?.message;
  if (!message || typeof message !== "object") {
    return providerFailure(
      "crossref",
      "invalid_response",
      "Crossref response missing work message",
    );
  }

  const metadata = mapCrossrefWorkToMetadata(message, normalizedDoi);
  if (!metadata) {
    return providerFailure(
      "crossref",
      "invalid_response",
      "Crossref record missing title",
    );
  }

  return { ok: true, metadata };
}

export async function searchCrossrefByTitle(
  query: string,
  options: CrossrefSearchOptions = {},
): Promise<ProviderSearchResult> {
  const cleanQuery = stripMarkupToPlainText(query)
    .slice(0, MAX_TITLE_SEARCH_LENGTH)
    .trim();
  if (cleanQuery.length === 0) {
    return providerFailure(
      "crossref",
      "invalid_response",
      "Search query must not be empty",
    );
  }

  const limit = clampSearchLimit(options.limit);
  const url = `${CROSSREF_SEARCH_BASE_URL}?query.bibliographic=${encodeURIComponent(cleanQuery)}&rows=${limit}`;

  const res = await fetchProviderJson<CrossrefSearchResponse>(
    "crossref",
    url,
    {
      Accept: "application/json",
      "User-Agent": buildPoliteUserAgent(options.contactEmail),
    },
    options,
  );

  if (!res.ok) {
    return res;
  }

  const items = res.data?.message?.items;
  if (!Array.isArray(items)) {
    return providerFailure(
      "crossref",
      "invalid_response",
      "Crossref search response missing items array",
    );
  }

  const candidates: CanonicalPaperMetadata[] = [];
  for (const item of items) {
    if (candidates.length >= limit) {
      break;
    }
    const mapped = mapCrossrefWorkToMetadata(item as CrossrefWorkMessage);
    if (mapped) {
      candidates.push(mapped);
    }
  }

  return { ok: true, candidates };
}
