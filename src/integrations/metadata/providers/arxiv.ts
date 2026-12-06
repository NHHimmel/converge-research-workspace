import {
  MAX_AUTHORS_COUNT,
  MAX_KEYWORDS_COUNT,
  normalizeCanonicalPaper,
  normalizeYear,
  parsePaperIdentifierInput,
  stripMarkupToPlainText,
} from "../normalize";
import type {
  PaperAuthor,
  ProviderLookupResult,
  ProviderRequestOptions,
} from "../types";
import {
  buildPoliteUserAgent,
  fetchProviderText,
  providerFailure,
} from "./http";

const ARXIV_QUERY_BASE_URL = "https://export.arxiv.org/api/query?id_list=";
export const DEFAULT_ARXIV_MIN_INTERVAL_MS = 3000;
const MAX_ARXIV_XML_LENGTH = 1_000_000;

export interface ArxivProviderOptions extends ProviderRequestOptions {
  minIntervalMs?: number;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

let lastArxivRequestAtMs = 0;
let arxivSpacingQueue: Promise<void> = Promise.resolve();

export function resetArxivRateLimitStateForTests(): void {
  lastArxivRequestAtMs = 0;
  arxivSpacingQueue = Promise.resolve();
}

async function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return;
  }
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function waitForArxivSpacingSlot(
  minIntervalMs: number,
  now: () => number,
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  if (minIntervalMs <= 0) {
    return;
  }

  const runSlot = async () => {
    const elapsed = now() - lastArxivRequestAtMs;
    const waitMs = minIntervalMs - elapsed;
    if (lastArxivRequestAtMs > 0 && waitMs > 0) {
      await sleep(waitMs, signal);
    }
    lastArxivRequestAtMs = now();
  };

  const next = arxivSpacingQueue.then(runSlot, runSlot);
  arxivSpacingQueue = next.catch(() => {});
  await next;
}

