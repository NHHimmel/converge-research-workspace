import {
  safeHttpUrlSchema,
  type VerificationState,
} from "@/lib/validation/primitives";
import type {
  CanonicalPaperMetadata,
  MetadataSource,
  PaperAuthor,
  ParsedPaperInput,
} from "./types";

export const MAX_TITLE_LENGTH = 500;
export const MIN_TITLE_SEARCH_LENGTH = 3;
export const MAX_TITLE_SEARCH_LENGTH = 300;
export const MAX_ABSTRACT_LENGTH = 15_000;
export const MAX_VENUE_LENGTH = 300;
export const MAX_AUTHORS_COUNT = 100;
export const MAX_AUTHOR_NAME_LENGTH = 160;
export const MAX_ORCID_LENGTH = 64;
export const MAX_KEYWORDS_COUNT = 30;
export const MAX_KEYWORD_LENGTH = 80;
export const MAX_PROVIDER_RECORD_ID_LENGTH = 256;
export const MIN_PUBLICATION_YEAR = 1400;
export const MAX_PUBLICATION_YEAR = 2100;

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const NON_HTTP_SCHEME_REGEX =
  /^(?:[a-z][a-z0-9+.-]*:\/\/|(?:javascript|data|vbscript|file|ftp|mailto|tel|blob|about):)/i;
