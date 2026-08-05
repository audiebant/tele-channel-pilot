// Delete a template (owner or admin).

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const t = await prisma.template.findUnique({ where: { id } });
  if (!t) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (user.role !== "ADMIN" && t.authorId !== BigInt(user.sub)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  await prisma.template.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
