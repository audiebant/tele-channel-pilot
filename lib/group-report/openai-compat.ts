// Generic OpenAI-compatible HTTP seam (chat completions + image generations).
// IO only, zero business logic — provider specifics (GLM or any other vendor)
// arrive via env and must not leak beyond the common protocol.

export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}${path}`;
}

export class ProviderHttpError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/**
 * The failures a second attempt can fix: the request never completed (network,
 * timeout — status 0) or the provider owned the failure (5xx). A 4xx is the
 * caller's problem (key, request) and repeats.
 */
export function isTransientProviderError(e: unknown): boolean {
  return e instanceof ProviderHttpError && (e.status === 0 || e.status >= 500);
}

export async function postJson<T>(
  url: string,
  apiKey: string,
  body: unknown,
  timeoutMs: number,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new ProviderHttpError(
      "NETWORK",
      e instanceof Error ? e.message : String(e),
      0,
    );
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let code = `HTTP_${res.status}`;
    let message = text.slice(0, 500) || `HTTP ${res.status}`;
    try {
      const j = JSON.parse(text) as { error?: { code?: unknown; message?: unknown } };
      if (j.error?.code !== undefined) code = String(j.error.code);
      if (j.error?.message !== undefined) message = String(j.error.message);
    } catch {
      // non-JSON error body — keep the raw text
    }
    throw new ProviderHttpError(code, message, res.status);
  }
  return (await res.json()) as T;
}
