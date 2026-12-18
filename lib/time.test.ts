import { describe, it, expect } from "vitest";
import { zonedParts, tzOffsetMs, zonedWallToUtc, formatInAppZ, toDatetimeLocalValue } from "./time";

// Fixed instants + explicit zones: the result must not depend on the machine's TZ.
const SH = "Asia/Shanghai";
const NY = "America/New_York";

describe("lib/time", () => {
  it("reads the wall clock in the zone, not the server's", () => {
    expect(zonedParts(new Date("2026-12-17T16:45:00Z"), SH)).toEqual({
      year: 2026, month: 12, day: 18, hour: 0, minute: 45, second: 0,
    });
    expect(zonedParts(new Date("2026-12-17T16:45:00Z"), "UTC")).toMatchObject({ day: 17, hour: 16 });
    expect(zonedParts(new Date("2026-12-17T16:45:30.999Z"), SH)).toMatchObject({ hour: 0, minute: 45, second: 30 });
  });

  it("offset is east-positive and follows DST", () => {
    expect(tzOffsetMs(new Date("2026-01-01T00:00:00Z"), SH)).toBe(8 * 3600_000);
    expect(tzOffsetMs(new Date("2026-07-01T12:00:00Z"), NY)).toBe(-4 * 3600_000);
    expect(tzOffsetMs(new Date("2026-01-01T12:00:00Z"), NY)).toBe(-5 * 3600_000);
  });

  it("wall time → instant (the 08:45 auto-report case)", () => {
    expect(zonedWallToUtc(2026, 12, 18, 8, 45, SH).toISOString()).toBe("2026-12-18T00:45:00.000Z");
    // midnight in Shanghai is 16:00Z the day before — "yesterday" ends there
    expect(zonedWallToUtc(2026, 12, 18, 0, 0, SH).toISOString()).toBe("2026-12-17T16:00:00.000Z");
    expect(zonedWallToUtc(2026, 7, 1, 9, 0, NY).toISOString()).toBe("2026-07-01T13:00:00.000Z");
    expect(zonedWallToUtc(2026, 1, 1, 9, 0, NY).toISOString()).toBe("2026-01-01T14:00:00.000Z");
  });

  it("display string is in the zone", () => {
    expect(formatInAppZ(new Date("2026-12-18T00:45:00Z"), SH)).toBe("2026-12-18 08:45");
    expect(formatInAppZ(new Date("2026-12-18T00:45:00Z"), NY)).toBe("2026-12-17 19:45");
  });

  it("an invalid zone fails loudly", () => {
    expect(() => zonedParts(new Date(), "Mars/Olympus_Mons")).toThrow(RangeError);
  });

  it("datetime-local value is the instant in the browser's own zone", () => {
    const prev = process.env.TZ;
    try {
      process.env.TZ = "America/New_York";
      expect(toDatetimeLocalValue("2026-12-18T00:45:00Z")).toBe("2026-12-17T19:45");
      process.env.TZ = "Asia/Shanghai";
      expect(toDatetimeLocalValue("2026-12-18T00:45:00Z")).toBe("2026-12-18T08:45");
    } finally {
      if (prev === undefined) delete process.env.TZ;
      else process.env.TZ = prev;
    }
    expect(toDatetimeLocalValue("not a date")).toBe("");
  });
});
