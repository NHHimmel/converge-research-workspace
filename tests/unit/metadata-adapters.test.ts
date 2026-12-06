import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildAuthorsText,
  formatAuthorsSummary,
  MAX_ABSTRACT_LENGTH,
  MAX_AUTHORS_COUNT,
  MAX_TITLE_LENGTH,
  normalizeCanonicalPaper,
  parsePaperIdentifierInput,
  sanitizeMetadataBounds,
  stripMarkupToPlainText,
} from "@/integrations/metadata/normalize";
import {
  fetchArxivById,
  resetArxivRateLimitStateForTests,
} from "@/integrations/metadata/providers/arxiv";
import {
  fetchOpenAlexByDoi,
  reconstructOpenAlexAbstract,
  searchOpenAlexByTitle,
} from "@/integrations/metadata/providers/openalex";
import {
  fetchSemanticScholarByIdentifier,
  searchSemanticScholarByTitle,
} from "@/integrations/metadata/providers/semantic-scholar";
import {
  fetchCrossrefByDoi,
  searchCrossrefByTitle,
} from "@/integrations/metadata/providers/crossref";
import {
  ARXIV_CACHE_TTL_MS,
  DOI_CACHE_TTL_MS,
  NEGATIVE_CACHE_TTL_MS,
  resolvePaperMetadata,
  type CachedPaperRecord,
  type MetadataCacheStore,
  type MetadataLookupCacheEntry,
} from "@/integrations/metadata/resolve";
import type { CanonicalPaperMetadata, FetchLike } from "@/integrations/metadata/types";

function createInMemoryCacheStore(initial?: {
  papers?: CachedPaperRecord[];
  lookupEntries?: MetadataLookupCacheEntry[];
}) {
  const papersById = new Map<string, CachedPaperRecord>();
  const lookupCache = new Map<string, MetadataLookupCacheEntry>();
  let nextId = 1;

  for (const paper of initial?.papers ?? []) {
    papersById.set(paper.id, paper);
  }
  for (const entry of initial?.lookupEntries ?? []) {
    lookupCache.set(entry.lookupKey, entry);
  }

  const upsertPaperCalls: Array<{
    metadata: CanonicalPaperMetadata;
    fetchedAt: Date;
  }> = [];
  const upsertCacheCalls: Array<{
    lookupKey: string;
    status: "hit" | "not_found" | "error";
    paperId: string | null;
    expiresAt: Date;
  }> = [];

  const store: MetadataCacheStore = {
    async findPublicCachedPaperByDoi(doi) {
      const target = doi.toLowerCase();
      for (const paper of papersById.values()) {
        if (paper.metadata.doi?.toLowerCase() === target) {
          return paper;
        }
      }
      return null;
    },
    async findPublicCachedPaperByArxivId(arxivId) {
      const target = arxivId.toLowerCase();
      for (const paper of papersById.values()) {
        if (paper.metadata.arxivId?.toLowerCase() === target) {
          return paper;
        }
      }
      return null;
    },
    async getLookupCache(lookupKey) {
      return lookupCache.get(lookupKey) ?? null;
    },
    async upsertPublicCachedPaper(metadata, fetchedAt) {
      upsertPaperCalls.push({ metadata, fetchedAt });
      let existingId: string | null = null;
      for (const paper of papersById.values()) {
        if (
          (metadata.doi &&
            paper.metadata.doi?.toLowerCase() === metadata.doi.toLowerCase()) ||
          (metadata.arxivId &&
            paper.metadata.arxivId?.toLowerCase() ===
              metadata.arxivId.toLowerCase())
        ) {
          existingId = paper.id;
          break;
        }
      }
      const id = existingId ?? `paper-${nextId++}`;
      papersById.set(id, {
        id,
        externalFetchedAt: fetchedAt.toISOString(),
        metadata,
      });
      return { id };
    },
    async upsertLookupCache(entry) {
      upsertCacheCalls.push(entry);
      lookupCache.set(entry.lookupKey, {
        lookupKey: entry.lookupKey,
        status: entry.status,
        paperId: entry.paperId,
        expiresAt: entry.expiresAt.toISOString(),
      });
    },
  };

  return { store, papersById, lookupCache, upsertPaperCalls, upsertCacheCalls };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function xmlResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "application/atom+xml" },
  });
}

afterEach(() => {
  resetArxivRateLimitStateForTests();
  delete process.env.SEMANTIC_SCHOLAR_API_KEY;
  delete process.env.METADATA_CONTACT_EMAIL;
});

