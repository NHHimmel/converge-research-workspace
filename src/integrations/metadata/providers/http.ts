import type {
  FetchLike,
  MetadataProviderName,
  ProviderLookupResult,
  ProviderRequestOptions,
} from "../types";

export const DEFAULT_PROVIDER_TIMEOUT_MS = 3500;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB hard cap

export function resolveContactEmail(explicitEmail?: string): string {
  const fromArg = explicitEmail?.trim();
  if (fromArg) {
    return fromArg;
  }
  const fromEnv = process.env.METADATA_CONTACT_EMAIL?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  return "contact@example.com";
}

export function buildPoliteUserAgent(contactEmail?: string): string {
  return `ResearchWorkspace/0.1 (mailto:${resolveContactEmail(contactEmail)})`;
}

function createCombinedSignal(
  timeoutMs: number,
  parentSignal?: AbortSignal,
): { signal: AbortSignal; timeoutSignal: AbortSignal; cleanup: () => void } {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);

  if (!parentSignal) {
    return {
      signal: timeoutSignal,
      timeoutSignal,
      cleanup: () => {},
    };
  }

  if (typeof AbortSignal.any === "function") {
    return {
      signal: AbortSignal.any([timeoutSignal, parentSignal]),
      timeoutSignal,
      cleanup: () => {},
    };
  }

  const controller = new AbortController();
  const onTimeoutAbort = () => controller.abort(timeoutSignal.reason);
  const onParentAbort = () => controller.abort(parentSignal.reason);

  if (timeoutSignal.aborted) {
    controller.abort(timeoutSignal.reason);
  } else if (parentSignal.aborted) {
    controller.abort(parentSignal.reason);
  } else {
    timeoutSignal.addEventListener("abort", onTimeoutAbort, { once: true });
    parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }

  return {
    signal: controller.signal,
    timeoutSignal,
    cleanup: () => {
      timeoutSignal.removeEventListener("abort", onTimeoutAbort);
      parentSignal.removeEventListener("abort", onParentAbort);
    },
  };
}

export function providerFailure(
  provider: MetadataProviderName,
  reason: Extract<ProviderLookupResult, { ok: false }>["reason"],
  message: string,
  status?: number,
): Extract<ProviderLookupResult, { ok: false }> {
  return {
    ok: false,
    provider,
    reason,
    ...(status !== undefined ? { status } : {}),
    message,
  };
}

export async function fetchProviderText(
  provider: MetadataProviderName,
  url: string,
  headers: Record<string, string>,
  options: ProviderRequestOptions = {},
): Promise<
  | { ok: true; text: string }
  | Extract<ProviderLookupResult, { ok: false }>
> {
  const fetchImpl: FetchLike = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs =
    typeof options.timeoutMs === "number" &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs > 0
      ? Math.min(options.timeoutMs, DEFAULT_PROVIDER_TIMEOUT_MS)
      : DEFAULT_PROVIDER_TIMEOUT_MS;

  const { signal, timeoutSignal, cleanup } = createCombinedSignal(
    timeoutMs,
    options.signal,
  );

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers,
      signal,
    });

    if (response.status === 404) {
      return providerFailure(
        provider,
        "not_found",
        `${provider} returned 404 Not Found`,
        404,
      );
    }

    if (response.status === 429) {
      return providerFailure(
        provider,
        "rate_limited",
        `${provider} returned 429 Too Many Requests`,
        429,
      );
    }

    if (!response.ok) {
      return providerFailure(
        provider,
        "upstream_error",
        `${provider} returned HTTP ${response.status}`,
        response.status,
      );
    }

    const bodyText = await response.text();
    if (bodyText.length > MAX_RESPONSE_BYTES) {
      return providerFailure(
        provider,
        "invalid_response",
        `${provider} response exceeded maximum allowed size`,
      );
    }

    return { ok: true, text: bodyText };
  } catch (error) {
    if (
      timeoutSignal.aborted ||
      options.signal?.aborted ||
      (error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError"))
    ) {
      return providerFailure(
        provider,
        "timeout",
        `${provider} request timed out or was aborted`,
      );
    }

    return providerFailure(
      provider,
      "upstream_error",
      error instanceof Error ? error.message : `${provider} request failed`,
    );
  } finally {
    cleanup();
  }
}

export async function fetchProviderJson<T = unknown>(
  provider: MetadataProviderName,
  url: string,
  headers: Record<string, string>,
  options: ProviderRequestOptions = {},
): Promise<
  | { ok: true; data: T }
  | Extract<ProviderLookupResult, { ok: false }>
> {
  const res = await fetchProviderText(provider, url, headers, options);
  if (!res.ok) {
    return res;
  }

  try {
    const parsed = JSON.parse(res.text) as T;
    return { ok: true, data: parsed };
  } catch {
    return providerFailure(
      provider,
      "invalid_response",
      `${provider} returned invalid JSON`,
    );
  }
}
