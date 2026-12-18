import { describe, it, expect } from "vitest";
import { buildGroupReportContext, TRANSCRIPT_MAX } from "./context-builder";

// Fixed instants, dated on the business clock (APP_TZ is unset under vitest → Asia/Shanghai).
const utc = (iso: string) => new Date(iso);
const msg = (i: number, sentAt: Date | null) => ({ sender: `群友${i % 3}`, sentAt, text: `消息${i}` });

describe("buildGroupReportContext — transcript + stats", () => {
  it("dates transcript lines on the business clock; unknown times are said so", () => {
    const ctx = buildGroupReportContext("manual", [
      { sender: "阿明", sentAt: utc("2026-09-22T02:23:00Z"), text: "早" }, // 10:23 in Shanghai
      { sender: "小李", sentAt: null, text: "收到" },
    ]);
    expect(ctx.transcript).toBe("[2026-09-22 10:23] 阿明: 早\n[时间未知] 小李: 收到");
  });

  it("reads in chronological order whatever order the messages arrive in", () => {
    const ctx = buildGroupReportContext("manual", [
      msg(0, utc("2026-09-22T10:00:00Z")),
      msg(1, utc("2026-09-22T01:00:00Z")),
      msg(2, null),
      msg(3, utc("2026-09-22T05:00:00Z")),
    ]);
    expect(ctx.transcript.split("\n").map((l) => l.split("] ")[1])).toEqual([
      "群友1: 消息1",
      "群友0: 消息3",
      "群友0: 消息0",
      "群友2: 消息2",
    ]);
  });

  it("computes counts, deduped participants and period bounds", () => {
    const ctx = buildGroupReportContext("manual", [
      { sender: "阿明", sentAt: utc("2026-09-22T10:00:00Z"), text: "晚上好" },
      { sender: "小李", sentAt: utc("2026-09-22T01:00:00Z"), text: "早" },
      { sender: "阿明", sentAt: null, text: "又是我" },
    ]);
    expect(ctx.messageCount).toBe(3);
    expect(ctx.participantCount).toBe(2);
    expect(ctx.periodStart).toEqual(utc("2026-09-22T01:00:00Z"));
    expect(ctx.periodEnd).toEqual(utc("2026-09-22T10:00:00Z"));
  });

  it("all-null sentAt yields null period bounds", () => {
    const ctx = buildGroupReportContext("manual", [{ sender: "阿明", sentAt: null, text: "hi" }]);
    expect(ctx.periodStart).toBeNull();
    expect(ctx.periodEnd).toBeNull();
  });

  it("throws on empty input", () => {
    expect(() => buildGroupReportContext("manual", [])).toThrow();
  });
});

describe("buildGroupReportContext — transcript cap", () => {
  const minute = 60_000;
  const base = utc("2026-09-22T00:00:00Z").getTime();
  const flood = (n: number) =>
    Array.from({ length: n }, (_, i) => msg(i, new Date(base + i * minute)));

  it("under the cap everything is kept, with no note", () => {
    const ctx = buildGroupReportContext("telegram-bot", flood(TRANSCRIPT_MAX));
    expect(ctx.messageCount).toBe(TRANSCRIPT_MAX);
    expect(ctx.transcript.startsWith("（")).toBe(false);
    expect(ctx.transcript.split("\n")).toHaveLength(TRANSCRIPT_MAX);
  });

  it("over the cap keeps the newest and says how many there were", () => {
    const ctx = buildGroupReportContext("telegram-bot", flood(TRANSCRIPT_MAX + 500));
    const lines = ctx.transcript.split("\n");
    expect(ctx.messageCount).toBe(TRANSCRIPT_MAX + 500); // the day's real count
    expect(lines[0]).toBe(`（共 ${TRANSCRIPT_MAX + 500} 条，仅统计最近 ${TRANSCRIPT_MAX} 条）`);
    expect(lines).toHaveLength(TRANSCRIPT_MAX + 1);
    expect(lines[1]).toMatch(/消息500$/); // the oldest 500 are the ones dropped
    expect(lines[lines.length - 1]).toMatch(new RegExp(`消息${TRANSCRIPT_MAX + 499}$`));
  });
});
