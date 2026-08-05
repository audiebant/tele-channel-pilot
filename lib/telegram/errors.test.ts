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

  it("maps message too long to length error", () => {
    expect(
      mapTelegramError({ error_code: 400, description: "Bad Request: message is too long" }).kind,
    ).toBe("length");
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