const DOI_PATTERN = /^10\.\d{4,9}\/[^\s"<>]+$/i;
const MODERN_ARXIV_PATTERN = /^\d{4}\.\d{4,5}(?:v\d+)?$/i;
const LEGACY_ARXIV_PATTERN = /^[a-z-]+(?:\.[a-z]{2})?\/\d{7}(?:v\d+)?$/i;

const KNOWN_DOI_HOSTS = new Set(["doi.org", "www.doi.org", "dx.doi.org"]);
const KNOWN_ARXIV_HOSTS = new Set([
  "arxiv.org",
  "www.arxiv.org",
  "export.arxiv.org",
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function stripTrailingIdentifierPunctuation(value: string): string {
  let result = value.trim();
  while (result.length > 0) {
    const last = result[result.length - 1];
    if (
      last === "." ||
      last === "," ||
      last === ";" ||
      last === ":" ||
      last === "!" ||
      last === "?" ||
      last === "'" ||
      last === '"' ||
      last === "]" ||
      last === "}" ||
      last === ">"
    ) {
      result = result.slice(0, -1);
      continue;
    }
    if (last === ")") {
      const openCount = (result.match(/\(/g) ?? []).length;
      const closeCount = (result.match(/\)/g) ?? []).length;
      if (closeCount > openCount) {
        result = result.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return result;
}

function normalizeDoiCandidate(rawCandidate: string): string | null {
  let candidate = rawCandidate.trim();
  candidate = candidate.replace(/^doi:\s*/i, "");
  candidate = stripTrailingIdentifierPunctuation(candidate);

  if (!DOI_PATTERN.test(candidate)) {
    return null;
  }

  return candidate.toLowerCase();
}

function normalizeArxivCandidate(rawCandidate: string): string | null {
  let candidate = rawCandidate.trim();
  candidate = candidate.replace(/^arxiv:\s*/i, "");
  candidate = stripTrailingIdentifierPunctuation(candidate);
  candidate = candidate.replace(/\.pdf$/i, "");
  candidate = stripTrailingIdentifierPunctuation(candidate);

  if (
    MODERN_ARXIV_PATTERN.test(candidate) ||
    LEGACY_ARXIV_PATTERN.test(candidate)
  ) {
    return candidate.toLowerCase();
  }

  return null;
}

function safeDecodeUriComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Parses a raw user input (DOI, arXiv ID, known doi.org/arxiv.org URL, arbitrary URL,
 * or paper title/keyword query) without performing any outbound network requests (`SEC-07`).
 */
export function parsePaperIdentifierInput(raw: string): ParsedPaperInput {
  if (typeof raw !== "string") {
    return { kind: "invalid", reason: "Identifier, URL, or title query must be a string" };
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { kind: "invalid", reason: "Identifier, URL, or title query is required" };
  }

  if (CONTROL_CHAR_REGEX.test(trimmed)) {
    return {
      kind: "invalid",
      reason: "Input must not contain control characters",
    };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const validatedUrl = safeHttpUrlSchema.safeParse(trimmed);
    if (!validatedUrl.success) {
      return { kind: "invalid", reason: "Invalid HTTP/HTTPS URL" };
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(validatedUrl.data);
    } catch {
      return { kind: "invalid", reason: "Invalid HTTP/HTTPS URL" };
    }

    const hostname = parsedUrl.hostname.toLowerCase();

    if (KNOWN_DOI_HOSTS.has(hostname)) {
      const rawPath = parsedUrl.pathname.replace(/^\/+/, "");
      const decodedPath = safeDecodeUriComponent(rawPath);
      const doi = normalizeDoiCandidate(decodedPath);
      if (doi) {
        return { kind: "doi", doi };
      }
    }

    if (KNOWN_ARXIV_HOSTS.has(hostname)) {
      const pathMatch = parsedUrl.pathname.match(
        /^\/(?:abs|pdf|html|e-print)\/(.+?)\/?$/i,
      );
      if (pathMatch?.[1]) {
        const decodedId = safeDecodeUriComponent(pathMatch[1]);
        const arxivId = normalizeArxivCandidate(decodedId);
        if (arxivId) {
          return { kind: "arxiv", arxivId };
        }
      }
    }

    return { kind: "unrecognized_url", canonicalUrl: validatedUrl.data };
  }

  // Reject explicit non-HTTP(S) schemes without rejecting paper titles containing colons.
  if (NON_HTTP_SCHEME_REGEX.test(trimmed)) {
    return { kind: "invalid", reason: "Unsupported URL scheme" };
  }

  if (/^doi:/i.test(trimmed) || /^10\.\d{4,9}\//i.test(trimmed)) {
    const doi = normalizeDoiCandidate(trimmed);
    if (doi) {
      return { kind: "doi", doi };
    }
    return { kind: "invalid", reason: "Invalid DOI format" };
  }

  if (/^arxiv:/i.test(trimmed)) {
    const arxivId = normalizeArxivCandidate(trimmed);
    if (arxivId) {
      return { kind: "arxiv", arxivId };
    }
    return { kind: "invalid", reason: "Invalid arXiv identifier format" };
  }

  const rawArxiv = normalizeArxivCandidate(trimmed);
  if (rawArxiv) {
    return { kind: "arxiv", arxivId: rawArxiv };
  }

  const cleanedQuery = truncateText(
    stripMarkupToPlainText(trimmed),
    MAX_TITLE_SEARCH_LENGTH,
  );
  if (cleanedQuery.length < MIN_TITLE_SEARCH_LENGTH) {
    return {
      kind: "invalid",
      reason:
        "Input must be a valid DOI, arXiv ID, URL, or a title query of at least 3 characters",
    };
  }

  return { kind: "title_search", query: cleanedQuery };
}

function decodeHtmlXmlEntities(input: string): string {
  return input.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos|nbsp);/g,
    (fullMatch, entity: string) => {
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const codePoint = Number.parseInt(entity.slice(2), 16);
        return isSafeUnicodeCodePoint(codePoint)
          ? String.fromCodePoint(codePoint)
          : fullMatch;
      }
      if (entity.startsWith("#")) {
        const codePoint = Number.parseInt(entity.slice(1), 10);
        return isSafeUnicodeCodePoint(codePoint)
          ? String.fromCodePoint(codePoint)
          : fullMatch;
      }
      return NAMED_ENTITIES[entity] ?? fullMatch;
    },
  );
}

function isSafeUnicodeCodePoint(cp: number): boolean {
  if (!Number.isInteger(cp) || cp <= 0 || cp > 0x10ffff) {
    return false;
  }
  if (cp >= 0xd800 && cp <= 0xdfff) {
    return false;
  }
  if (cp < 0x20 && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) {
    return false;
  }
  return cp !== 0x7f;
}

/**
 * Strips JATS/XML/HTML markup tags, decodes common entities, and collapses whitespace (`SEC-06`).
 */
export function stripMarkupToPlainText(raw: string): string {
  if (typeof raw !== "string" || raw.length === 0) {
    return "";
  }

  let text = raw.replace(/\0/g, "");
  // Drop script/style element contents before stripping remaining markup tags.
  text = text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ");
  text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");
  // Preserve spacing at block boundaries and line breaks.
  text = text.replace(
    /<\/?(?:p|div|section|sec|title|subtitle|li|ul|ol|blockquote|br|hr|jats:p|jats:title|jats:sec)\b[^>]*>/gi,
    " ",
  );
  // Strip any remaining XML/HTML/JATS tags.
  text = text.replace(/<[^>]+>/g, "");
  // Decode entities after tag removal so `&lt;script&gt;` stays inert text.
  text = decodeHtmlXmlEntities(text);
  return text.replace(/\s+/g, " ").trim();
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }
  return value.slice(0, maxLength).trim();
}

export function normalizeYear(year: unknown): number | null {
  if (typeof year !== "number" || !Number.isInteger(year)) {
    return null;
  }
  if (year < MIN_PUBLICATION_YEAR || year > MAX_PUBLICATION_YEAR) {
    return null;
  }
  return year;
}

export function sanitizeCanonicalUrl(url: unknown): string | null {
  if (typeof url !== "string") {
    return null;
  }
  const parsed = safeHttpUrlSchema.safeParse(url);
  return parsed.success ? parsed.data : null;
}

function sanitizeAuthors(authors: unknown): PaperAuthor[] {
  if (!Array.isArray(authors)) {
    return [];
  }

  const sanitized: PaperAuthor[] = [];
  for (const entry of authors) {
    if (sanitized.length >= MAX_AUTHORS_COUNT) {
      break;
    }
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const candidate = entry as { name?: unknown; orcid?: unknown };
    if (typeof candidate.name !== "string") {
      continue;
    }
    const cleanName = truncateText(
      stripMarkupToPlainText(candidate.name),
      MAX_AUTHOR_NAME_LENGTH,
    );
    if (cleanName.length === 0) {
      continue;
    }

    const author: PaperAuthor = { name: cleanName };
    if (typeof candidate.orcid === "string") {
      const cleanOrcid = truncateText(
        stripMarkupToPlainText(candidate.orcid),
        MAX_ORCID_LENGTH,
      );
      if (cleanOrcid.length > 0) {
        author.orcid = cleanOrcid;
      }
    }
    sanitized.push(author);
  }

  return sanitized;
}

function sanitizeKeywords(keywords: unknown): string[] {
  if (!Array.isArray(keywords)) {
    return [];
  }

  const seen = new Set<string>();
  const sanitized: string[] = [];

  for (const entry of keywords) {
    if (sanitized.length >= MAX_KEYWORDS_COUNT) {
      break;
    }
    if (typeof entry !== "string") {
      continue;
    }
    const cleanKeyword = truncateText(
      stripMarkupToPlainText(entry),
      MAX_KEYWORD_LENGTH,
    );
    if (cleanKeyword.length === 0) {
      continue;
    }
    const dedupeKey = cleanKeyword.toLowerCase();
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    sanitized.push(cleanKeyword);
  }

  return sanitized;
}

export function buildAuthorsText(authors: readonly PaperAuthor[]): string {
  return authors
    .map((author) => stripMarkupToPlainText(author.name))
    .filter((name) => name.length > 0)
    .join(", ");
}

export function formatAuthorsSummary(authors: readonly PaperAuthor[]): string {
  const names = authors
    .map((author) => stripMarkupToPlainText(author.name))
    .filter((name) => name.length > 0);

  if (names.length === 0) {
    return "";
  }
  if (names.length <= 3) {
    return names.join(", ");
  }
  return `${names.slice(0, 3).join(", ")} et al.`;
}

/**
 * Enforces field bounds, markup stripping, year range, author cap, and URL safety
 * on a partial metadata object without fabricating unknown fields.
 */
export function sanitizeMetadataBounds(
  partial: Partial<CanonicalPaperMetadata>,
): Partial<CanonicalPaperMetadata> {
  const out: Partial<CanonicalPaperMetadata> = {};

  if (partial.doi !== undefined) {
    if (partial.doi === null) {
      out.doi = null;
    } else {
      const stripped = stripMarkupToPlainText(partial.doi);
      out.doi = normalizeDoiCandidate(stripped);
    }
  }

  if (partial.arxivId !== undefined) {
    if (partial.arxivId === null) {
      out.arxivId = null;
    } else {
      const stripped = stripMarkupToPlainText(partial.arxivId);
      out.arxivId = normalizeArxivCandidate(stripped);
    }
  }

  if (partial.canonicalUrl !== undefined) {
    out.canonicalUrl = sanitizeCanonicalUrl(partial.canonicalUrl);
  }

  if (partial.title !== undefined) {
    out.title = truncateText(
      stripMarkupToPlainText(partial.title),
      MAX_TITLE_LENGTH,
    );
  }

  if (partial.authors !== undefined) {
    const authors = sanitizeAuthors(partial.authors);
    out.authors = authors;
    out.authorsText = buildAuthorsText(authors);
  } else if (partial.authorsText !== undefined) {
    out.authorsText = stripMarkupToPlainText(partial.authorsText);
  }

  if (partial.abstract !== undefined) {
    if (partial.abstract === null) {
      out.abstract = null;
    } else {
      const cleanAbstract = truncateText(
        stripMarkupToPlainText(partial.abstract),
        MAX_ABSTRACT_LENGTH,
      );
      out.abstract = cleanAbstract.length > 0 ? cleanAbstract : null;
    }
  }

  if (partial.year !== undefined) {
    out.year = normalizeYear(partial.year);
  }

  if (partial.venue !== undefined) {
    if (partial.venue === null) {
      out.venue = null;
    } else {
      const cleanVenue = truncateText(
        stripMarkupToPlainText(partial.venue),
        MAX_VENUE_LENGTH,
      );
      out.venue = cleanVenue.length > 0 ? cleanVenue : null;
    }
  }

  if (partial.keywords !== undefined) {
    out.keywords = sanitizeKeywords(partial.keywords);
  }

  if (partial.metadataSource !== undefined) {
    out.metadataSource = partial.metadataSource;
  }

  if (partial.providerRecordId !== undefined) {
    if (partial.providerRecordId === null) {
      out.providerRecordId = null;
    } else {
      const cleanRecordId = truncateText(
        stripMarkupToPlainText(partial.providerRecordId),
        MAX_PROVIDER_RECORD_ID_LENGTH,
      );
      out.providerRecordId = cleanRecordId.length > 0 ? cleanRecordId : null;
    }
  }

  if (partial.metadataVerificationState !== undefined) {
    out.metadataVerificationState = partial.metadataVerificationState;
  }

  return out;
}

export interface NormalizeCanonicalPaperInput
  extends Partial<CanonicalPaperMetadata> {
  title: string;
  metadataSource: MetadataSource;
  metadataVerificationState: VerificationState;
}

/**
 * Produces a complete, bounded `CanonicalPaperMetadata` record suitable for DB persistence.
 */
export function normalizeCanonicalPaper(
  input: NormalizeCanonicalPaperInput,
): CanonicalPaperMetadata {
  const sanitized = sanitizeMetadataBounds(input);
  const authors = sanitized.authors ?? [];

  return {
    doi: sanitized.doi ?? null,
    arxivId: sanitized.arxivId ?? null,
    canonicalUrl: sanitized.canonicalUrl ?? null,
    title: sanitized.title ?? "",
    authors,
    authorsText: sanitized.authorsText ?? buildAuthorsText(authors),
    abstract: sanitized.abstract ?? null,
    year: sanitized.year ?? null,
    venue: sanitized.venue ?? null,
    keywords: sanitized.keywords ?? [],
    metadataSource: input.metadataSource,
    providerRecordId: sanitized.providerRecordId ?? null,
    metadataVerificationState: input.metadataVerificationState,
  };
}
