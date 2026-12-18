import { describe, it, expect, vi, beforeEach } from "vitest";

// analyzeStep over doubles: what reaches the analysis provider (and what is
// recorded about the rest) is the contract; the provider itself is mocked.

vi.mock("@/lib/prisma", () => ({
  prisma: {
    groupReport: { findUnique: vi.fn(), update: vi.fn() },
    groupMessage: { findMany: vi.fn() },
  },
}));

vi.mock("./analysis-provider", () => ({ runAnalysis: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { runAnalysis } from "./analysis-provider";
import { analyzeStep } from "./pipeline";

const findUnique = vi.mocked(prisma.groupReport.findUnique);
const update = vi.mocked(prisma.groupReport.update);
const findMany = vi.mocked(prisma.groupMessage.findMany);
const analyze = vi.mocked(runAnalysis);

const report = {
  id: 5n,
  status: "IMPORTED",
  source: "telegram-bot",
  sourceMessageIds: ["1", "2", "3", "4"],
  publishPostId: null,
  errorCode: null,
  updatedAt: new Date(),
};
const row = (id: number, text: string) => ({
  id: BigInt(id),
  sender: "阿明",
  sentAt: new Date(Date.UTC(2026, 8, 22, 1, id)),
  text,
});

beforeEach(() => {
  vi.clearAllMocks();
  findUnique.mockResolvedValue(report as never);
  update.mockResolvedValue(report as never);
  analyze.mockResolvedValue({
    ok: true,
    draft: { title: "t", sourceMessageIds: [] },
    captionDoc: { type: "doc", content: [] },
    promptVersion: "analysis-v1",
  } as never);
});

describe("analyzeStep — corpus cleaning on read", () => {
  it("sends the kept messages to the provider and records the rest with a reason", async () => {
    findMany.mockResolvedValue(
      [row(1, "早"), row(2, "https://t.me/x"), row(3, "兼职刷单"), row(4, "。。。")] as never,
    );
    const r = await analyzeStep(5n);
    expect(r).toEqual({ ok: true, status: "DRAFT_READY" });

    const [ctx, ids] = analyze.mock.calls[0];
    expect(ids).toEqual(["1"]); // only what the transcript holds
    expect(ctx.messageCount).toBe(1);
    expect(ctx.transcript).toBe("[2026-09-22 09:01] 阿明: 早");

    const final = update.mock.calls.at(-1)![0].data;
    expect(final.status).toBe("DRAFT_READY");
    expect(final.excludedJson).toEqual([
      { id: "2", reason: "link_only" },
      { id: "3", reason: "ad" },
      { id: "4", reason: "meaningless" },
    ]);
  });

  it("a transcript that is empty after cleaning fails by name, before any AI call", async () => {
    findMany.mockResolvedValue([row(1, "👍"), row(2, "https://t.me/x")] as never);
    const r = await analyzeStep(5n);
    expect(r).toEqual({ ok: false, code: "AI_NO_CLEAN_MESSAGES", message: "清洗后没有可用消息" });
    expect(analyze).not.toHaveBeenCalled();
    expect(update.mock.calls.at(-1)![0].data).toMatchObject({ status: "FAILED", errorCode: "AI_NO_CLEAN_MESSAGES" });
  });

  it("a transient provider failure reaches the caller flagged as such", async () => {
    findMany.mockResolvedValue([row(1, "早")] as never);
    analyze.mockResolvedValue({ ok: false, code: "AI_REQUEST_FAILED", message: "理解服务调用失败（HTTP_503）", transient: true } as never);
    const r = await analyzeStep(5n);
    expect(r).toEqual({ ok: false, code: "AI_REQUEST_FAILED", message: "理解服务调用失败（HTTP_503）", transient: true });
  });

  it("resets the previous run's exclusions when a retry starts", async () => {
    findMany.mockResolvedValue([row(1, "早")] as never);
    await analyzeStep(5n);
    const flip = update.mock.calls[0][0].data;
    expect(flip).toMatchObject({ status: "ANALYZING", excludedJson: [] });
    expect(update.mock.calls.at(-1)![0].data.excludedJson).toEqual([]); // nothing was left out
  });
});