describe("parsePaperIdentifierInput & SSRF safety", () => {
  it("extracts and normalizes DOIs from raw IDs, doi: prefix, and doi.org URLs", () => {
    expect(parsePaperIdentifierInput("10.1038/Nature12373")).toEqual({
      kind: "doi",
      doi: "10.1038/nature12373",
    });
    expect(parsePaperIdentifierInput("doi: 10.1145/3290605.3300233.")).toEqual({
      kind: "doi",
      doi: "10.1145/3290605.3300233",
    });
    expect(
      parsePaperIdentifierInput("https://doi.org/10.1000/XYZ123)"),
    ).toEqual({
      kind: "doi",
      doi: "10.1000/xyz123",
    });
    expect(
      parsePaperIdentifierInput("http://dx.doi.org/10.1002/(SICI)1097-0258(1998)1:1"),
    ).toEqual({
      kind: "doi",
      doi: "10.1002/(sici)1097-0258(1998)1:1",
    });
  });

  it("extracts and normalizes modern and legacy arXiv IDs", () => {
    expect(parsePaperIdentifierInput("2301.07041v2")).toEqual({
      kind: "arxiv",
      arxivId: "2301.07041v2",
    });
    expect(parsePaperIdentifierInput("arXiv:2301.07041")).toEqual({
      kind: "arxiv",
      arxivId: "2301.07041",
    });
    expect(
      parsePaperIdentifierInput("https://arxiv.org/pdf/2301.07041v1.pdf"),
    ).toEqual({
      kind: "arxiv",
      arxivId: "2301.07041v1",
    });
    expect(
      parsePaperIdentifierInput("https://arxiv.org/abs/hep-th/9901001v2"),
    ).toEqual({
      kind: "arxiv",
      arxivId: "hep-th/9901001v2",
    });
    expect(parsePaperIdentifierInput("math.GT/0309136")).toEqual({
      kind: "arxiv",
      arxivId: "math.gt/0309136",
    });
  });

  it("classifies arbitrary and internal SSRF URLs as unrecognized_url without outbound fetch", async () => {
    const ssrfAndArbitraryUrls = [
      "http://169.254.169.254/latest/meta-data",
      "http://127.0.0.1:5432",
      "https://publisher.example.com/paper.html",
    ];

    const fetchMock = vi.fn<FetchLike>();

    for (const url of ssrfAndArbitraryUrls) {
      expect(parsePaperIdentifierInput(url)).toEqual({
        kind: "unrecognized_url",
        canonicalUrl: url,
      });

      const result = await resolvePaperMetadata(url, { fetchImpl: fetchMock });
      expect(result).toEqual({
        status: "fallback_manual",
        cached: false,
        metadata: {
          canonicalUrl: url,
          metadataSource: "manual",
          metadataVerificationState: "manual_unverified",
        },
        warnings: ["UNRECOGNIZED_URL_MANUAL_REQUIRED"],
      });
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects non-http(s) schemes and control characters as invalid", () => {
    expect(parsePaperIdentifierInput("javascript:alert(1)").kind).toBe("invalid");
    expect(parsePaperIdentifierInput("data:text/html,<script>").kind).toBe(
      "invalid",
    );
    expect(parsePaperIdentifierInput("vbscript:msgbox(1)").kind).toBe("invalid");
    expect(parsePaperIdentifierInput("file:///etc/passwd").kind).toBe("invalid");
    expect(parsePaperIdentifierInput("ftp://example.com/file.pdf").kind).toBe(
      "invalid",
    );
    expect(parsePaperIdentifierInput("mailto:user@example.com").kind).toBe(
      "invalid",
    );
    expect(parsePaperIdentifierInput("custom+scheme://open/paper").kind).toBe(
      "invalid",
    );
    expect(parsePaperIdentifierInput("doi:").kind).toBe("invalid");
    expect(parsePaperIdentifierInput("arxiv:not-valid").kind).toBe("invalid");
    expect(parsePaperIdentifierInput("10.1000/abc\u0000").kind).toBe("invalid");
    expect(parsePaperIdentifierInput("   ").kind).toBe("invalid");
  });

  it("classifies plain text and colon-containing paper titles as title_search bounded to 300 chars", () => {
    expect(
      parsePaperIdentifierInput(
        "PagedAttention: Efficient Memory Management for Large Language Model Serving",
      ),
    ).toEqual({
      kind: "title_search",
      query:
        "PagedAttention: Efficient Memory Management for Large Language Model Serving",
    });

    expect(
      parsePaperIdentifierInput("  Attention   Is All You Need  "),
    ).toEqual({
      kind: "title_search",
      query: "Attention Is All You Need",
    });

    expect(parsePaperIdentifierInput("ai").kind).toBe("invalid");
    expect(parsePaperIdentifierInput("<b>ab</b>").kind).toBe("invalid");

    const longQuery = "A".repeat(350);
    const parsedLong = parsePaperIdentifierInput(longQuery);
    expect(parsedLong).toEqual({
      kind: "title_search",
      query: "A".repeat(300),
    });
  });
});

describe("markup stripping and metadata bounds sanitization", () => {
  it("strips JATS/HTML/XSS tags and decodes entities safely", () => {
    const dirty =
      "<jats:p><img onerror=alert(1)>Alpha &amp; Beta &lt;Gamma&gt; &#39;ok&#39;</jats:p><script>alert(1)</script>";
    expect(stripMarkupToPlainText(dirty)).toBe(
      "Alpha & Beta <Gamma> 'ok'",
    );

    const paragraphs = "<jats:p>First sentence.</jats:p><jats:p>Second sentence.</jats:p>";
    expect(stripMarkupToPlainText(paragraphs)).toBe(
      "First sentence. Second sentence.",
    );
  });

  it("enforces field length caps, authors <= 100 cap, year range, and safe canonicalUrl", () => {
    const manyAuthors = Array.from({ length: 120 }, (_, i) => ({
      name: `<b>Author ${i + 1}</b>`,
      orcid: `0000-0001-0000-${String(i).padStart(4, "0")}`,
    }));

    const normalized = normalizeCanonicalPaper({
      doi: "DOI:10.1000/Test",
      canonicalUrl: "javascript:alert(1)",
      title: `<i>${"T".repeat(600)}</i>`,
      authors: manyAuthors,
      abstract: "A".repeat(16_000),
      year: 1399,
      venue: "V".repeat(350),
      keywords: Array.from({ length: 40 }, (_, i) => `kw-${i}`),
      metadataSource: "crossref",
      metadataVerificationState: "provider_verified",
    });

    expect(normalized.doi).toBe("10.1000/test");
    expect(normalized.canonicalUrl).toBeNull();
    expect(normalized.title.length).toBe(MAX_TITLE_LENGTH);
    expect(normalized.authors).toHaveLength(MAX_AUTHORS_COUNT);
    expect(normalized.authors[0]?.name).toBe("Author 1");
    expect(normalized.abstract?.length).toBe(MAX_ABSTRACT_LENGTH);
    expect(normalized.year).toBeNull();
    expect(normalized.venue?.length).toBe(300);
    expect(normalized.keywords).toHaveLength(30);
    expect(buildAuthorsText(normalized.authors.slice(0, 2))).toBe(
      "Author 1, Author 2",
    );
    expect(formatAuthorsSummary(normalized.authors.slice(0, 3))).toBe(
      "Author 1, Author 2, Author 3",
    );
    expect(formatAuthorsSummary(normalized.authors)).toBe(
      "Author 1, Author 2, Author 3 et al.",
    );

    const partial = sanitizeMetadataBounds({ year: 2024, canonicalUrl: "https://example.org/p" });
    expect(partial).toEqual({ year: 2024, canonicalUrl: "https://example.org/p" });
  });
});

describe("provider adapters", () => {
  it("parses Crossref response with JATS stripping and polite User-Agent", async () => {
    process.env.METADATA_CONTACT_EMAIL = "ops@research.test";
    const fetchMock = vi.fn<FetchLike>(async (input, init) => {
      expect(String(input)).toBe(
        "https://api.crossref.org/works/10.1038%2Fnature12373",
      );
      const headers = init?.headers as Record<string, string>;
      expect(headers["User-Agent"]).toBe(
        "ResearchWorkspace/0.1 (mailto:ops@research.test)",
      );
      return jsonResponse({
        message: {
          DOI: "10.1038/Nature12373",
          URL: "https://doi.org/10.1038/nature12373",
          title: ["<jats:title>Deep <i>Learning</i></jats:title>"],
          author: [
            { given: "Ada", family: "Lovelace", ORCID: "https://orcid.org/0000-0001-0000-0001" },
          ],
          abstract: "<jats:p><img onerror=alert(1)>Summary text.</jats:p>",
          published: { "date-parts": [[2023, 5, 1]] },
          "container-title": ["Nature"],
          subject: ["Computer Science"],
        },
      });
    });

    const res = await fetchCrossrefByDoi("10.1038/nature12373", {
      fetchImpl: fetchMock,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.metadata.title).toBe("Deep Learning");
      expect(res.metadata.abstract).toBe("Summary text.");
      expect(res.metadata.year).toBe(2023);
      expect(res.metadata.venue).toBe("Nature");
      expect(res.metadata.authors[0]?.name).toBe("Ada Lovelace");
    }
  });

  it("reconstructs OpenAlex abstract_inverted_index within 15,000 chars", async () => {
    const longIndex: Record<string, number[]> = {};
    for (let i = 0; i < 4000; i += 1) {
      longIndex[`word${String(i).padStart(4, "0")}`] = [i];
    }
    const reconstructed = reconstructOpenAlexAbstract(longIndex);
    expect(reconstructed).not.toBeNull();
    expect(reconstructed!.length).toBeLessThanOrEqual(MAX_ABSTRACT_LENGTH);
    expect(reconstructed!.startsWith("word0000 word0001")).toBe(true);

    const fetchMock = vi.fn<FetchLike>(async (input) => {
      expect(String(input)).toBe(
        "https://api.openalex.org/works/https://doi.org/10.1000%2Foa?mailto=contact%40example.com",
      );
      return jsonResponse({
        id: "https://openalex.org/W123",
        doi: "https://doi.org/10.1000/oa",
        title: "OpenAlex Paper",
        publication_year: 2022,
        authorships: [{ author: { display_name: "Grace Hopper" } }],
        abstract_inverted_index: {
          world: [1],
          Hello: [0],
          "<b>paper</b>": [2],
        },
        primary_location: {
          landing_page_url: "https://journal.example.org/oa",
          source: { display_name: "JMLR" },
        },
      });
    });

    const res = await fetchOpenAlexByDoi("10.1000/oa", { fetchImpl: fetchMock });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.metadata.abstract).toBe("Hello world paper");
      expect(res.metadata.venue).toBe("JMLR");
      expect(res.metadata.providerRecordId).toBe("https://openalex.org/W123");
    }
  });

  it("parses arXiv Atom XML cleanly without DTD entity execution and enforces spacing", async () => {
    const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE feed [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2301.07041v1</id>
    <published>2023-01-17T18:00:00Z</published>
    <title>Attention Is
      All You Need</title>
    <summary>&lt;b&gt;Abstract&lt;/b&gt; &amp; &xxe; details.</summary>
    <author><name>Ashish Vaswani</name></author>
    <author><name>Noam Shazeer</name></author>
    <arxiv:doi>10.48550/arXiv.2301.07041</arxiv:doi>
    <arxiv:journal_ref>NeurIPS 2017</arxiv:journal_ref>
    <link href="http://arxiv.org/abs/2301.07041v1" rel="alternate" type="text/html"/>
    <link title="pdf" href="http://arxiv.org/pdf/2301.07041v1" rel="related" type="application/pdf"/>
    <category term="cs.CL" scheme="http://arxiv.org/schemas/atom"/>
  </entry>
</feed>`;

    const sleepCalls: number[] = [];
    let currentMs = 10_000;

    const fetchMock = vi.fn<FetchLike>(async (input) => {
      expect(String(input)).toBe(
        "https://export.arxiv.org/api/query?id_list=2301.07041",
      );
      return xmlResponse(atomXml);
    });

    const first = await fetchArxivById("2301.07041", {
      fetchImpl: fetchMock,
      minIntervalMs: 3000,
      now: () => currentMs,
      sleep: async (ms) => {
        sleepCalls.push(ms);
        currentMs += ms;
      },
    });

    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.metadata.title).toBe("Attention Is All You Need");
      expect(first.metadata.authors.map((a) => a.name)).toEqual([
        "Ashish Vaswani",
        "Noam Shazeer",
      ]);
      expect(first.metadata.arxivId).toBe("2301.07041");
      expect(first.metadata.providerRecordId).toBe("2301.07041v1");
      expect(first.metadata.doi).toBe("10.48550/arxiv.2301.07041");
      expect(first.metadata.canonicalUrl).toBe(
        "https://arxiv.org/abs/2301.07041v1",
      );
      expect(first.metadata.keywords).toEqual(["cs.CL"]);
      expect(first.metadata.abstract).not.toContain("/etc/passwd");
    }

    currentMs += 1000; // only 1s elapsed since first call
    await fetchArxivById("2301.07041", {
      fetchImpl: fetchMock,
      minIntervalMs: 3000,
      now: () => currentMs,
      sleep: async (ms) => {
        sleepCalls.push(ms);
        currentMs += ms;
      },
    });
    expect(sleepCalls).toEqual([2000]);
  });

  it("sends x-api-key to Semantic Scholar only when configured", async () => {
    const fetchWithoutKey = vi.fn<FetchLike>(async (_input, init) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers["x-api-key"]).toBeUndefined();
      return jsonResponse({
        paperId: "s2-123",
        title: "S2 Paper",
        authors: [{ name: "Alan Turing" }],
        year: 1950,
        venue: "Mind",
        abstract: "Can machines think?",
        externalIds: { DOI: "10.1093/mind/LIX.236.433" },
        url: "https://www.semanticscholar.org/paper/s2-123",
      });
    });

    const res1 = await fetchSemanticScholarByIdentifier(
      { kind: "doi", doi: "10.1093/mind/LIX.236.433" },
      { fetchImpl: fetchWithoutKey },
    );
    expect(res1.ok).toBe(true);

    process.env.SEMANTIC_SCHOLAR_API_KEY = "secret-s2-key";
    const fetchWithKey = vi.fn<FetchLike>(async (_input, init) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers["x-api-key"]).toBe("secret-s2-key");
      return jsonResponse({
        paperId: "s2-123",
        title: "S2 Paper",
        authors: [{ name: "Alan Turing" }],
      });
    });

    const res2 = await fetchSemanticScholarByIdentifier(
      { kind: "doi", doi: "10.1093/mind/LIX.236.433" },
      { fetchImpl: fetchWithKey },
    );
    expect(res2.ok).toBe(true);
  });

  it("searches OpenAlex, Semantic Scholar, and Crossref by title with clamped limit, XSS stripping, and no OA PDF inference", async () => {
    const oaFetch = vi.fn<FetchLike>(async (input, init) => {
      expect(String(input)).toBe(
        "https://api.openalex.org/works?search=PagedAttention%3A%20Efficient%20Memory&per-page=5&mailto=contact%40example.com",
      );
      const headers = init?.headers as Record<string, string>;
      expect(headers["User-Agent"]).toContain("ResearchWorkspace/0.1");
      return jsonResponse({
        results: [
          {
            id: "https://openalex.org/W1",
            doi: "https://doi.org/10.1145/3600006.3613165",
            title: "<b>PagedAttention</b>: Efficient Memory",
            publication_year: 2023,
            authorships: [{ author: { display_name: "Woosuk Kwon" } }],
            primary_location: {
              landing_page_url: "https://dl.acm.org/doi/10.1145/3600006.3613165",
              pdf_url: "https://evil.example/untrusted.pdf",
              source: { display_name: "SOSP" },
            },
          },
        ],
      });
    });

    const oaRes = await searchOpenAlexByTitle(
      "PagedAttention: Efficient Memory",
      { fetchImpl: oaFetch, limit: 25 },
    );
    expect(oaRes.ok).toBe(true);
    if (oaRes.ok) {
      expect(oaRes.candidates).toHaveLength(1);
      expect(oaRes.candidates[0]?.title).toBe("PagedAttention: Efficient Memory");
      expect(oaRes.candidates[0]?.canonicalUrl).toBe(
        "https://dl.acm.org/doi/10.1145/3600006.3613165",
      );
      expect(oaRes.candidates[0]?.doi).toBe("10.1145/3600006.3613165");
    }

    const s2Fetch = vi.fn<FetchLike>(async (input) => {
      expect(String(input)).toBe(
        "https://api.semanticscholar.org/graph/v1/paper/search?query=Attention&limit=3&fields=paperId,title,authors,year,venue,abstract,externalIds,url",
      );
      return jsonResponse({
        total: 1,
        data: [
          {
            paperId: "s2-attn",
            title: "<script>alert(1)</script>Attention Is All You Need",
            authors: [{ name: "Ashish Vaswani" }],
            year: 2017,
            venue: "NeurIPS",
            externalIds: { ArXiv: "1706.03762" },
            openAccessPdf: { url: "https://should-never-be-used.pdf" },
            url: "https://www.semanticscholar.org/paper/s2-attn",
          },
        ],
      });
    });

    const s2Res = await searchSemanticScholarByTitle("Attention", {
      fetchImpl: s2Fetch,
      limit: 3,
    });
    expect(s2Res.ok).toBe(true);
    if (s2Res.ok) {
      expect(s2Res.candidates).toHaveLength(1);
      expect(s2Res.candidates[0]?.title).toBe("Attention Is All You Need");
      expect(s2Res.candidates[0]?.arxivId).toBe("1706.03762");
      expect(s2Res.candidates[0]?.canonicalUrl).toBe(
        "https://www.semanticscholar.org/paper/s2-attn",
      );
    }

    const crFetch = vi.fn<FetchLike>(async (input) => {
      expect(String(input)).toBe(
        "https://api.crossref.org/works?query.bibliographic=Raft%20Consensus&rows=2",
      );
      return jsonResponse({
        message: {
          items: [
            {
              DOI: "10.5555/raft",
              title: ["<jats:title>In Search of an Understandable Consensus Algorithm</jats:title>"],
              author: [{ given: "Diego", family: "Ongaro" }],
              published: { "date-parts": [[2014]] },
              "container-title": ["USENIX ATC"],
            },
          ],
        },
      });
    });

    const crRes = await searchCrossrefByTitle("Raft Consensus", {
      fetchImpl: crFetch,
      limit: 2,
    });
    expect(crRes.ok).toBe(true);
    if (crRes.ok) {
      expect(crRes.candidates).toHaveLength(1);
      expect(crRes.candidates[0]?.title).toBe(
        "In Search of an Understandable Consensus Algorithm",
      );
      expect(crRes.candidates[0]?.doi).toBe("10.5555/raft");
      expect(crRes.candidates[0]?.canonicalUrl).toBe(
        "https://doi.org/10.5555%2Fraft",
      );
    }
  });
});

describe("resolvePaperMetadata cache-first orchestration", () => {
  it("returns cached result on fresh DB hit with zero outbound fetch calls", async () => {
    const nowMs = Date.UTC(2026, 11, 5, 12, 0, 0);
    const freshFetchedAt = new Date(
      nowMs - (DOI_CACHE_TTL_MS - 60_000),
    ).toISOString();

    const { store } = createInMemoryCacheStore({
      papers: [
        {
          id: "paper-uuid-1",
          externalFetchedAt: freshFetchedAt,
          metadata: normalizeCanonicalPaper({
            doi: "10.1038/nature12373",
            title: "Cached Paper",
            authors: [{ name: "Cached Author" }],
            metadataSource: "crossref",
            metadataVerificationState: "provider_verified",
          }),
        },
      ],
    });

    const fetchMock = vi.fn<FetchLike>();
    const res = await resolvePaperMetadata("https://doi.org/10.1038/Nature12373", {
      cacheStore: store,
      fetchImpl: fetchMock,
      now: () => nowMs,
    });

    expect(res.status).toBe("resolved");
    expect(res.cached).toBe(true);
    expect(res.paperId).toBe("paper-uuid-1");
    expect(res.metadata.title).toBe("Cached Paper");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns fallback_manual on unexpired negative cache hit with zero outbound fetch calls", async () => {
    const nowMs = Date.UTC(2026, 11, 5, 12, 0, 0);
    const { store } = createInMemoryCacheStore({
      lookupEntries: [
        {
          lookupKey: "doi:10.1000/missing",
          status: "not_found",
          paperId: null,
          expiresAt: new Date(nowMs + 5 * 60 * 1000).toISOString(),
        },
      ],
    });

    const fetchMock = vi.fn<FetchLike>();
    const res = await resolvePaperMetadata("10.1000/missing", {
      cacheStore: store,
      fetchImpl: fetchMock,
      now: () => nowMs,
    });

    expect(res).toEqual({
      status: "fallback_manual",
      cached: true,
      metadata: {
        doi: "10.1000/missing",
        metadataSource: "manual",
        metadataVerificationState: "manual_unverified",
      },
      warnings: ["NEGATIVE_CACHE_NOT_FOUND"],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("enriches Crossref missing abstract via OpenAlex and persists positive cache", async () => {
    const nowMs = Date.UTC(2026, 11, 5, 12, 0, 0);
    const { store, upsertPaperCalls, upsertCacheCalls } =
      createInMemoryCacheStore();

    const fetchMock = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      if (url.startsWith("https://api.crossref.org/works/")) {
        return jsonResponse({
          message: {
            DOI: "10.1000/enrich",
            title: ["Crossref Title"],
            author: [{ given: "Jane", family: "Doe" }],
            published: { "date-parts": [[2024]] },
            "container-title": ["Nature"],
          },
        });
      }
      if (url.startsWith("https://api.openalex.org/works/")) {
        return jsonResponse({
          id: "https://openalex.org/W999",
          title: "Crossref Title",
          abstract_inverted_index: {
            Enriched: [0],
            abstract: [1],
            "text.": [2],
          },
        });
      }
      return jsonResponse({}, 404);
    });

    const res = await resolvePaperMetadata("10.1000/enrich", {
      cacheStore: store,
      fetchImpl: fetchMock,
      now: () => nowMs,
    });

    expect(res.status).toBe("resolved");
    expect(res.cached).toBe(false);
    expect(res.paperId).toBe("paper-1");
    expect(res.metadata.metadataSource).toBe("crossref");
    expect(res.metadata.abstract).toBe("Enriched abstract text.");
    expect(upsertPaperCalls).toHaveLength(1);
    expect(upsertCacheCalls).toHaveLength(1);
    expect(upsertCacheCalls[0]).toMatchObject({
      lookupKey: "doi:10.1000/enrich",
      status: "hit",
      paperId: "paper-1",
    });
  });

  it("refreshes stale arXiv cache (> 7 days) and supports OpenAlex DOI enrichment", async () => {
    const nowMs = Date.UTC(2026, 11, 5, 12, 0, 0);
    const staleFetchedAt = new Date(
      nowMs - (ARXIV_CACHE_TTL_MS + 1000),
    ).toISOString();

    const { store } = createInMemoryCacheStore({
      papers: [
        {
          id: "paper-arxiv-old",
          externalFetchedAt: staleFetchedAt,
          metadata: normalizeCanonicalPaper({
            arxivId: "2401.00001",
            title: "Old Preprint Title",
            authors: [{ name: "Author A" }],
            metadataSource: "arxiv",
            metadataVerificationState: "provider_verified",
          }),
        },
      ],
    });

    const fetchMock = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      if (url.startsWith("https://export.arxiv.org/api/query")) {
        return xmlResponse(`<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
          <entry>
            <id>https://arxiv.org/abs/2401.00001v2</id>
            <published>2024-01-05T00:00:00Z</published>
            <title>Updated Preprint Title</title>
            <summary>Preprint abstract.</summary>
            <author><name>Author A</name></author>
            <arxiv:doi>10.1000/published</arxiv:doi>
          </entry>
        </feed>`);
      }
      if (url.startsWith("https://api.openalex.org/works/")) {
        return jsonResponse({
          id: "https://openalex.org/W2401",
          title: "Updated Preprint Title",
          primary_location: { source: { display_name: "ICML" } },
        });
      }
      return jsonResponse({}, 404);
    });

    const res = await resolvePaperMetadata("2401.00001", {
      cacheStore: store,
      fetchImpl: fetchMock,
      arxivMinIntervalMs: 0,
      now: () => nowMs,
    });

    expect(res.status).toBe("resolved");
    expect(res.cached).toBe(false);
    expect(res.paperId).toBe("paper-arxiv-old");
    expect(res.metadata.title).toBe("Updated Preprint Title");
    expect(res.metadata.venue).toBe("ICML");
  });

  it("falls back gracefully to manual entry and writes 15-min negative cache on 429/timeout", async () => {
    const nowMs = Date.UTC(2026, 11, 5, 12, 0, 0);
    const { store, upsertCacheCalls } = createInMemoryCacheStore();

    const fetchMock = vi.fn<FetchLike>(async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://api.crossref.org/")) {
        return jsonResponse({}, 429);
      }
      if (url.startsWith("https://api.openalex.org/")) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("The operation timed out", "TimeoutError"));
          });
        });
      }
      return jsonResponse({}, 429);
    });

    const res = await resolvePaperMetadata("10.1000/flaky", {
      cacheStore: store,
      fetchImpl: fetchMock,
      providerTimeoutMs: 50,
      totalBudgetMs: 1000,
      now: () => nowMs,
    });

    expect(res.status).toBe("fallback_manual");
    expect(res.cached).toBe(false);
    expect(res.metadata).toEqual({
      doi: "10.1000/flaky",
      metadataSource: "manual",
      metadataVerificationState: "manual_unverified",
    });
    expect(res.warnings).toEqual([
      "CROSSREF_RATE_LIMITED",
      "OPENALEX_TIMEOUT",
      "SEMANTIC_SCHOLAR_RATE_LIMITED",
    ]);

    expect(upsertCacheCalls).toHaveLength(1);
    expect(upsertCacheCalls[0]?.lookupKey).toBe("doi:10.1000/flaky");
    expect(upsertCacheCalls[0]?.status).toBe("error");
    expect(upsertCacheCalls[0]?.expiresAt.getTime()).toBe(
      nowMs + NEGATIVE_CACHE_TTL_MS,
    );
  });

  it("resolves title_search via OpenAlex, deduplicates <= 5 candidates, and never writes candidates to DB", async () => {
    const { store, upsertPaperCalls } = createInMemoryCacheStore();
    const fetchMock = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      expect(url.startsWith("https://api.openalex.org/works?search=")).toBe(
        true,
      );
      return jsonResponse({
        results: [
          {
            id: "https://openalex.org/W1",
            doi: "https://doi.org/10.1000/dup",
            title: "Paper One",
            publication_year: 2024,
            authorships: [{ author: { display_name: "Alice" } }],
          },
          {
            id: "https://openalex.org/W1-dup",
            doi: "https://doi.org/10.1000/DUP",
            title: "Paper One Duplicate",
            publication_year: 2024,
            authorships: [{ author: { display_name: "Alice" } }],
          },
          {
            id: "https://openalex.org/W2",
            title: "Paper Two",
            publication_year: 2023,
            authorships: [{ author: { display_name: "Bob" } }],
          },
          {
            id: "https://openalex.org/W3",
            title: "Paper Three",
            publication_year: 2022,
            authorships: [],
          },
        ],
      });
    });

    const res = await resolvePaperMetadata("Paper Search Query", {
      cacheStore: store,
      fetchImpl: fetchMock,
    });

    expect(res.status).toBe("candidates");
    expect(res.cached).toBe(false);
    expect(res.paperId).toBeUndefined();
    expect(res.metadata).toEqual({ title: "Paper Search Query" });
    expect(res.candidates).toHaveLength(3);
    expect(res.warnings).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(upsertPaperCalls).toHaveLength(0);
  });

  it("falls back OpenAlex -> Semantic Scholar -> Crossref on title_search failures/empty results", async () => {
    const fetchMock = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      if (url.startsWith("https://api.openalex.org/")) {
        return jsonResponse({}, 429);
      }
      if (url.startsWith("https://api.semanticscholar.org/")) {
        return jsonResponse({ total: 0, data: [] });
      }
      if (url.startsWith("https://api.crossref.org/")) {
        return jsonResponse({
          message: {
            items: [
              {
                DOI: "10.1000/crossref-hit",
                title: ["Fallback Crossref Paper"],
                author: [{ given: "Carol", family: "Smith" }],
                published: { "date-parts": [[2025]] },
              },
            ],
          },
        });
      }
      return jsonResponse({}, 404);
    });

    const res = await resolvePaperMetadata("Fallback Query: Colon Test", {
      fetchImpl: fetchMock,
    });

    expect(res.status).toBe("candidates");
    expect(res.candidates).toHaveLength(1);
    expect(res.candidates?.[0]?.metadata.title).toBe("Fallback Crossref Paper");
    expect(res.candidates?.[0]?.metadata.metadataSource).toBe("crossref");
    expect(res.warnings).toEqual(["OPENALEX_RATE_LIMITED"]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("returns fallback_manual with query title when all title_search providers fail or return 0 results", async () => {
    const fetchAllEmpty = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      if (url.startsWith("https://api.openalex.org/")) {
        return jsonResponse({ results: [] });
      }
      if (url.startsWith("https://api.semanticscholar.org/")) {
        return jsonResponse({ total: 0, data: [] });
      }
      return jsonResponse({ message: { items: [] } });
    });

    const emptyRes = await resolvePaperMetadata("Unindexed Obscure Paper", {
      fetchImpl: fetchAllEmpty,
    });
    expect(emptyRes).toEqual({
      status: "fallback_manual",
      cached: false,
      metadata: {
        title: "Unindexed Obscure Paper",
        metadataSource: "manual",
        metadataVerificationState: "manual_unverified",
      },
      warnings: ["NO_SEARCH_RESULTS"],
    });

    const fetchAllTimeout = vi.fn<FetchLike>(async (_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Timed out", "TimeoutError"));
        });
      });
    });

    const timeoutRes = await resolvePaperMetadata("Timed Out Paper", {
      fetchImpl: fetchAllTimeout,
      providerTimeoutMs: 25,
      totalBudgetMs: 120,
    });
    expect(timeoutRes.status).toBe("fallback_manual");
    expect(timeoutRes.metadata).toEqual({
      title: "Timed Out Paper",
      metadataSource: "manual",
      metadataVerificationState: "manual_unverified",
    });
    expect(timeoutRes.warnings.length).toBeGreaterThan(0);
  });
});
