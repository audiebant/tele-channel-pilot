import { describe, it, expect, vi, beforeEach } from "vitest";

// editCaption over a mocked prisma: what is written (and what is left alone)
// is the contract.

vi.mock("@/lib/prisma", () => ({
  prisma: { groupReport: { findUnique: vi.fn(), updateMany: vi.fn() } },
}));

import { prisma } from "@/lib/prisma";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";
import { buildCaptionDoc } from "./draft-constraints";
import { editCaption } from "./caption-edit";

const findUnique = vi.mocked(prisma.groupReport.findUnique);
const updateMany = vi.mocked(prisma.groupReport.updateMany);

const captionDoc = buildCaptionDoc({
  title: "周二群报",
  summary: "大家讨论了模型更新。",
  keyPoints: [],
  sentiment: "轻松",
  topics: ["模型"],
  theme: "老报纸",
  imagePrompt: "x",
  sourceMessageIds: [],
});
const draftJson = { draft: { title: "周二群报" }, captionDoc: { type: "doc", content: [] }, promptVersion: "analysis-v1" };

const report = (over: Partial<{ status: string; errorCode: string | null }> = {}) => ({
  id: 5n,
  status: "DRAFT_READY",
  publishPostId: null,
  errorCode: null,
  updatedAt: new Date(),
  draftJson,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  findUnique.mockResolvedValue(report() as never);
  updateMany.mockResolvedValue({ count: 1 } as never);
});

describe("editCaption", () => {
  it("replaces only captionDoc and writes against the state it guarded", async () => {
    const r = await editCaption(5n, captionDoc);
    expect(r).toEqual({ ok: true, plainLength: expect.any(Number) });

    const [args] = updateMany.mock.calls[0];
    expect(args.where).toEqual({ id: 5n, status: "DRAFT_READY" });
    expect(args.data.draftJson).toEqual({ ...draftJson, captionDoc });
  });

  it("a publish failure's caption is editable too, pinned to its errorCode", async () => {
    findUnique.mockResolvedValue(report({ status: "FAILED", errorCode: "POST_SEND_FAILED" }) as never);
    const r = await editCaption(5n, captionDoc);
    expect(r.ok).toBe(true);
    expect(updateMany.mock.calls[0][0].where).toEqual({ id: 5n, status: "FAILED", errorCode: "POST_SEND_FAILED" });
  });

  it("refuses a state the guard owns, an analysis failure included, without writing", async () => {
    findUnique.mockResolvedValue(report({ status: "FAILED", errorCode: "AI_TIMEOUT" }) as never);
    const r = await editCaption(5n, captionDoc);
    expect(r).toMatchObject({ ok: false, code: "GUARD_REJECTED" });
    findUnique.mockResolvedValue(report({ status: "SUBMITTED" }) as never);
    expect(await editCaption(5n, captionDoc)).toMatchObject({ ok: false, code: "GUARD_REJECTED" });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("404s a missing report", async () => {
    findUnique.mockResolvedValue(null as never);
    expect(await editCaption(5n, captionDoc)).toEqual({ ok: false, code: "NOT_FOUND", message: "群报不存在" });
  });

  it("applies the caption rules: a disallowed node and an empty caption are refused by name", async () => {
    const heading: TiptapDoc = {
      type: "doc",
      content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "x" }] }],
    };
    const r = await editCaption(5n, heading);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("heading");

    const blank: TiptapDoc = { type: "doc", content: [{ type: "paragraph" }, { type: "paragraph", content: [{ type: "text", text: "  " }] }] };
    expect(await editCaption(5n, blank)).toEqual({ ok: false, code: "INVALID", message: "文案不能为空" });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("a step that changed the state in between is reported, not overwritten", async () => {
    updateMany.mockResolvedValue({ count: 0 } as never);
    expect(await editCaption(5n, captionDoc)).toEqual({ ok: false, code: "RACE", message: "状态已变化，请刷新后重试" });
  });
});
