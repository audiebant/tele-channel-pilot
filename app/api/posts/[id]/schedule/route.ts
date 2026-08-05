// Schedule a post: set status SCHEDULED + scheduledAt. The cron worker picks it up.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";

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

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "需要 scheduledAt" }, { status: 400 });
  }
  const at = new Date(parsed.data.scheduledAt);
  if (isNaN(at.getTime())) {
    return NextResponse.json({ error: "时间格式错误" }, { status: 400 });
  }

  await prisma.post.update({
    where: { id },
    data: { status: "SCHEDULED", scheduledAt: at },
  });
  await prisma.postLog.create({
    data: { postId: id, action: "SCHEDULE", outcome: "SUCCESS", errorMessage: at.toISOString() },
  });

  return NextResponse.json({ ok: true, scheduledAt: at.toISOString() });
}
