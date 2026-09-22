import { describe, it, expect } from "vitest";
import { mintMediaKey } from "./mint-key";

const KEY_RE = /^media\/[0-9a-z]+-[0-9a-f]{8}\.([a-z0-9]+)$/;

describe("mintMediaKey — object key minting", () => {
  it("mints keys under media/ with timestamp-entropy-ext shape", () => {
    expect(mintMediaKey("png")).toMatch(KEY_RE);
    expect(mintMediaKey("png").endsWith(".png")).toBe(true);
  });

  it("defaults the extension to bin", () => {
    expect(mintMediaKey().endsWith(".bin")).toBe(true);
  });

  it("never mints the same key twice", () => {
    const seen = new Set(Array.from({ length: 500 }, () => mintMediaKey("jpg")));
    expect(seen.size).toBe(500);
  });
});
