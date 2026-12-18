import { describe, it, expect, vi } from "vitest";
import { dailyPeriod, isDueAt, withAutoRetry } from "./auto-driver";
import type { StepResult } from "./pipeline";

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

describe("withAutoRetry — one automatic retry for a transient failure only", () => {
  const transientFail: StepResult = { ok: false, code: "AI_REQUEST_FAILED", message: "理解服务调用失败（NETWORK）", transient: true };
  const hardFail: StepResult = { ok: false, code: "AI_BAD_JSON", message: "模型输出不是 JSON 对象" };
  const ok: StepResult = { ok: true, status: "DRAFT_READY" };

  it("a transient failure is retried once; the second attempt is what counts", async () => {
    const notes: string[] = [];
    const step = vi.fn().mockResolvedValueOnce(transientFail).mockResolvedValueOnce(ok);
    expect(await withAutoRetry(5n, step, "分析", notes)).toEqual(ok);
    expect(step).toHaveBeenCalledTimes(2);
    expect(notes).toEqual(["首次分析因临时错误失败（理解服务调用失败（NETWORK）），已自动重试一次成功"]);
  });

  it("a second failure is returned as is and the note says a retry already happened", async () => {
    const notes: string[] = [];
    const step = vi.fn().mockResolvedValue(transientFail);
    expect(await withAutoRetry(5n, step, "生图", notes)).toEqual(transientFail);
    expect(step).toHaveBeenCalledTimes(2);
    expect(notes).toEqual(["已自动重试一次仍失败。首次：理解服务调用失败（NETWORK）"]);
  });

  it("config / structure / validation failures and successes run once", async () => {
    const notes: string[] = [];
    const hard = vi.fn().mockResolvedValue(hardFail);
    expect(await withAutoRetry(5n, hard, "分析", notes)).toEqual(hardFail);
    const fine = vi.fn().mockResolvedValue(ok);
    expect(await withAutoRetry(5n, fine, "分析", notes)).toEqual(ok);
    expect(hard).toHaveBeenCalledTimes(1);
    expect(fine).toHaveBeenCalledTimes(1);
    expect(notes).toEqual([]);
  });
});
