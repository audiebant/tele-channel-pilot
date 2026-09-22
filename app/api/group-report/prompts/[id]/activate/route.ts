// Rollback: activate an older prompt version (deactivating the current one of
// the same kind in the same transaction). ADMIN-only; rows are never deleted.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth/guards";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const id = BigInt((await ctx.params).id);

  const row = await prisma.groupPromptVersion.findUnique({ where: { id } });
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });

  await prisma.$transaction([
    prisma.groupPromptVersion.updateMany({
      where: { kind: row.kind, active: true },
      data: { active: false },
    }),
    prisma.groupPromptVersion.update({ where: { id }, data: { active: true } }),
  ]);

  return NextResponse.json({ ok: true, kind: row.kind, version: row.version });
}
