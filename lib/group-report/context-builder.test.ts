import { describe, it, expect } from "vitest";
import { buildGroupReportContext } from "./context-builder";

describe("buildGroupReportContext — transcript + stats", () => {
  it("formats transcript lines with and without sentAt", () => {
    const ctx = buildGroupReportContext("manual", [
      { sender: "阿明", sentAt: new Date(2026, 8, 22, 10, 23), text: "早" },
      { sender: "小李", sentAt: null, text: "收到" },
    ]);
    expect(ctx.transcript).toBe("[2026-09-22 10:23] 阿明: 早\n[时间未知] 小李: 收到");
  });

  it("computes counts, deduped participants and period bounds", () => {
    const ctx = buildGroupReportContext("manual", [
      { sender: "阿明", sentAt: new Date(2026, 8, 22, 18, 0), text: "晚上好" },
      { sender: "小李", sentAt: new Date(2026, 8, 22, 9, 0), text: "早" },
      { sender: "阿明", sentAt: null, text: "又是我" },
    ]);
    expect(ctx.messageCount).toBe(3);
    expect(ctx.participantCount).toBe(2);
    expect(ctx.periodStart).toEqual(new Date(2026, 8, 22, 9, 0));
    expect(ctx.periodEnd).toEqual(new Date(2026, 8, 22, 18, 0));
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
