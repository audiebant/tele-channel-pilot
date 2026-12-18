// Schedule a post: set status SCHEDULED + scheduledAt. The cron worker picks it up.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { sendRefusal, SENDABLE } from "@/lib/posts/status-gate";

const Body = z.object({ scheduledAt: z.string().min(1) });

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const post = await prisma.post.findUnique({ where: { id } });
  if (!post || post.deletedAt) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (user.role !== "ADMIN" && post.authorId !== BigInt(user.sub)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const refusal = sendRefusal(post.status);
  if (refusal) {
    return NextResponse.json({ error: refusal }, { status: 409 });
  }

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "需要 scheduledAt" }, { status: 400 });
  }
  const at = new Date(parsed.data.scheduledAt);
  if (isNaN(at.getTime())) {
    return NextResponse.json({ error: "时间格式错误" }, { status: 400 });
  }

  // Conditional on the status read above, so a send that started in between is not overwritten.
  const { count } = await prisma.post.updateMany({
    where: { id, status: { in: [...SENDABLE] }, deletedAt: null },
    data: { status: "SCHEDULED", scheduledAt: at },
  });
  if (count !== 1) {
    return NextResponse.json({ error: "帖子状态刚刚发生了变化，请刷新后重试" }, { status: 409 });
  }
  await prisma.postLog.create({
    data: { postId: id, action: "SCHEDULE", outcome: "SUCCESS", errorMessage: at.toISOString() },
  });

  return NextResponse.json({ ok: true, scheduledAt: at.toISOString() });
}
