// Prompt/provider-param versioning: list versions, save a new version (which
// deactivates the previous active one in the same transaction). Mutations are
// ADMIN-only; history is append-only — rollback happens via /activate.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireUser } from "@/lib/auth/guards";
import {
  AnalysisParamsSchema,
  ImageParamsSchema,
  isValidImageTemplate,
} from "@/lib/group-report/prompt-config";

const Body = z.object({
  kind: z.enum(["analysis", "image"]),
  prompt: z.string().min(1).max(20000),
  params: z.record(z.string(), z.unknown()).optional().default({}),
  note: z.string().max(200).optional(),
});

export async function GET() {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const rows = await prisma.groupPromptVersion.findMany({
    orderBy: [{ kind: "asc" }, { version: "desc" }],
  });
  return NextResponse.json({
    versions: rows.map((r) => ({
      id: r.id.toString(),
      kind: r.kind,
      version: r.version,
      prompt: r.prompt,
      params: r.params,
      active: r.active,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}

export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "参数错误：需要 kind 与 prompt" }, { status: 400 });
  }
  const { kind, prompt, note } = parsed.data;
  const params = parsed.data.params ?? {};

  if (kind === "image" && !isValidImageTemplate(prompt)) {
    return NextResponse.json({ error: "生图模板必须包含 {imagePrompt} 占位符" }, { status: 400 });
  }
  const paramsSchema = kind === "analysis" ? AnalysisParamsSchema : ImageParamsSchema;
  const paramsOk = paramsSchema.safeParse(params);
  if (!paramsOk.success) {
    const issue = paramsOk.error.issues[0];
    return NextResponse.json(
      { error: `参数不合规：${issue.path.join(".")} ${issue.message}` },
      { status: 400 },
    );
  }

  const created = await prisma.$transaction(async (tx) => {
    const latest = await tx.groupPromptVersion.findFirst({
      where: { kind },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    await tx.groupPromptVersion.updateMany({
      where: { kind, active: true },
      data: { active: false },
    });
    return tx.groupPromptVersion.create({
      data: {
        kind,
        version: (latest?.version ?? 0) + 1,
        prompt,
        params: paramsOk.data as unknown as import("@prisma/client").Prisma.InputJsonValue,
        active: true,
        note: note ?? null,
      },
    });
  });

  return NextResponse.json(
    { id: created.id.toString(), version: created.version },
    { status: 201 },
  );
}