function extractFirstTagText(xml: string, tagName: string): string | null {
  const regex = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)</${tagName}>`, "i");
  const match = xml.match(regex);
  return match?.[1] !== undefined ? match[1] : null;
}

function extractArxivAuthors(entryXml: string): PaperAuthor[] {
  const authors: PaperAuthor[] = [];
  const authorBlockRegex = /<author\b[^>]*>([\s\S]*?)<\/author>/gi;
  let match: RegExpExecArray | null;

  while (
    (match = authorBlockRegex.exec(entryXml)) !== null &&
    authors.length < MAX_AUTHORS_COUNT
  ) {
    const block = match[1] ?? "";
    const rawName = extractFirstTagText(block, "name");
    if (!rawName) {
      continue;
    }
    const cleanName = stripMarkupToPlainText(rawName);
    if (cleanName.length > 0) {
      authors.push({ name: cleanName });
    }
  }

  return authors;
}

function extractArxivCategories(entryXml: string): string[] {
  const categories: string[] = [];
  const seen = new Set<string>();
  const categoryRegex = /<(?:arxiv:primary_)?category\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;

  while (
    (match = categoryRegex.exec(entryXml)) !== null &&
    categories.length < MAX_KEYWORDS_COUNT
  ) {
    const attrs = match[1] ?? "";
    const termMatch = attrs.match(/\bterm=["']([^"']+)["']/i);
    const term = termMatch?.[1]?.trim();
    if (term && !seen.has(term.toLowerCase())) {
      seen.add(term.toLowerCase());
      categories.push(term);
    }
  }

  return categories;
}

function extractAlternateLink(entryXml: string): string | null {
  const linkRegex = /<link\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;

  while ((match = linkRegex.exec(entryXml)) !== null) {
    const attrs = match[1] ?? "";
    const relMatch = attrs.match(/\brel=["']([^"']+)["']/i);
    if (relMatch?.[1]?.toLowerCase() !== "alternate") {
      continue;
    }
    const hrefMatch = attrs.match(/\bhref=["']([^"']+)["']/i);
    const href = hrefMatch?.[1]?.trim();
    if (href) {
      return href.replace(/^http:\/\/arxiv\.org\//i, "https://arxiv.org/");
    }
  }

  return null;
}

function extractArxivRecordId(entryIdText: string | null): string | null {
  if (!entryIdText) {
    return null;
  }
  const cleaned = stripMarkupToPlainText(entryIdText);
  const parsed = parsePaperIdentifierInput(cleaned);
  return parsed.kind === "arxiv" ? parsed.arxivId : null;
}

/**
 * Parses an arXiv Atom XML feed strictly with bounded regex/tag extraction
 * and zero XML entity expansion (`<!DOCTYPE` / `<!ENTITY` are never evaluated).
 */
export function parseArxivAtomResponse(
  xml: string,
  requestedArxivId: string,
): ProviderLookupResult {
  if (typeof xml !== "string" || xml.length === 0) {
    return providerFailure(
      "arxiv",
      "invalid_response",
      "arXiv returned an empty response",
    );
  }

  if (xml.length > MAX_ARXIV_XML_LENGTH) {
    return providerFailure(
      "arxiv",
      "invalid_response",
      "arXiv XML response exceeded maximum size",
    );
  }

  // Never process DTD / entity declarations; strip any DOCTYPE preamble safely.
  const safeXml = xml.replace(/<!DOCTYPE[\s\S]*?>/gi, "");
  const entryMatch = safeXml.match(/<entry\b[^>]*>([\s\S]*?)<\/entry>/i);

  if (!entryMatch?.[1]) {
    return providerFailure(
      "arxiv",
      "not_found",
      `arXiv record not found for ${requestedArxivId}`,
      404,
    );
  }

  const entryXml = entryMatch[1];
  const rawEntryId = extractFirstTagText(entryXml, "id");
  if (rawEntryId && rawEntryId.includes("arxiv.org/api/errors")) {
    return providerFailure(
      "arxiv",
      "not_found",
      `arXiv reported error entry for ${requestedArxivId}`,
      404,
    );
  }

  const rawTitle = extractFirstTagText(entryXml, "title");
  const title = rawTitle ? stripMarkupToPlainText(rawTitle) : "";
  const authors = extractArxivAuthors(entryXml);

  if (title.length === 0 || (title.toLowerCase() === "error" && authors.length === 0)) {
    return providerFailure(
      "arxiv",
      "not_found",
      `arXiv record missing title or returned error for ${requestedArxivId}`,
      404,
    );
  }

  const rawSummary = extractFirstTagText(entryXml, "summary");
  const rawPublished =
    extractFirstTagText(entryXml, "published") ??
    extractFirstTagText(entryXml, "updated");
  const yearMatch = rawPublished?.trim().match(/^(\d{4})/);
  const parsedYear = yearMatch?.[1]
    ? normalizeYear(Number.parseInt(yearMatch[1], 10))
    : null;

  const rawDoi = extractFirstTagText(entryXml, "arxiv:doi");
  const parsedDoi = rawDoi ? parsePaperIdentifierInput(stripMarkupToPlainText(rawDoi)) : null;
  const doi = parsedDoi?.kind === "doi" ? parsedDoi.doi : null;

  const rawJournalRef = extractFirstTagText(entryXml, "arxiv:journal_ref");
  const venue = rawJournalRef ? stripMarkupToPlainText(rawJournalRef) : null;

  const versionedId = extractArxivRecordId(rawEntryId) ?? requestedArxivId;
  const alternateUrl =
    extractAlternateLink(entryXml) ??
    `https://arxiv.org/abs/${encodeURIComponent(requestedArxivId)}`;

  const metadata = normalizeCanonicalPaper({
    doi,
    arxivId: requestedArxivId,
    canonicalUrl: alternateUrl,
    title,
    authors,
    abstract: rawSummary ?? null,
    year: parsedYear,
    venue,
    keywords: extractArxivCategories(entryXml),
    metadataSource: "arxiv",
    providerRecordId: versionedId,
    metadataVerificationState:
      authors.length > 0 ? "provider_verified" : "partial_unverified",
  });

  return { ok: true, metadata };
}

export async function fetchArxivById(
  arxivId: string,
  options: ArxivProviderOptions = {},
): Promise<ProviderLookupResult> {
  const parsedInput = parsePaperIdentifierInput(arxivId);
  if (parsedInput.kind !== "arxiv") {
    return providerFailure(
      "arxiv",
      "invalid_response",
      "Invalid arXiv identifier supplied to arXiv adapter",
    );
  }

  const normalizedArxivId = parsedInput.arxivId;
  const minIntervalMs =
    typeof options.minIntervalMs === "number" &&
    Number.isFinite(options.minIntervalMs) &&
    options.minIntervalMs >= 0
      ? options.minIntervalMs
      : DEFAULT_ARXIV_MIN_INTERVAL_MS;

  try {
    await waitForArxivSpacingSlot(
      minIntervalMs,
      options.now ?? Date.now,
      options.sleep ?? defaultSleep,
      options.signal,
    );
  } catch {
    return providerFailure(
      "arxiv",
      "timeout",
      "arXiv spacing wait aborted before request",
    );
  }

  const url = `${ARXIV_QUERY_BASE_URL}${encodeURIComponent(normalizedArxivId)}`;
  const res = await fetchProviderText(
    "arxiv",
    url,
    {
      Accept: "application/atom+xml, application/xml, text/xml",
      "User-Agent": buildPoliteUserAgent(options.contactEmail),
    },
    options,
  );

  if (!res.ok) {
    return res;
  }

  return parseArxivAtomResponse(res.text, normalizedArxivId);
}
