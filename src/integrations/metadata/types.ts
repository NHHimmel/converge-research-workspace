import type { VerificationState } from "@/lib/validation/primitives";

export type MetadataSource =
  | "crossref"
  | "openalex"
  | "semantic_scholar"
  | "arxiv"
  | "manual";

export type MetadataProviderName =
  | "crossref"
  | "openalex"
  | "semantic_scholar"
  | "arxiv";

export interface PaperAuthor {
  name: string;
  orcid?: string;
}

export interface CanonicalPaperMetadata {
  doi: string | null;
  arxivId: string | null;
  canonicalUrl: string | null;
  title: string;
  authors: PaperAuthor[];
  authorsText: string;
  abstract: string | null;
  year: number | null;
  venue: string | null;
  keywords: string[];
  metadataSource: MetadataSource;
  providerRecordId: string | null;
  metadataVerificationState: VerificationState;
}

export type ParsedPaperInput =
  | { kind: "doi"; doi: string }
  | { kind: "arxiv"; arxivId: string }
  | { kind: "title_search"; query: string }
  | { kind: "unrecognized_url"; canonicalUrl: string }
  | { kind: "invalid"; reason: string };

export interface PaperSearchCandidate {
  metadata: CanonicalPaperMetadata;
  paperId?: string;
  alreadyInProject?: boolean;
}

export interface ResolveMetadataResult {
  status: "resolved" | "candidates" | "fallback_manual";
  cached: boolean;
  paperId?: string;
  alreadyInProject?: boolean;
  metadata: Partial<CanonicalPaperMetadata>;
  candidates?: PaperSearchCandidate[];
  warnings: string[];
}

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface ProviderRequestOptions {
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
  timeoutMs?: number;
  contactEmail?: string;
}

export type ProviderFailureReason =
  | "not_found"
  | "rate_limited"
  | "timeout"
  | "upstream_error"
  | "invalid_response";

export type ProviderLookupResult =
  | { ok: true; metadata: CanonicalPaperMetadata }
  | {
      ok: false;
      provider: MetadataProviderName;
      reason: ProviderFailureReason;
      status?: number;
      message: string;
    };

export type ProviderSearchResult =
  | { ok: true; candidates: CanonicalPaperMetadata[] }
  | {
      ok: false;
      provider: MetadataProviderName;
      reason: ProviderFailureReason;
      status?: number;
      message: string;
    };
