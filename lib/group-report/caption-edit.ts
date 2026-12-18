// Manual caption edit: the operator rewrites what the to-post adapter will
// publish. Only draftJson.captionDoc changes — the draft (title, summary, …)
// and the prompt version stay as generated. The caption goes through the same
// rules that built it (draft-constraints), so a saved caption can never be
// refused at submit time.

import { prisma } from "@/lib/prisma";
import { tiptapToPlainText, type TiptapDoc } from "@/lib/telegram/html-serializer";
import { validateCaptionDoc } from "./draft-constraints";
import { canEditCaption } from "./run-state-machine";

export type CaptionEditResult =
  | { ok: true; plainLength: number }
  | { ok: false; code: "NOT_FOUND" | "GUARD_REJECTED" | "INVALID" | "RACE"; message: string };

export async function editCaption(id: bigint, captionDoc: TiptapDoc): Promise<CaptionEditResult> {
  const report = await prisma.groupReport.findUnique({ where: { id } });
  if (!report) return { ok: false, code: "NOT_FOUND", message: "群报不存在" };
  const guard = canEditCaption(report);
  if (!guard.ok) return { ok: false, code: "GUARD_REJECTED", message: guard.message };

  const valid = validateCaptionDoc(captionDoc);
  if (!valid.ok) return { ok: false, code: "INVALID", message: valid.message };
  if (tiptapToPlainText(captionDoc).trim().length === 0) {
    return { ok: false, code: "INVALID", message: "文案不能为空" };
  }

  const stored = report.draftJson;
  const prev = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  // Conditional on the state the guard allowed: a step that ran in between
  // (a retry, a submit) must not be overwritten by a caption written for the
  // state before it.
  const where =
    report.status === "FAILED"
      ? { id, status: report.status, errorCode: report.errorCode }
      : { id, status: report.status };
  const written = await prisma.groupReport.updateMany({
    where,
    data: { draftJson: { ...prev, captionDoc } as never },
  });
  if (written.count === 0) return { ok: false, code: "RACE", message: "状态已变化，请刷新后重试" };
  return { ok: true, plainLength: valid.plainLength };
}
