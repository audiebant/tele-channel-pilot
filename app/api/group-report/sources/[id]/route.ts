// SourceConfig per-id ops: toggle enabled / delete. GroupMessage rows are NOT
// touched — they reference the source by string, so history survives deletion.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth/guards";

const Body = z.object({ enabled: z.boolean() });

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const id = BigInt((await ctx.params).id);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "需要 enabled" }, { status: 400 });
  }

  const row = await prisma.sourceConfig.updateMany({
    where: { id },
    data: { enabled: parsed.data.enabled },
  });
  if (row.count === 0) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const id = BigInt((await ctx.params).id);

  const row = await prisma.sourceConfig.delete({ where: { id } }).catch(() => null);
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
