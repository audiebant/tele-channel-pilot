import { describe, it, expect } from "vitest";
import { limitFor } from "@/lib/telegram/constraints";
import { tiptapToPlainText, type TiptapDoc } from "@/lib/telegram/html-serializer";
import { buildCaptionDoc, validateCaptionDoc, validateDraft } from "./draft-constraints";
import type { GroupReportDraft } from "./types";

const baseDraft: GroupReportDraft = {
  title: "周二群报",
  summary: "大家讨论了模型更新。",
  keyPoints: ["阿明吐槽模型又改版", "小李找到了绕过办法"],
  sentiment: "轻松",
  topics: ["模型", "吐槽"],
  theme: "老报纸",
  imagePrompt: "一张竖版老报纸风格漫画信息图",
  sourceMessageIds: [],
};

describe("buildCaptionDoc — shape", () => {
  it("builds paragraphs: bold title, summary, bulleted points, italic tail", () => {
    const doc = buildCaptionDoc(baseDraft);
    expect(doc.type).toBe("doc");
    const paras = doc.content ?? [];
    expect(paras).toHaveLength(5);
    expect(paras[0].content?.[0].marks).toEqual([{ type: "bold" }]);
    expect(paras[2].content?.[0].text).toBe("• 阿明吐槽模型又改版");
    const tail = paras[4].content?.[0];
    // topics (what the day was about), not `theme` (the image's art direction)
    expect(tail?.text).toBe("主题：模型、吐槽 · 情绪：轻松");
    expect(tail?.marks).toEqual([{ type: "italic" }]);
  });

  it("omits the points section when keyPoints is empty", () => {
    const doc = buildCaptionDoc({ ...baseDraft, keyPoints: [] });
    expect(doc.content).toHaveLength(3);
  });
});

describe("validateCaptionDoc — generation-time limits", () => {
  it("accepts a normal draft and reports its plain length", () => {
    const r = validateCaptionDoc(buildCaptionDoc(baseDraft));
    if (!r.ok) throw new Error(r.message);
    expect(r.plainLength).toBe(tiptapToPlainText(buildCaptionDoc(baseDraft)).length);
  });

  it("accepts exactly at the caption limit, rejects one char over", () => {
    const plain = tiptapToPlainText(buildCaptionDoc(baseDraft)).length;
    const target = limitFor(true);
    const pad = (n: number) => ({ ...baseDraft, summary: baseDraft.summary + "长".repeat(Math.max(0, n)) });

    const at = validateCaptionDoc(buildCaptionDoc(pad(target - plain)));
    expect(at.ok).toBe(true);
    const over = validateCaptionDoc(buildCaptionDoc(pad(target - plain + 1)));
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.message).toContain(`${target + 1}/${target}`);
  });

  it("rejects disallowed node types", () => {
    const doc: TiptapDoc = {
      type: "doc",
      content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "x" }] }],
    };
    const r = validateCaptionDoc(doc);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("heading");
  });

  it("rejects disallowed marks", () => {
    const doc: TiptapDoc = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "code" }] }] },
      ],
    };
    expect(validateCaptionDoc(doc).ok).toBe(false);
  });

  it("rejects link marks without href", () => {
    const doc: TiptapDoc = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link" }] }] },
      ],
    };
    expect(validateCaptionDoc(doc).ok).toBe(false);
  });
});

describe("validateDraft — schema + caption pipeline", () => {
  it("accepts a well-shaped draft and returns the built caption doc", () => {
    const r = validateDraft(baseDraft);
    if (!r.ok) throw new Error(r.message);
    expect(r.draft.title).toBe("周二群报");
    expect(r.captionDoc.type).toBe("doc");
  });

  it("rejects missing fields with a readable message", () => {
    const r = validateDraft({ ...baseDraft, title: "" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("标题");
  });

  it("trims whitespace from fields", () => {
    const r = validateDraft({ ...baseDraft, title: "  群报  " });
    if (!r.ok) throw new Error(r.message);
    expect(r.draft.title).toBe("群报");
  });

  it("rejects a draft whose caption would exceed the limit", () => {
    const r = validateDraft({ ...baseDraft, summary: "长".repeat(1200) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("1024");
  });
});
