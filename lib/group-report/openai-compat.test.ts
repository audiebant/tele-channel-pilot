import { describe, it, expect, vi, afterEach } from "vitest";
import { isTransientProviderError, joinUrl, postJson, ProviderHttpError } from "./openai-compat";

afterEach(() => vi.unstubAllGlobals());

describe("joinUrl — base/path joining", () => {
  it("joins with and without trailing slash on the base", () => {
    expect(joinUrl("https://open.bigmodel.cn/api/paas/v4", "/chat/completions")).toBe(
      "https://open.bigmodel.cn/api/paas/v4/chat/completions",
    );
    expect(joinUrl("https://open.bigmodel.cn/api/paas/v4/", "/chat/completions")).toBe(
      "https://open.bigmodel.cn/api/paas/v4/chat/completions",
    );
    expect(joinUrl("https://x.example//", "/y")).toBe("https://x.example/y");
  });
});

describe("isTransientProviderError — what a second attempt can fix", () => {
  it("network / timeout (status 0) and 5xx are transient; 4xx and other errors are not", () => {
    expect(isTransientProviderError(new ProviderHttpError("NETWORK", "fetch failed", 0))).toBe(true);
    expect(isTransientProviderError(new ProviderHttpError("HTTP_503", "upstream", 503))).toBe(true);
    expect(isTransientProviderError(new ProviderHttpError("HTTP_429", "slow down", 429))).toBe(false);
    expect(isTransientProviderError(new ProviderHttpError("HTTP_401", "bad key", 401))).toBe(false);
    expect(isTransientProviderError(new Error("boom"))).toBe(false);
  });
});

describe("postJson — the HTTP seam", () => {
  it("a failed fetch is a status-0 ProviderHttpError (network/timeout)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    await expect(postJson("https://x.example/a", "k", {}, 100)).rejects.toMatchObject({ status: 0, code: "NETWORK" });
  });

  it("a 5xx carries its status and the provider's error body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: "SERVER_BUSY", message: "try later" } }), { status: 503 }),
      ),
    );
    const err = await postJson("https://x.example/a", "k", {}, 100).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderHttpError);
    expect(err).toMatchObject({ status: 503, code: "SERVER_BUSY", message: "try later" });
    expect(isTransientProviderError(err)).toBe(true);
  });

  it("a 2xx body is parsed as JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: 1 }), { status: 200 })));
    expect(await postJson<{ ok: number }>("https://x.example/a", "k", {}, 100)).toEqual({ ok: 1 });
  });
});
