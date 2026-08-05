import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { verifyTelegramAuth } from "./telegram-verify";

const BOT_TOKEN = "123456:ABC-DEF_test_token";

// Build a hash exactly as Telegram does, so we can assert our verifier accepts it.
function sign(fields: Record<string, string>): string {
  const { hash: _omit, ...rest } = fields;
  void _omit;
  const dataCheckString = Object.keys(rest).sort().map((k) => `${k}=${rest[k]}`).join("\n");
  const secret = createHmac("sha256", BOT_TOKEN).update("").digest();
  return createHmac("sha256", secret).update(dataCheckString).digest("hex");
}

const base = (auth_date: number) => ({
  id: "111222333",
  first_name: "Alice",
  username: "alice",
  auth_date: String(auth_date),
});

describe("verifyTelegramAuth", () => {
  it("accepts a correctly signed payload", () => {
    const now = Math.floor(Date.now() / 1000);
    const f = base(now);
    const r = verifyTelegramAuth({ ...f, hash: sign(f) }, BOT_TOKEN);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.userId).toBe(111222333n);
  });

  it("rejects an expired auth_date", () => {
    const old = Math.floor(Date.now() / 1000) - 7200; // 2h ago (> 1h default)
    const f = base(old);
    const r = verifyTelegramAuth({ ...f, hash: sign(f) }, BOT_TOKEN);
    expect(r.ok).toBe(false);
  });

  it("rejects a tampered hash", () => {
    const now = Math.floor(Date.now() / 1000);
    const f = base(now);
    const r = verifyTelegramAuth({ ...f, hash: "deadbeef".repeat(8) }, BOT_TOKEN);
    expect(r.ok).toBe(false);
  });

  it("rejects a hash signed with the wrong token", () => {
    const now = Math.floor(Date.now() / 1000);
    const f = base(now);
    const r = verifyTelegramAuth({ ...f, hash: sign(f) }, "999:WRONG_TOKEN");
    expect(r.ok).toBe(false);
  });

  it("rejects missing hash", () => {
    const now = Math.floor(Date.now() / 1000);
    const r = verifyTelegramAuth(base(now), BOT_TOKEN);
    expect(r.ok).toBe(false);
  });
});
