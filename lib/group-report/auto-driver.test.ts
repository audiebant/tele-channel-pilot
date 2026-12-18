import { describe, it, expect } from "vitest";
import { dailyPeriod, isDueAt } from "./auto-driver";

// Fixed instants read on a named clock: the server's zone never enters (production runs UTC).
const TZ = "Asia/Shanghai";
const utc = (iso: string) => new Date(iso);

describe("dailyPeriod — yesterday 00:00 → today 00:00 on the business clock", () => {
  it("flips at Beijing midnight", () => {
    // 2026-09-22 18:45 Beijing = 10:45 UTC
    const { start, end } = dailyPeriod(utc("2026-09-22T10:45:00Z"), TZ);
    expect(start.toISOString()).toBe("2026-09-20T16:00:00.000Z"); // Sep 21 00:00 +08
    expect(end.toISOString()).toBe("2026-09-21T16:00:00.000Z"); // Sep 22 00:00 +08
    expect(end.getTime() - start.getTime()).toBe(24 * 3600 * 1000);
  });

  it("handles month boundaries", () => {
    // 2026-09-01 08:00 Beijing = 00:00 UTC
    const { start, end } = dailyPeriod(utc("2026-09-01T00:00:00Z"), TZ);
    expect(start.toISOString()).toBe("2026-08-30T16:00:00.000Z"); // Aug 31 00:00 +08
    expect(end.toISOString()).toBe("2026-08-31T16:00:00.000Z"); // Sep 1 00:00 +08
  });
});

describe("isDueAt — time-of-day gate on the business clock, with catch-up", () => {
  const at = (h: number, m: number) => new Date(Date.UTC(2026, 8, 22, h - 8, m)); // Beijing h:m on Sep 22

  it("not due before, due at and after generateAt", () => {
    expect(isDueAt("08:45", at(8, 44), TZ)).toBe(false);
    expect(isDueAt("08:45", at(8, 45), TZ)).toBe(true);
    expect(isDueAt("08:45", at(18, 0), TZ)).toBe(true); // missed tick catches up
  });

  it("a UTC server does not fire eight hours early", () => {
    // 01:00 Beijing is 17:00 UTC on the server's clock: a server-local read would have fired.
    expect(isDueAt("08:45", at(1, 0), TZ)).toBe(false);
  });

  it("accepts single-digit hours, rejects malformed values", () => {
    expect(isDueAt("9:05", at(9, 5), TZ)).toBe(true);
    expect(isDueAt("24:00", at(23, 59), TZ)).toBe(false);
    expect(isDueAt("08:60", at(9, 0), TZ)).toBe(false);
    expect(isDueAt(null, at(9, 0), TZ)).toBe(false);
    expect(isDueAt("junk", at(9, 0), TZ)).toBe(false);
  });
});
