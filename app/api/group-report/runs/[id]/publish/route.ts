// Human-confirmed submit: translate the report + its current image into ONE
// Post INSERT (status SCHEDULED) via the to-post-adapter, then flip the report
// to SUBMITTED — both inside a single transaction (a crash between the two
// would otherwise allow a double INSERT; publishPostId @unique backstops it).
// The per-minute cron picks the Post up from there. This route never talks to
// Telegram directly.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { buildPostCreateInput, createScheduledPost } from "@/lib/group-report/to-post-adapter";
import { canPublish } from "@/lib/group-report/run-state-machine";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";

const Body = z.object({ channelId: z.number().int().positive() });

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "需要 channelId" }, { status: 400 });
  }
  const { channelId } = parsed.data;

  const channel = await prisma.botConfig.findUnique({ where: { id: channelId } });
  if (!channel) return NextResponse.json({ error: "目标频道不存在" }, { status: 404 });

  const report = await prisma.groupReport.findUnique({ where: { id } });
  if (!report) return NextResponse.json({ error: "not found" }, { status: 404 });

  const guard = canPublish(report);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: 400 });

  const draftJson = report.draftJson as { captionDoc?: TiptapDoc } | null;
  if (!draftJson?.captionDoc) {
    return NextResponse.json({ error: "缺少已确认的文案" }, { status: 400 });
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
    channelId,
    authorId: BigInt(user.sub),
    now: new Date(),
  });
  if (!built.ok) return NextResponse.json({ error: built.message }, { status: 400 });

  const postId = await prisma.$transaction(async (tx) => {
    const pid = await createScheduledPost(tx, built.data);
    await tx.groupReport.update({
      where: { id },
      data: {
        publishPostId: pid,
        status: "SUBMITTED",
        channelId,
        errorCode: null,
        errorMessage: null,
      },
    });
    return pid;
  });

  return NextResponse.json({ ok: true, postId: postId.toString() });
}
