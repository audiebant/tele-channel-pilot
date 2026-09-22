import { describe, it, expect } from "vitest";
import { parseImageResponse, extForMime } from "./image-provider";

describe("parseImageResponse — provider response shapes", () => {
  it("recognizes the url shape (GLM CogView/glm-image)", () => {
    const r = parseImageResponse({ created: 1, data: [{ url: "https://cdn.example/x.png" }] });
    expect(r).toEqual({ kind: "url", url: "https://cdn.example/x.png" });
  });

  it("recognizes the b64_json shape (OpenAI-style)", () => {
    const r = parseImageResponse({ data: [{ b64_json: "aGVsbG8=" }] });
    expect(r).toEqual({ kind: "b64", base64: "aGVsbG8=" });
  });

  it("surfaces provider error bodies with code + message", () => {
    const r = parseImageResponse({ error: { code: "1211", message: "prompt 含敏感词" } });
    expect(r).toEqual({ kind: "error", code: "1211", message: "prompt 含敏感词" });
  });

  it("rejects empty data arrays", () => {
    expect(parseImageResponse({ data: [] }).kind).toBe("error");
    expect(parseImageResponse({}).kind).toBe("error");
  });
});

describe("extForMime — storage key extension", () => {
  it("maps common image mime types", () => {
    expect(extForMime("image/png")).toBe("png");
    expect(extForMime("image/jpeg")).toBe("jpg");
    expect(extForMime("image/webp")).toBe("webp");
    expect(extForMime("application/octet-stream")).toBe("bin");
  });
});
