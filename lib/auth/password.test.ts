import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword, normalizeUsername } from "./password";

// Tiny cost params for test speed; the format keeps them in the string so
// verification is param-agnostic (the thing case 5 proves).
const FAST = { N: 1024, r: 8, p: 1 };

describe("password — hash/verify roundtrip", () => {
  it("verifies the password it hashed", async () => {
    const stored = await hashPassword("correct horse battery", FAST);
    expect(await verifyPassword("correct horse battery", stored)).toBe(true);
  });

  it("rejects a wrong password", async () => {
    const stored = await hashPassword("correct horse battery", FAST);
    expect(await verifyPassword("correct horse battery!", stored)).toBe(false);
  });

  it("salts randomly: two hashes differ, both verify", async () => {
    const a = await hashPassword("same password", FAST);
    const b = await hashPassword("same password", FAST);
    expect(a).not.toBe(b);
    expect(await verifyPassword("same password", a)).toBe(true);
    expect(await verifyPassword("same password", b)).toBe(true);
  });

  it("verifies a hash whose params were overridden at creation time", async () => {
    const stored = await hashPassword("pw", { N: 2048, r: 8, p: 1 });
    expect(await verifyPassword("pw", stored)).toBe(true);
  });

  it("never throws on malformed stored strings — always false", async () => {
    for (const bad of [
      "",
      "plain",
      "scrypt",
      "scrypt$1024$8$1",
      "scrypt$1024$8$1$onlyonesegment",
      "scrypt$NaN$8$1$AAAA$BBBB",
      "scrypt$0$8$1$AAAA$BBBB",
      "scrypt$1024$8$1$$BBBB", // empty salt
      "scrypt$1024$8$1$AAAA$", // empty hash
    ]) {
      expect(await verifyPassword("pw", bad)).toBe(false);
    }
  });
});

describe("normalizeUsername", () => {
  it("trims and lowercases", () => {
    expect(normalizeUsername("  Alice_01 ")).toBe("alice_01");
  });
});
