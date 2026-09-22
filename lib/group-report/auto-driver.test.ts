import { describe, it, expect } from "vitest";
import { dailyPeriod, isDueAt } from "./auto-driver";

describe("dailyPeriod — yesterday 00:00 → today 00:00 local", () => {
  it("returns midnight boundaries around now", () => {
    const now = new Date(2026, 8, 22, 18, 45);
    const { start, end } = dailyPeriod(now);
    expect(end).toEqual(new Date(2026, 8, 22, 0, 0));
    expect(start).toEqual(new Date(2026, 8, 21, 0, 0));
    expect(end.getTime() - start.getTime()).toBe(24 * 3600 * 1000);
  });

  it("handles month boundaries", () => {
    const { start, end } = dailyPeriod(new Date(2026, 8, 1, 8, 0)); // Sep 1
    expect(start).toEqual(new Date(2026, 7, 31, 0, 0)); // Aug 31
    expect(end).toEqual(new Date(2026, 8, 1, 0, 0));
  });
});

describe("isDueAt — time-of-day gate with catch-up", () => {
  const at = (h: number, m: number) => new Date(2026, 8, 22, h, m);

  it("not due before, due at and after generateAt", () => {
    expect(isDueAt("08:45", at(8, 44))).toBe(false);
    expect(isDueAt("08:45", at(8, 45))).toBe(true);
    expect(isDueAt("08:45", at(18, 0))).toBe(true); // missed tick catches up
  });

  it("accepts single-digit hours, rejects malformed values", () => {
    expect(isDueAt("9:05", at(9, 5))).toBe(true);
    expect(isDueAt("24:00", at(23, 59))).toBe(false);
    expect(isDueAt("08:60", at(9, 0))).toBe(false);
    expect(isDueAt(null, at(9, 0))).toBe(false);
    expect(isDueAt("junk", at(9, 0))).toBe(false);
  });
});
