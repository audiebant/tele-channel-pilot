// Run the image step: DRAFT_READY/IMAGE_READY/FAILED → GENERATING_IMAGE →
// IMAGE_READY (or FAILED). Image bytes go to MinIO via the storage seam; each
// attempt appends a GroupReportImage row (latest createdAt = current image).

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { getStorage } from "@/lib/media/storage-adapter";
import { mintMediaKey } from "@/lib/media/mint-key";
import { buildImagePrompt, IMAGE_PROMPT_VERSION } from "@/lib/group-report/prompts";
import { extForMime, generateReportImage } from "@/lib/group-report/image-provider";
import { canGenerateImage } from "@/lib/group-report/run-state-machine";
import type { GroupReportDraft } from "@/lib/group-report/types";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const report = await prisma.groupReport.findUnique({ where: { id } });
  if (!report) return NextResponse.json({ error: "not found" }, { status: 404 });

  const guard = canGenerateImage(report);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: 400 });

  const draftJson = report.draftJson as { draft?: GroupReportDraft } | null;
  if (!draftJson?.draft) {
    return NextResponse.json({ error: "请先完成内容理解" }, { status: 400 });
  }

  await prisma.groupReport.update({
    where: { id },
    data: { status: "GENERATING_IMAGE", errorCode: null, errorMessage: null },
  });

  const prompt = buildImagePrompt(draftJson.draft);
  const result = await generateReportImage(prompt);

  const fail = async (code: string, message: string) => {
    await prisma.groupReport.update({
      where: { id },
      data: { status: "FAILED", errorCode: code, errorMessage: message },
    });
    return NextResponse.json({ error: message, code }, { status: 502 });
  };

  if (!result.ok) return fail(result.code, result.message);

  const key = mintMediaKey(extForMime(result.mimeType));
  try {
    await getStorage().put(key, result.bytes, result.mimeType);
  } catch (e) {
    return fail(
      "IMAGE_STORAGE_FAILED",
      `图片存储失败（${e instanceof Error ? e.message : String(e)}）`,
    );
  }

  const latest = await prisma.groupReportImage.findFirst({
    where: { reportId: id },
    orderBy: { attempt: "desc" },
    select: { attempt: true },
  });

  const image = await prisma.groupReportImage.create({
    data: {
      reportId: id,
      objectKey: key,
      mimeType: result.mimeType,
      size: result.bytes.length,
      prompt,
      model: result.model,
      promptVersion: IMAGE_PROMPT_VERSION,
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

  return NextResponse.json({
    ok: true,
    status: "IMAGE_READY",
    imageId: image.id.toString(),
  });
}
