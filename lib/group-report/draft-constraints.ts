// Draft → caption Tiptap doc, and the generation-time content constraints.
// The caption always ships with exactly one image, so its plain-text length is
// capped by the Telegram caption limit (limitFor(true) = 1024) — enforced HERE,
// at draft generation, never at publish time. buildCaptionDoc is the single
// construction point: the doc is persisted at DRAFT_READY and the to-post
// adapter republishes it verbatim (re-validated, never rebuilt).

import { z } from "zod";
import { limitFor } from "@/lib/telegram/constraints";
import { tiptapToPlainText, type TiptapDoc, type TiptapNode } from "@/lib/telegram/html-serializer";
import type { GroupReportDraft } from "./types";

/** What a caption may contain — the caption editor registers exactly this (lib/editor/schema.ts). */
export const CAPTION_NODE_TYPES: ReadonlySet<string> = new Set(["doc", "paragraph", "text"]);
export const CAPTION_MARK_TYPES: ReadonlySet<string> = new Set(["bold", "italic", "link"]);

const DraftSchema = z.object({
  title: z.string().trim().min(1, "标题不能为空"),
  summary: z.string().trim().min(1, "概览不能为空"),
  keyPoints: z.array(z.string().trim().min(1)).max(10, "要点最多 10 条"),
  sentiment: z.string().trim().min(1, "情绪不能为空"),
  topics: z.array(z.string().trim().min(1)).max(10),
  theme: z.string().trim().min(1, "主题不能为空"),
  imagePrompt: z.string().trim().min(1, "生图提示词不能为空"),
  sourceMessageIds: z.array(z.string()).default([]), // model echo; server overwrites
});

function paragraph(text: string, mark?: string): TiptapNode {
  const node: TiptapNode = { type: "paragraph" };
  node.content = mark
    ? [{ type: "text", text, marks: [{ type: mark }] }]
    : [{ type: "text", text }];
  return node;
}

export function buildCaptionDoc(draft: GroupReportDraft): TiptapDoc {
  const content: TiptapNode[] = [
    paragraph(draft.title, "bold"),
    paragraph(draft.summary),
    ...draft.keyPoints.map((kp) => paragraph(`• ${kp}`)),
    // The closing line names what the day was ABOUT (topics) — `theme` is the image's art direction.
    paragraph(`主题：${draft.topics.join("、") || "—"} · 情绪：${draft.sentiment}`, "italic"),
  ];
  return { type: "doc", content };
}

export type CaptionValidation =
  | { ok: true; plainLength: number }
  | { ok: false; message: string };

export function validateCaptionDoc(doc: TiptapDoc): CaptionValidation {
  const walk = (nodes: TiptapNode[] | undefined): string | null => {
    for (const n of nodes ?? []) {
      if (!CAPTION_NODE_TYPES.has(n.type)) return `不支持的内容节点「${n.type}」（只允许段落文字）`;
      for (const mark of n.marks ?? []) {
        if (!CAPTION_MARK_TYPES.has(mark.type)) return `不支持的格式「${mark.type}」（只允许加粗/斜体/链接）`;
        if (mark.type === "link" && typeof mark.attrs?.href !== "string") {
          return "链接缺少 href";
        }
      }
      const err = walk(n.content);
      if (err) return err;
    }
    return null;
  };
  const structural = walk(doc.content);
  if (structural) return { ok: false, message: structural };

  const plainLength = tiptapToPlainText(doc).length;
  const limit = limitFor(true);
  if (plainLength > limit) {
    return { ok: false, message: `文案超出图片说明上限：${plainLength}/${limit} 字符，请精简 summary 或要点` };
  }
  return { ok: true, plainLength };
}

export type DraftValidation =
  | { ok: true; draft: GroupReportDraft; captionDoc: TiptapDoc }
  | { ok: false; message: string };

export function validateDraft(input: unknown): DraftValidation {
  const parsed = DraftSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, message: `草稿字段不合规：${first.path.join(".")} ${first.message}` };
  }
  const draft = parsed.data as GroupReportDraft;
  const captionDoc = buildCaptionDoc(draft);
  const caption = validateCaptionDoc(captionDoc);
  if (!caption.ok) return { ok: false, message: caption.message };
  return { ok: true, draft, captionDoc };
}
