import { describe, it, expect } from "vitest";
import { mapTelegramError, mapNetworkError } from "./errors";

describe("mapTelegramError", () => {
  it("maps 401 / unauthorized to token error", () => {
    expect(mapTelegramError({ error_code: 401, description: "Unauthorized" }).kind).toBe("token");
  });

  it("maps 403 forbidden to channel error", () => {
    expect(mapTelegramError({ error_code: 403, description: "Forbidden: bot was blocked" }).kind).toBe("channel");
  });

  it("maps 400 chat not found to channel error", () => {
    expect(mapTelegramError({ error_code: 400, description: "Bad Request: chat not found" }).kind).toBe("channel");
  });

  it("maps every too-long wording to the length error", () => {
    for (const description of [
      "Bad Request: message is too long",
      "Bad Request: caption is too long",
      "Bad Request: MESSAGE_TOO_LONG",
      "Bad Request: MEDIA_CAPTION_TOO_LONG",
    ]) {
      expect(mapTelegramError({ error_code: 400, description }).kind).toBe("length");
    }
  });

  it("maps 429 to rate error and exposes retry_after", () => {
    const r = mapTelegramError({ error_code: 429, description: "Too Many Requests", parameters: { retry_after: 12 } });
    expect(r.kind).toBe("rate");
    expect(r.retryAfter).toBe(12);
    expect(r.message).toContain("12");
  });

  it("falls back to unknown with raw description", () => {
    const r = mapTelegramError({ error_code: 500, description: "internal" });
    expect(r.kind).toBe("unknown");
    expect(r.message).toContain("500");
  });
});

describe("mapNetworkError", () => {
  it("returns a network kind", () => {
    expect(mapNetworkError().kind).toBe("network");
  });
});
