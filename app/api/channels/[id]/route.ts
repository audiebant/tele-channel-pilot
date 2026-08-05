// Channel binding: rename label / delete. Deleting nulls the channelId on
// referencing posts (their content is retained).

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth/guards";

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const id = Number((await ctx.params).id);
  const parsed = z
    .object({ label: z.string().min(1).max(40) })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "需要 label" }, { status: 400 });
  }
  await prisma.botConfig
    .update({ where: { id }, data: { label: parsed.data.label } })
    .catch(() => {});
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const id = Number((await ctx.params).id);
  await prisma.post.updateMany({ where: { channelId: id }, data: { channelId: null } });
  await prisma.botConfig.delete({ where: { id } }).catch(() => {});
  return NextResponse.json({ ok: true });
}
