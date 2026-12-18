// Pipeline steps shared by the manual API routes AND the Phase-5 auto driver
// — one code path, zero behavioral drift between clicking a button and the
// unattended cron. Each step: load → guard → flip in-flight → do work →
// persist the outcome. Guards live in run-state-machine; AI/storage/DB in the
// respective seams. Routes map StepResult onto HTTP; the driver maps it onto
// the summary.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";
import { getStorage } from "@/lib/media/storage-adapter";
import { mintMediaKey } from "@/lib/media/mint-key";
import { buildGroupReportContext } from "./context-builder";
import { splitNoise } from "./corpus-cleaning";
import { runAnalysis } from "./analysis-provider";
import { extForMime, generateReportImage } from "./image-provider";
import { buildPostCreateInput, createScheduledPost } from "./to-post-adapter";
import { canAnalyze, canGenerateImage, canPublish } from "./run-state-machine";
import type { GroupReportDraft } from "./types";

export type StepResult =
  | { ok: true; status: string }
  | { ok: false; code: string; message: string; transient?: true };

export type SubmitResult =
  | { ok: true; status: "SUBMITTED"; postId: string }
  | { ok: false; code: string; message: string };

async function failReport(id: bigint, code: string, message: string, transient?: true): Promise<StepResult> {
  await prisma.groupReport.update({
    where: { id },
    data: { status: "FAILED", errorCode: code, errorMessage: message },
  });
  return { ok: false, code, message, ...(transient ? { transient } : {}) };
}

export async function analyzeStep(id: bigint): Promise<StepResult> {
  const report = await prisma.groupReport.findUnique({ where: { id } });
  if (!report) return { ok: false, code: "NOT_FOUND", message: "群报不存在" };
  const guard = canAnalyze(report);
  if (!guard.ok) return { ok: false, code: "GUARD_REJECTED", message: guard.message };

  const ids = (report.sourceMessageIds as string[]).map(BigInt);
  const rows = await prisma.groupMessage.findMany({ where: { id: { in: ids } } });
  if (rows.length === 0) {
    return { ok: false, code: "NO_MESSAGES", message: "该群报没有关联的群消息" };
  }
  // Cleaning happens here, on read: the pool keeps everything, the report records
  // what the transcript left out and why (GroupReport.excludedJson).
  const { kept, excluded } = splitNoise(
    rows.map((r) => ({
      sender: r.sender,
      sentAt: r.sentAt,
      text: r.text,
      dbId: r.id.toString(),
    })),
  );
  if (kept.length === 0) {
    return failReport(id, "AI_NO_CLEAN_MESSAGES", "清洗后没有可用消息");
  }
  const keptIds = kept.map((m) => m.dbId);

  // Persist the in-flight flip BEFORE the call — a crash leaves a re-enterable
  // stale state (>5min) instead of a lie.
  await prisma.groupReport.update({
    where: { id },
    // excludedJson resets here: a retry must not show the previous run's verdicts while it runs.
    data: { status: "ANALYZING", errorCode: null, errorMessage: null, excludedJson: [] },
  });

  const result = await runAnalysis(buildGroupReportContext(report.source, kept), keptIds);
  if (!result.ok) return failReport(id, result.code, result.message, result.transient);

  await prisma.groupReport.update({
    where: { id },
    data: {
      status: "DRAFT_READY",
      draftJson: {
        draft: result.draft,
        captionDoc: result.captionDoc,
        promptVersion: result.promptVersion,
      } as unknown as Prisma.InputJsonValue,
      promptVersion: result.promptVersion,
      excludedJson: excluded as unknown as Prisma.InputJsonValue,
      errorCode: null,
      errorMessage: null,
    },
  });
  return { ok: true, status: "DRAFT_READY" };
}

export async function imageStep(id: bigint): Promise<StepResult> {
  const report = await prisma.groupReport.findUnique({ where: { id } });
  if (!report) return { ok: false, code: "NOT_FOUND", message: "群报不存在" };
  const guard = canGenerateImage(report);
  if (!guard.ok) return { ok: false, code: "GUARD_REJECTED", message: guard.message };

  const draftJson = report.draftJson as { draft?: GroupReportDraft } | null;
  if (!draftJson?.draft) {
    return { ok: false, code: "NO_DRAFT", message: "请先完成内容理解" };
  }

  await prisma.groupReport.update({
    where: { id },
    data: { status: "GENERATING_IMAGE", errorCode: null, errorMessage: null },
  });

  const result = await generateReportImage(draftJson.draft.imagePrompt);
  if (!result.ok) return failReport(id, result.code, result.message, result.transient);

  const key = mintMediaKey(extForMime(result.mimeType));
  try {
    await getStorage().put(key, result.bytes, result.mimeType);
  } catch (e) {
    return failReport(
      id,
      "IMAGE_STORAGE_FAILED",
      `图片存储失败（${e instanceof Error ? e.message : String(e)}）`,
    );
  }

  const latest = await prisma.groupReportImage.findFirst({
    where: { reportId: id },
    orderBy: { attempt: "desc" },
    select: { attempt: true },
  });
  await prisma.groupReportImage.create({
    data: {
      reportId: id,
      objectKey: key,
      mimeType: result.mimeType,
      size: result.bytes.length,
      prompt: result.prompt,
      model: result.model,
      promptVersion: result.promptVersion,
      attempt: (latest?.attempt ?? 0) + 1,
    },
  });
  await prisma.groupReport.update({
    where: { id },
    data: {
      status: "IMAGE_READY",
      generatorVersion: `openai-compat/${result.model}`,
      errorCode: null,
      errorMessage: null,
    },
  });
  return { ok: true, status: "IMAGE_READY" };
}

export async function submitStep(
  id: bigint,
  opts: { channelId: number; authorId: bigint },
): Promise<SubmitResult> {
  const report = await prisma.groupReport.findUnique({ where: { id } });
  if (!report) return { ok: false, code: "NOT_FOUND", message: "群报不存在" };

  const channel = await prisma.botConfig.findUnique({ where: { id: opts.channelId } });
  if (!channel) return { ok: false, code: "CHANNEL_NOT_FOUND", message: "目标频道不存在" };

  const guard = canPublish(report);
  if (!guard.ok) return { ok: false, code: "GUARD_REJECTED", message: guard.message };

  const draftJson = report.draftJson as { captionDoc?: TiptapDoc } | null;
  if (!draftJson?.captionDoc) {
    return { ok: false, code: "NO_CAPTION", message: "缺少已确认的文案" };
  }
  const image = await prisma.groupReportImage.findFirst({
    where: { reportId: id },
    orderBy: { createdAt: "desc" },
  });

  const built = buildPostCreateInput({
    report: {
      status: report.status,
      publishPostId: report.publishPostId,
      errorCode: report.errorCode,
    },
    captionDoc: draftJson.captionDoc,
    image,
    channelId: opts.channelId,
    authorId: opts.authorId,
    now: new Date(),
  });
  if (!built.ok) return { ok: false, code: "BUILD_REJECTED", message: built.message };

  const postId = await prisma.$transaction(async (tx) => {
    const pid = await createScheduledPost(tx, built.data);
    await tx.groupReport.update({
      where: { id },
      data: {
        publishPostId: pid,
        status: "SUBMITTED",
        channelId: opts.channelId,
        errorCode: null,
        errorMessage: null,
      },
    });
    return pid;
  });
  return { ok: true, status: "SUBMITTED", postId: postId.toString() };
}
